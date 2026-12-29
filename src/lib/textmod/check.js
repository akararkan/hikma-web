/* =========================================================
   checkText — the advisory check BEFORE a write (docs/moderation/DESIGN.md §2, BRIEF 4.2) and moderatedSubmit, the one helper every
   composer calls.

   What the browser decides: nothing. It prechecks the text (prepareText: empty / too long is the write endpoint's business, no call),
   asks the server, and shows the nudge when — and only when — the server says `nudge`. The write endpoint decides again.

   RULES (each one is a test in tests/textmodCheck.test.js)
     · FAIL OPEN. A slow answer (700 ms), a 429, a 404 from an older server, a network error, a malformed body, an unknown action, no
       signed-in token: all mean "allow", and the person posts without the nudge. Moderation is never why a post cannot be sent.
     · Never while typing: callers run this when the person taps Post / Reply / Save. (Names also validate after 600 ms idle in the
       Settings / sign-up fields, through the same function.)
     · NOT chat (sending must feel instant: the quiet hint under the sent message is the server's `hint`) and NOT search (never nudged).
     · Quiet 429: the call passes `quiet429`, so the "Slow down" toast never fires for a call the person did not ask for.
     · "Post anyway" is remembered for the session, in memory only, as a keyed hash of the prepared text: the same text is not nudged
       again. The server still decides again on the write. Nothing is persisted.
     · limit / hold / block from the check just go on to the write: the write decides, and the screen follows the write's answer.
   ========================================================= */
import { prepareText } from './textmod.js'
import { textmod as textmodApi } from '../../api/textmod.js'
import { session } from '../../api/config.js'
import { isHeldResult } from '../moderation.js'
import { askNudge, showCare } from './hosts.js'

export const CHECK_BUDGET_MS = 700
/** The surfaces the server accepts on the check route. `chat` and `search` are not among them (DESIGN §2). */
export const CHECKABLE_SURFACES = ['username', 'display_name', 'tag', 'bio', 'caption', 'comment', 'reply']
const ACTIONS = new Set(['allow', 'nudge', 'limit', 'hold', 'block'])

/** What every failure collapses to. `checked:false` tells a caller (and a test) that nothing was asked or nothing answered. */
export const ALLOW = Object.freeze({ action: 'allow', decisionId: null, messageKey: null, supportCard: false, appealable: false, checked: false })

/* ---- session memory of the texts the person chose to post anyway ----
   A 64-bit-ish keyed hash (two 32-bit lanes, cyrb53) of surface + prepared text. Not secret and not persisted: it only has to tell
   "the same text again" from "different text" inside one tab, and it must not keep the text itself in a Set. */
export function textHash(surface, prepared) {
  const str = `${surface}\u0000${prepared}`
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}
const nudged = new Set()
export const rememberNudged = (surface, text) => { const p = prepareText(text); if (p.ok) nudged.add(textHash(surface, p.value)) }
export const wasNudged = (surface, text) => { const p = prepareText(text); return p.ok && nudged.has(textHash(surface, p.value)) }
export const resetNudgeMemory = () => nudged.clear()

/** Race a promise against the budget; the loser is aborted so a slow server is not left holding a socket. */
function withBudget(run, ms) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null
  let timer
  const timeout = new Promise((resolve) => { timer = setTimeout(() => { ctl?.abort(); resolve(null) }, ms) })
  return Promise.race([Promise.resolve().then(() => run(ctl?.signal)).catch(() => null), timeout]).finally(() => clearTimeout(timer))
}

/**
 * Ask the server what it would do with this text. ALWAYS resolves (never throws) with
 * `{action, decisionId, messageKey, supportCard, appealable, checked}`; any trouble gives ALLOW.
 *
 *   checkText({ surface, text, parentId, lang }, { budgetMs, call, authed })
 *
 * `call` and `authed` exist for tests and for callers that already know them.
 */
export async function checkText({ surface, text, parentId, lang } = {}, { budgetMs = CHECK_BUDGET_MS, call, authed } = {}) {
  try {
    if (!CHECKABLE_SURFACES.includes(surface)) return ALLOW             // chat and search never reach the check route
    const prepared = prepareText(text)
    if (!prepared.ok) return ALLOW                                       // empty / too long / not text: the write's own validation applies
    if (!(authed ?? session.isAuthed())) return ALLOW                    // the route needs a signed-in person; asking without one would only provoke a 401
    const send = call || ((body, o) => textmodApi.check(body, o))
    const res = await withBudget((signal) => send({ surface, text: prepared.value, parentId: parentId || undefined, lang: lang || undefined }, { signal }), budgetMs)
    if (!res || typeof res !== 'object') return ALLOW
    const raw = res.action === 'escalate' ? 'block' : res.action                   // escalate is returned as block; the author must not be told apart
    if (!ACTIONS.has(raw)) return ALLOW
    return {
      action: raw,
      decisionId: res.decisionId != null && res.decisionId !== '' ? String(res.decisionId) : null,
      messageKey: typeof res.messageKey === 'string' ? res.messageKey : null,
      supportCard: res.supportCard === true,
      appealable: res.appealable === true,
      checked: true,
    }
  } catch {
    return ALLOW
  }
}

