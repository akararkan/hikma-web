/* =========================================================
   A signed-in person's token dies mid-scroll and they tap like (docs/guest/BRIEF.md edge case E13, 4.1 "Token expired").
   The write answers 401 and the refresh fails; http.js ends the session. The person becomes a visitor ON THE SAME PAGE and the
   action they tried is remembered: the gate opens with that action, never an error toast.

   http.js tells this module which request failed (noteFailedRequest). Only the requests that map to one of the 16 gated actions are
   remembered; the id comes from the path. Nothing else is stored and nothing is logged.
   ========================================================= */
const UUIDISH = '([A-Za-z0-9_-]{1,64})'
const rule = (methods, re, action, kind, group = 1) => ({ methods, re: new RegExp(`^/api/v1${re}/?$`), action, kind, group })
const RULES = [
  rule(['PUT', 'POST'], `/reels/${UUIDISH}/like`, 'like', 'reel'),
  rule(['PUT', 'POST'], `/posts/${UUIDISH}/(?:like|react|reactions)`, 'like', 'post'),
  rule(['PUT', 'POST'], `/reels/${UUIDISH}/save`, 'save', 'reel'),
  rule(['POST'], `/posts/${UUIDISH}/saves`, 'save', 'post'),
  rule(['POST'], `/users/${UUIDISH}/follow`, 'follow', 'profile'),
  rule(['POST'], `/reels/${UUIDISH}/comments`, 'comment', 'reel'),
  rule(['POST'], `/posts/${UUIDISH}/comments`, 'comment', 'post'),
  rule(['POST'], `/posts/comments/${UUIDISH}/replies`, 'reply', 'comment'),
  rule(['POST'], `/posts/${UUIDISH}/comments/${UUIDISH}/reactions?`, 'comment_like', 'comment', 2),
  rule(['POST'], `/reports`, 'report', null),
]

/** (method, path) of a request → { action, target } | null. Query strings are ignored. */
export function actionForRequest(method, path) {
  const clean = String(path || '').split('?')[0].split('#')[0]
  const m = String(method || '').toUpperCase()
  for (const r of RULES) {
    if (!r.methods.includes(m)) continue
    const hit = r.re.exec(clean)
    if (!hit) continue
    if (r.kind === null) return null          // a report body carries its own target; there is nothing safe to rebuild from the path
    return { action: r.action, target: { kind: r.kind, id: hit[r.group] } }
  }
  return null
}

let waiting = null
/** Called by http.js when a session ends because a request came back 401 and could not be refreshed. */
export function noteFailedRequest(method, path) { waiting = actionForRequest(method, path) }
/** Read once: the action that was in flight when the session ended, or null. */
export function takeExpired() { const w = waiting; waiting = null; return w }
export const peekExpired = () => waiting
