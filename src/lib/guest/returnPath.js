/* =========================================================
   Return paths the WEB accepts (docs/guest/BRIEF.md 5.4, AC19).

   guest.js `parseRoute` knows the phone app's route table (ROUTES). The web has a few more addresses of its own (/posts/:id, /tag/:tag,
   /qna, /research, /chat/..., /settings/:tab, /admin/...). A person who logs in after the member shell bounced them keeps their place, so
   those addresses must be accepted too — but through the SAME function (parseRoute with a longer table), never a looser check:
   absolute URLs, //host, backslashes, encoded slashes, dot segments, control and non-ASCII characters all fail, and the answer is REBUILT
   from validated parts. Anything unknown ends at SAFE_DEFAULT (/reels). Only ?focus=<known value> survives.

   Every place the web accepts a "where to go next" (the login page's `from`, a share link's destination, a stored intent, the
   server-side renderer's route table) calls this file. Pure; no window access.
   ========================================================= */
import { ROUTES, parseRoute, SAFE_DEFAULT } from './guest.js'

const R_ID = /^[A-Za-z0-9_-]{1,64}$/
const R_TAG = /^[\p{L}\p{M}\p{N}_]{1,50}$/u

/* Closed web addresses that would otherwise be read as an open one (reels/watched is not a reel). They come FIRST: parseRoute takes the first match. */
const FIRST = [
  { screen: 'watched', seg: ['reels', 'watched'], open: false },
]
/* Addresses of the web app that the phone table does not name. */
const OWN = [
  { screen: 'post', seg: ['posts', R_ID], open: true },
  { screen: 'tag', seg: ['tag', R_TAG], open: true },
  { screen: 'profile', seg: ['u', R_ID], open: true },        // an account id (older links); usernames match the stricter row of ROUTES first
  { screen: 'policy', seg: ['policies', R_ID], open: true },
  { screen: 'info', seg: ['help', 'report'], open: true },        // the public report form (decision D7)
  { screen: 'unavailable', seg: ['unavailable'], open: true },
  { screen: 'reactors', seg: ['posts', R_ID, 'reactors'], open: false },
  { screen: 'qna', seg: ['qna'], open: false },
  { screen: 'question', seg: ['qna', R_ID], open: false },
  { screen: 'research', seg: ['research'], open: false },
  { screen: 'paper', seg: ['research', R_ID], open: false },
  { screen: 'chat', seg: ['chat'], open: false },
  { screen: 'chat', seg: ['chat', R_ID], open: false },
  { screen: 'chat', seg: ['chat', 'join', R_ID], open: false },
  { screen: 'chat', seg: ['join', R_ID], open: false },
  { screen: 'create', seg: ['create', R_ID], open: false },
  { screen: 'create', seg: ['create', R_ID, R_ID], open: false },
  { screen: 'create', seg: ['create', R_ID, R_ID, R_ID], open: false },
  { screen: 'story', seg: ['stories', R_ID], open: false },
  { screen: 'follow_requests', seg: ['follow-requests'], open: false },
  { screen: 'people', seg: ['people'], open: false },
  { screen: 'me', seg: ['profile'], open: false },
  { screen: 'settings', seg: ['settings', R_ID], open: false },
  { screen: 'qr', seg: ['qr', R_ID], open: false },
  { screen: 'admin', seg: ['admin', 'search'], open: false },
  { screen: 'admin', seg: ['admin', 'moderation'], open: false },
]

export const WEB_ROUTES = [...FIRST, ...ROUTES, ...OWN]

/** A path (+ ?focus=) → { screen, open, path, focus } for any address the web serves, or null. Same hostile-input rules as parseRoute. */
export const parseWebRoute = (raw) => parseRoute(raw, WEB_ROUTES)

/** The path to open after sign-in / log-in. `/` is Home and stays itself; every other value is rebuilt by the rules; the rest is /reels. */
export function webReturnTo(raw) {
  if (raw === '/') return '/'
  return parseWebRoute(raw)?.path ?? SAFE_DEFAULT
}

/** What a router `state.from` may hold: a location ({ pathname, search }) or a plain path string. Always a checked path. */
export function returnFromState(from) {
  if (!from) return '/'
  if (typeof from === 'string') return webReturnTo(from)
  if (typeof from === 'object' && typeof from.pathname === 'string') return webReturnTo(`${from.pathname}${typeof from.search === 'string' ? from.search : ''}`)
  return SAFE_DEFAULT
}

export { SAFE_DEFAULT }
