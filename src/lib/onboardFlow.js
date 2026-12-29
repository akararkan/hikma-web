/* Steps 7-11 of the sign-up and their two settings — the parts that are not rules and not pixels.
   The rules (the step machine, the interest limits, what a contact action is) live in src/lib/signup (generated; do not edit).
   This file holds: what comes after each step, whether a signed-in person should be sent back to a step (resume), how the topic
   picker behaves, how a server answer becomes a friendly error, and the small remembered flags (resume once per session; a
   browser-notification denial is never asked about again).

   PRIVACY. Nothing here logs. The only things remembered are two booleans: "resume was decided this session" (sessionStorage) and
   "the person said no to browser notifications" (localStorage). No phone number, no list of interests, no contact data. */
import { INTEREST_RULES, STEPS, validateInterests } from './signup/index.js'
import { PERSONALIZE_ROUTES, HOME_ROUTE, isOnboardingPath, readPhone, routeFor } from './signupFlow.js'
import { ONBOARD_CODES, TOPIC_IDS } from './onboardStrings.js'
import { followSuggestionFrom } from '../api/adapters.js'

/* ---------- the steps ---------- */
/** The five personalise step ids, in order: interests, avatar, contacts, follow, notifications. */
export const ONBOARD_STEPS = STEPS.filter(s => s.phase === 'personalize').map(s => s.id)
export const isOnboardStep = (id) => ONBOARD_STEPS.includes(id)

/** What follows a personalise step: the step id to store on the server ('done' after the last) and the page to open. */
export function stepAfter(stepId) {
  const at = ONBOARD_STEPS.indexOf(stepId)
  if (at < 0) return { step: 'done', to: HOME_ROUTE }
  const next = ONBOARD_STEPS[at + 1]
  return next ? { step: next, to: routeFor(next) } : { step: 'done', to: HOME_ROUTE }
}
/** The page before a personalise step, or null on the first (interests has no Back: the account already exists). */
export function stepBefore(stepId) {
  const at = ONBOARD_STEPS.indexOf(stepId)
  return at > 0 ? routeFor(ONBOARD_STEPS[at - 1]) : null
}
/** Contacts is not offered to a minor (brief 4.4): going forward skips it, going back skips it too. */
export function skipsContacts(ageGroup) { return String(ageGroup || '').toLowerCase() === 'minor' }

/* ---------- resume ----------
   After a login or a reload, GET /me/onboarding says which step is next. A step id → open that page, ONCE per browser session.
   null / 'done' / anything unknown → nothing (accounts made before these steps existed are never bothered). */
export function resumeTarget({ step, pathname, checked }) {
  if (checked) return null
  if (!isOnboardStep(step)) return null
  if (isOnboardingPath(pathname || '')) return null
  return PERSONALIZE_ROUTES[step] ?? null
}

const RESUME_KEY = 'nibras:onboarding:resume-checked'
const NOTIF_KEY = 'nibras:onboarding:notif-denied'
const store = (kind) => { try { return globalThis[kind] ?? null } catch { return null } }
export function isResumeChecked() { try { return store('sessionStorage')?.getItem(RESUME_KEY) === '1' } catch { return false } }
export function markResumeChecked() { try { store('sessionStorage')?.setItem(RESUME_KEY, '1') } catch { /* private mode: at worst one extra check */ } }

/** The person said no to browser notifications: remembered so no page asks again. */
export function notifDenied() { try { return store('localStorage')?.getItem(NOTIF_KEY) === '1' } catch { return false } }
export function rememberNotifDenied() { try { store('localStorage')?.setItem(NOTIF_KEY, '1') } catch { /* private mode: the browser's own 'denied' still stops the ask */ } }

/** What the notifications page shows, from the browser's permission and the remembered flag. */
export function notifView({ permission, denied }) {
  if (permission === 'unsupported') return 'unsupported'
  if (permission === 'granted') return 'granted'
  if (permission === 'denied' || denied) return 'denied'
  return 'ask'
}

/* ---------- interests ---------- */
const KNOWN = new Set(TOPIC_IDS)
/** The server's topics in sort order, limited to those this build has a label for. → [id] */
export function visibleTopics(list) {
  const rows = Array.isArray(list) ? list : []
  return rows.filter(r => r && KNOWN.has(r.id)).slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)).map(r => r.id)
}

/** Pick or unpick a topic you want to see. At the maximum a new pick is ignored; a topic moved here leaves "less of". */
export function toggleMore(state, id, rules = INTEREST_RULES) {
  const more = state.more.includes(id)
  if (more) return { more: state.more.filter(x => x !== id), less: state.less }
  if (state.more.length >= rules.max) return state
  return { more: [...state.more, id], less: state.less.filter(x => x !== id) }
}
/** Pick or unpick a topic to see less of. A topic you want to see is not offered here, and the list stops at the maximum. */
export function toggleLess(state, id, rules = INTEREST_RULES) {
  if (state.less.includes(id)) return { more: state.more, less: state.less.filter(x => x !== id) }
  if (state.more.includes(id) || state.less.length >= rules.maxLess) return state
  return { more: state.more, less: [...state.less, id] }
}

/** The counter line for n picked: → { key, vars } (a strings key of onboardStrings). */
export function countLine(n, rules = INTEREST_RULES) {
  if (n <= 0) return { key: 'intCountNone', vars: {} }
  if (n < rules.min) return { key: 'intCountFew', vars: { n, more: rules.min - n } }
  if (n >= rules.max) return { key: 'intCountMax', vars: { n } }
  return { key: 'intCountOk', vars: { n, max: rules.max } }
}

