/* =========================================================
   One answer to "what did this write do?" for every site that treats a 2xx as "created" (review H1).

   A write the server HELD answers 2xx with `held: true` (v2) or a PENDING marker (older servers). It is NOT live for anyone but its
   author, so a site must not say "posted" / "saved", must not count it, and must not announce it. Sites use ONE of:
     · moderatedSubmit()  (lib/textmod/check.js): comments, replies, answers, edits: the result carries `held` / `limited`
     · writeToast(res, liveText)   → { text, kind, held }   for composers that build their own toast
   tests/textmodClient.test.js scans the source and fails when a write site is added without either.
   Pure: no DOM, no imports of the UI.
   ========================================================= */
import { isHeldResult } from '../moderation.js'
import { textmodText } from '../textmodStrings.js'

/** The toast for a write that answered 2xx: our calm "being checked" line when held, else the site's own live line. */
export function writeToast(res, liveText) {
  const held = isHeldResult(res)
  return held ? { text: textmodText('ui.heldSaved'), kind: 'warn', held: true } : { text: liveText, kind: 'ok', held: false }
}
