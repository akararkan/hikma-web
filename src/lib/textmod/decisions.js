/* =========================================================
   My decisions — the pure part (docs/moderation/DESIGN.md §5). The list shows what the checks decided about the person's OWN writing in the
   last 30 days: which kind of text, what happened, when, and where an appeal stands. It never shows the text, a word, a reason or a score
   (the server does not send them). Rows come from GET /api/v1/moderation/my-decisions.
   ========================================================= */
import { textmodText } from '../textmodStrings.js'

const ACTION_KEY = { nudge: 'ui.action.nudge', limit: 'ui.action.limit', hold: 'ui.action.hold', block: 'ui.action.block', escalate: 'ui.action.escalate' }

/** A server row → the row the list draws. Anything unreadable is dropped (null), so a bad row can never break the list. */
export function decisionRow(raw) {
  if (!raw || typeof raw !== 'object' || raw.decisionId == null || raw.decisionId === '') return null
  const action = String(raw.action || '').toLowerCase()
  const surface = String(raw.surface || '').toLowerCase()
  const status = String(raw.appealStatus || '').toLowerCase()
  return {
    id: String(raw.decisionId),
    surface,
    action,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : null,
    appealable: raw.appealable === true,
    appeal: ['open', 'upheld', 'overturned'].includes(status) ? status : null,
  }
}

/** Server page → { rows, next }. A bare array (an older shape) is accepted too. */
export function decisionPage(res) {
  const list = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : []
  return { rows: list.map(decisionRow).filter(Boolean), next: typeof res?.nextCursor === 'string' && res.nextCursor ? res.nextCursor : null }
}

/** "Comment · Hidden behind a warning" — two plain words, no reason. Unknown values fall back to a neutral word, never to the raw code. */
export const decisionTitle = (row) => {
  const what = textmodText(`ui.surface.${row.surface}`) || textmodText('ui.surface.comment')
  const did = textmodText(ACTION_KEY[row.action] || '') || ''
  return did ? `${what} · ${did}` : what
}

/** The plain answer for an appeal state, or '' when there is none yet. */
export const appealAnswer = (status) => (status === 'overturned' ? textmodText('mod.appealOverturned') : status === 'upheld' ? textmodText('mod.appealUpheld') : '')

/** The chip for an appeal state: { tone, text } — navy/slate tones only. */
export function appealChip(status) {
  if (status === 'open') return { tone: 'info', text: textmodText('ui.appealOpen') }
  if (status === 'upheld') return { tone: 'plain', text: textmodText('ui.appealUpheldShort') }
  if (status === 'overturned') return { tone: 'ok', text: textmodText('ui.appealOverturnedShort') }
  return null
}

/** May a row still get an "Ask for a review" button? The server must say appealable, and nothing may be open or answered yet. */
export const canAskReview = (row) => !!row && row.appealable && !row.appeal
