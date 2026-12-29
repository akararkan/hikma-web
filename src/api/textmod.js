/* =========================================================
   Text moderation v2 — the author-facing endpoints (nibras-backend docs/moderation/DESIGN.md §2, §5)

     POST /api/v1/moderation/text/check      advisory check before a write → {decisionId|null, action, messageKey|null, supportCard, appealable}
     GET  /api/v1/moderation/my-decisions    the last 30 days, no text → {items:[{decisionId, surface, action, createdAt, appealable, appealStatus}], nextCursor}
     POST /api/v1/moderation/appeals         {decisionId, note?} → 201 {appealId, status:"open"}   (409 one exists, 404 not theirs / not appealable)
     GET  /api/v1/moderation/appeals/{id}    {appealId, status: open|upheld|overturned, answerKey}

   The staff half (queue, lexicon, config) lives in the admin panel, not here. Nothing on this page ever carries a score, a reason, a word
   or a language. The check is ADVISORY: callers (lib/textmod/check.js) treat any failure as "allow" and the write endpoint decides again.
   ========================================================= */
import { http } from './http.js'

const BASE = '/api/v1/moderation'

export const textmod = {
  /** One advisory check. `quiet429` (no "Slow down" toast: the person never asked for this call) and `noLog` (an old server answers 404,
   *  which is not a bug worth a console line). Pass `signal` to enforce the 700 ms budget. */
  check({ surface, text, parentId, lang }, { signal } = {}) {
    return http.post(`${BASE}/text/check`, { surface, text, parentId: parentId || undefined, lang: lang || undefined }, { signal, quiet429: true, noLog: true })
  },
  myDecisions({ limit = 30, cursor } = {}) { return http.get(`${BASE}/my-decisions`, { limit, cursor }) },
  appeal({ decisionId, note }) {
    const n = typeof note === 'string' ? note.trim() : ''
    return http.post(`${BASE}/appeals`, { decisionId, note: n ? n.slice(0, 500) : undefined })
  },
  getAppeal(id) { return http.get(`${BASE}/appeals/${encodeURIComponent(id)}`) },
}
