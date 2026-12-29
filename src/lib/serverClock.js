/* =========================================================
   Server clock — the offset between this device's clock and the API server's.

   Relative dates ("3d", "Just now") must not depend on a phone or laptop whose clock is wrong: a fast clock would
   print "in 3 hours", a slow one would age every reel. The shared fetch wrapper (api/http.js) hands every response's
   `Date` header to noteServerDate(); the FIRST valid one fixes the offset for the life of the page (spec: "read the
   server Date header once, keep the offset"). A response body that carries an explicit server time can be fed
   through noteServerTime() instead.

   `Date` is not a CORS-safelisted response header: on a cross-origin API it is only readable when the server lists it
   in Access-Control-Expose-Headers. Without it the offset stays 0 and the label code still clamps any "future"
   instant to "Just now" — the honest fallback.
   ========================================================= */

let offsetMs = 0
let known = false

/** Fired once when the offset becomes known, so on-screen labels can refresh at once. */
export const SERVER_CLOCK_EVENT = 'ika:server-clock'
function announce() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof Event !== 'undefined') window.dispatchEvent(new Event(SERVER_CLOCK_EVENT))
}

/** Feed an HTTP `Date` header (RFC 7231). Returns true when it fixed the offset. */
export function noteServerDate(header, localNow = Date.now()) {
  if (known || !header) return false
  const t = Date.parse(header)
  if (!Number.isFinite(t)) return false
  offsetMs = t - localNow
  known = true
  announce()
  return true
}

/** Feed an explicit server instant (ISO string or epoch ms) from a response body. */
export function noteServerTime(value, localNow = Date.now()) {
  if (known || value == null) return false
  const t = typeof value === 'number' ? value : Date.parse(value)
  if (!Number.isFinite(t)) return false
  offsetMs = t - localNow
  known = true
  announce()
  return true
}

/** "Now" on the server's clock (epoch ms). */
export const serverNow = () => Date.now() + offsetMs

/** The current offset (server − local), in ms. 0 until known. */
export const serverOffsetMs = () => offsetMs

export const serverClockKnown = () => known

/** Tests only. */
export function resetServerClock() { offsetMs = 0; known = false }