/** Check a choice with the shared rules. `ids` = the topic ids the server offered. → { ok: true, value } | { ok: false, key } */
export function checkInterests(state, ids) {
  const r = validateInterests(state.more, state.less, new Set(ids))
  /* The shared validator answers { selected, lessOf }; the API and the picker say { more, less }. Map once, here. */
  return r.ok ? { ok: true, value: { more: r.value.selected, less: r.value.lessOf } } : { ok: false, code: r.code, key: `interests.${r.code}` }
}
/** Same members in the same order? (to know whether Save has anything to save) */
export function sameChoice(a, b) {
  const eq = (x, y) => x.length === y.length && [...x].sort().every((v, i) => v === [...y].sort()[i])
  return eq(a.more, b.more) && eq(a.less, b.less)
}

/* ---------- errors ----------
   Anything the api client throws → { key, kind, retryAfterMs? }. Branch on `kind`, never on message text. */
const KNOWN_API = new Set(ONBOARD_CODES.api)
const KNOWN_INTERESTS = new Set(ONBOARD_CODES.interests)
/** `context` 'lookup' says a plain 429 is the daily lookup limit (the server's own CONTACTS_BUDGET code is read either way). */
export function onboardErrorInfo(err, context = '') {
  const status = Number(err?.status) || 0
  const code = String(err?.code || '')
  const d = err?.details || err?.payload?.details || {}
  const retryAfterMs = Number.isFinite(d.retryAfterMs) ? d.retryAfterMs : (Number.isFinite(err?.retryAfterSeconds) ? err.retryAfterSeconds * 1000 : 0)
  if (code === 'INTERESTS_INVALID') return { key: KNOWN_INTERESTS.has(d.code) ? `interests.${d.code}` : 'api.INTERESTS_INVALID', kind: 'interests' }
  if (code === 'CONTACTS_MINOR') return { key: 'api.CONTACTS_MINOR', kind: 'minor' }
  if (code === 'CONTACTS_BUDGET') return { key: 'api.CONTACTS_BUDGET', kind: 'rate' }           // the sentence already says "tomorrow"
  if (code === 'CONTACTS_FLAGGED') return { key: 'api.CONTACTS_FLAGGED', kind: 'flagged' }
  if (code === 'ONBOARDING_STEP_INVALID') return { key: 'api.ONBOARDING_STEP_INVALID', kind: 'step' }
  if (code === 'VALIDATION_FAILED') return { key: 'api.VALIDATION_FAILED', kind: 'other' }
  if (status === 429) return context === 'lookup' ? { key: 'api.CONTACTS_BUDGET', kind: 'rate' } : { key: 'api.RATE_LIMITED', kind: 'rate', retryAfterMs }
  if (KNOWN_API.has(code) && code !== 'UNKNOWN') return { key: `api.${code}`, kind: 'other' }
  if (!status || code === 'NETWORK') return { key: 'api.NETWORK', kind: 'network' }
  if (status >= 500) return { key: 'api.SERVER', kind: 'server' }
  return { key: 'api.UNKNOWN', kind: 'other' }
}

/* ---------- the one-number lookup ---------- */
/** What is typed in the lookup box → { state: 'empty'|'invalid'|'not_mobile'|'ok', key?, e164?, region? }. Same reading as sign-up step 1.
 *  `read` defaults to the built-in parser's reading; the lookup box passes signupPhone.readPhone (libphonenumber) so this module stays small. */
export function readLookup(raw, region, read = readPhone) {
  const r = read(raw, region)
  if (r.state === 'ok') return r
  return { state: r.state, key: `lookup.${r.state}` }
}
/** The body of POST /me/contacts/lookup from a reading, or null when the number is not usable. */
export const lookupBody = (read) => (read?.state === 'ok' ? { phone: read.e164, region: read.region } : null)
/** The server's answer → { message, person|null }. The message is shown as it is. */
export function lookupResult(res) {
  const card = Array.isArray(res?.results) ? res.results[0] : null
  return { message: typeof res?.message === 'string' ? res.message : '', card: card || null, person: card ? personFromCard(card) : null }
}

/* ---------- accounts from the server's cards ---------- */
/** The suggestions account card → the person row the shared components draw. */
export function personFromCard(card) {
  if (!card) return null
  return { ...followSuggestionFrom({ ...card, id: card.id ?? card.userId }), isPrivate: !!card.isPrivate }
}
/** A starter-follow item → { key, vars } for its reason line. */
export function starterReason(item, t) {
  if (item?.source === 'contact') return { key: 'folSrcContact', vars: {} }
  if (item?.source === 'interest') {
    const label = item.topic ? t(`topic.${item.topic}`) : ''
    return label ? { key: 'folSrcInterest', vars: { topic: label.toLowerCase() } } : { key: 'folSrcInterestAny', vars: {} }
  }
  return { key: 'folSrcPopular', vars: {} }
}
/** Never the same account twice, never more than 30 (the server already does both; this keeps a bad answer from breaking the page). */
export function cleanStarter(list) {
  const seen = new Set(), out = []
  for (const it of Array.isArray(list) ? list : []) {
    const id = it?.userId ?? it?.card?.id
    if (!id || seen.has(String(id)) || !it.card) continue
    seen.add(String(id)); out.push({ ...it, userId: id })
    if (out.length >= 30) break
  }
  return out
}

/* ---------- who can find me by phone number ---------- */
export const DISCOVERABLE = ['everyone', 'mutual', 'nobody']
/** The choices a person may make: a minor only has "nobody". */
export function discoverableChoices(ageGroup) { return skipsContacts(ageGroup) ? ['nobody'] : DISCOVERABLE }
/** The body of PUT /me/contacts/consent. The web never turns sync on; it keeps whatever the account already has. */
export function consentBody(status, discoverableBy) {
  return { syncEnabled: !!status?.syncEnabled, notifyJoined: !!status?.notifyJoined, discoverableBy }
}
