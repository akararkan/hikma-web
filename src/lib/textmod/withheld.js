/* =========================================================
   Withheld — the one pure rule "a guest never sees this text" (docs/moderation/DESIGN.md §3, decision X6).

   Limited text (behind a warning) and held text (under review) are NOT shown to people who are not signed in: reading is public, but the
   server should already omit them from /api/v1/public/**. This is the SECOND lock, for the day it does not: the browser's guest adapters
   (api/publicAdapters.js) and the server renderer (ssr/dto.js) both drop such an item, or blank a bio, using this one function.
   Pure, no imports: it runs in Node (ssr/) and in the browser.
   ========================================================= */
const HOLD_MARKERS = ['PENDING_REVIEW', 'PENDING', 'IN_REVIEW', 'REJECTED']

/** True when the public item says it is limited, held, or in any moderation state other than approved. */
export const isWithheld = (x) => !!x && typeof x === 'object' && (
  x.limited === true || x.held === true || x.bioLimited === true
  || String(x.visibility || '').toLowerCase() === 'limited'
  || HOLD_MARKERS.includes(String(x.moderationStatus || x.status || '').toUpperCase())
)