/* ---- the care card flag (BRIEF 4.7, X7): OFF until the server says `supportCardEnabled: true` in the public app config.
   `supportUrl` is the support-options page the owner provides (D9, Q10); no number or address is written in this repository. ---- */
let careCfg = null
export function careConfig(fetchConfig) {
  if (careCfg) return careCfg
  const get = fetchConfig || (async () => (await import('../../api/settings.js')).settings.app.config())
  careCfg = Promise.resolve().then(get)
    .then((c) => ({ enabled: c?.supportCardEnabled === true, url: typeof c?.supportUrl === 'string' && /^(https:\/\/|\/(?!\/))/.test(c.supportUrl) ? c.supportUrl : null }))
    .catch(() => ({ enabled: false, url: null }))
  return careCfg
}
export const careEnabled = async (fetchConfig) => (await careConfig(fetchConfig)).enabled
export const careUrl = async (fetchConfig) => (await careConfig(fetchConfig)).url
export const resetCareFlag = () => { careCfg = null }

/**
 * The advisory half of moderatedSubmit, for composers that insert an OPTIMISTIC row before the write (reel comments): check, and show the
 * nudge when the server says so. `{status:'edit'}` = the person chose Edit (do nothing, keep the draft); `{status:'go', decision}` = carry on.
 * Never throws and never takes longer than the 700 ms budget plus the time the person spends reading the nudge.
 */
export async function preflight({ surface, text, parentId, lang, nudge = true, check = checkText, checkOpts, ask = askNudge } = {}) {
  if (!nudge) return { status: 'go', decision: ALLOW }
  /* The same text was already nudged and sent anyway this session: no second call (it would only spend the 30 / minute allowance). */
  if (wasNudged(surface, text)) return { status: 'go', decision: ALLOW }
  const decision = await check({ surface, text, parentId, lang }, checkOpts)
  if (decision.action === 'nudge' && !wasNudged(surface, text)) {
    const choice = await ask({ surface })
    if (choice === 'edit') return { status: 'edit', decision }
    rememberNudged(surface, text)                                         // "Post anyway": the same text is not nudged again this session
  }
  return { status: 'go', decision }
}

/** After a successful write: the care card, for the AUTHOR, only when the server's flag is on (BRIEF 4.7). Never changes the post. */
export function afterWrite(decision, { care = showCare, careOn = careEnabled } = {}) {
  if (decision?.supportCard) Promise.resolve(careOn()).then((on) => { if (on) care() }).catch(() => {})
}

/**
 * The ONE helper a composer calls on Post / Reply / Save:
 *
 *   const out = await moderatedSubmit({ surface: 'comment', text, parentId, write: () => api.posts.addComment(id, text) })
 *   if (out.status === 'edit') return                      // the person chose Edit: stay in the composer, keep the draft
 *   const saved = out.value                                 // out.held → show "Under review", do NOT count or announce it
 *
 *   status: 'edit'  the nudge was shown and the person chose Edit. `write` was NOT called.
 *           'ok'    `write` ran and resolved: `value` is its result, `held` / `limited` are read from it.
 *   `write` rejecting (a block, a 5xx) propagates unchanged: the caller's existing catch (isModerationError → ModerationAlert) handles it.
 */
export async function moderatedSubmit({ surface, text, parentId, lang, write, nudge = true, check = checkText, checkOpts, ask = askNudge, care = showCare, careOn = careEnabled } = {}) {
  if (typeof write !== 'function') throw new TypeError('moderatedSubmit needs a write() function')
  const pf = await preflight({ surface, text, parentId, lang, nudge, check, checkOpts, ask })
  if (pf.status === 'edit') return { status: 'edit', decision: pf.decision }
  const value = await write()
  const held = isHeldResult(value)
  const limited = !held && !!value && typeof value === 'object' && value.limited === true
  afterWrite(pf.decision, { care, careOn })
  return { status: 'ok', value, held, limited, decision: pf.decision }
}
