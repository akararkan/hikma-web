/* =========================================================
   Mock handlers — TEXT MODERATION v2, the author's half (docs/moderation/DESIGN.md §2, §5).

     POST /api/v1/moderation/text/check     the advisory check: marker words answer a verdict, everything else is `allow`
     GET  /api/v1/moderation/my-decisions   a small fixed list (no text, ever)
     POST /api/v1/moderation/appeals        201 {appealId, status:"open"}; 409 for a decision that already has one; 404 for an unknown id
     GET  /api/v1/moderation/appeals/{id}   {appealId, status, answerKey}

   Marker words (same doctrine as handlers/moderation.js: silly, greppable, word-bounded; no scoring here, ever):
     blockme → block (names: blockName) · holdme → hold · limitme → limit · nudgeme → nudge · careme → supportCard
   (a comment written with `limitreader` comes back as another person's limited comment: `limited: true`, no note, no decision id)
   Writes on the existing routes answer in v2 dialect: a refusal carries messageKey/decisionId/appealable, a hold carries `held: true`,
   a limit carries `limited: true` (see handlers/moderation.js: blockedError, blockedNameError, modWire).
   ========================================================= */
import { mockError } from '../util.js'
import { MOCK_BLOCK_MARKER, MOCK_HOLD_MARKER, MOCK_LIMIT_MARKER, MOCK_NUDGE_MARKER, MOCK_CARE_MARKER } from './moderation.js'

const NAME_SURFACES = new Set(['username', 'display_name', 'tag'])
const day = 86_400_000

const iso = (agoMs) => new Date(Date.now() - agoMs).toISOString()

/** The check's answer for one text. Order matters: the strongest verdict wins, as in the real function. */
export function checkAnswer(surface, text) {
  const t = String(text || '')
  const base = { decisionId: null, action: 'allow', messageKey: null, supportCard: MOCK_CARE_MARKER.test(t), appealable: false }
  if (MOCK_BLOCK_MARKER.test(t)) return { ...base, decisionId: 'dec-mock-block', action: 'block', messageKey: NAME_SURFACES.has(surface) ? 'mod.blockName' : 'mod.block', appealable: !NAME_SURFACES.has(surface) }
  if (MOCK_HOLD_MARKER.test(t)) return { ...base, decisionId: 'dec-mock-hold', action: 'hold', messageKey: 'mod.hold', appealable: true }
  if (MOCK_LIMIT_MARKER.test(t)) return { ...base, decisionId: 'dec-mock-limit', action: 'limit', messageKey: 'mod.limited', appealable: true }
  if (MOCK_NUDGE_MARKER.test(t)) return { ...base, decisionId: 'dec-mock-nudge', action: 'nudge', messageKey: 'mod.nudgeTitle' }
  return base
}

const state = () => {
  const g = globalThis
  if (!g.__ikaMockTextmod) {
    g.__ikaMockTextmod = {
      appeals: new Map(),
      decisions: [
        { decisionId: 'dec-1', surface: 'comment', action: 'limit', createdAt: iso(2 * 3_600_000), appealable: true, appealStatus: null },
        { decisionId: 'dec-2', surface: 'caption', action: 'block', createdAt: iso(1 * day), appealable: true, appealStatus: 'open' },
        { decisionId: 'dec-3', surface: 'reply', action: 'hold', createdAt: iso(3 * day), appealable: true, appealStatus: 'overturned' },
        { decisionId: 'dec-4', surface: 'comment', action: 'block', createdAt: iso(6 * day), appealable: true, appealStatus: 'upheld' },
        { decisionId: 'dec-5', surface: 'display_name', action: 'block', createdAt: iso(9 * day), appealable: false, appealStatus: null },
      ],
    }
  }
  return g.__ikaMockTextmod
}

export const routes = [
  {
    m: 'POST', p: /^\/api\/v1\/moderation\/text\/check$/,
    fn: (db, ctx) => {
      const b = ctx.body || {}
      if (typeof b.text !== 'string' || !b.text.trim()) throw mockError(400, 'INVALID_TEXT', 'Invalid text')
      if (b.surface === 'chat' || b.surface === 'search') throw mockError(400, 'INVALID_SURFACE', 'Not checked here')
      return checkAnswer(b.surface, b.text)
    },
  },
  { m: 'GET', p: /^\/api\/v1\/moderation\/my-decisions$/, fn: () => ({ items: state().decisions, nextCursor: null }) },
  {
    m: 'POST', p: /^\/api\/v1\/moderation\/appeals$/,
    fn: (db, ctx) => {
      const s = state()
      const id = ctx.body?.decisionId
      const row = s.decisions.find(d => d.decisionId === id)
      if (!row || !row.appealable) throw mockError(404, 'NOT_FOUND', 'Not found')
      if (row.appealStatus) throw mockError(409, 'APPEAL_EXISTS', 'Already asked')
      row.appealStatus = 'open'
      const appealId = `ap-${s.appeals.size + 1}`
      s.appeals.set(appealId, { appealId, status: 'open', answerKey: null })
      return { appealId, status: 'open' }
    },
  },
  {
    m: 'GET', p: /^\/api\/v1\/moderation\/appeals\/([^/]+)$/,
    fn: (db, ctx) => { const a = state().appeals.get(ctx.params[0]); if (!a) throw mockError(404, 'NOT_FOUND', 'Not found'); return a },
  },
]
