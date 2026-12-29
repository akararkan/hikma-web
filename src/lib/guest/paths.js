/* =========================================================
   Web paths ↔ the guest rules' route table (docs/guest/BRIEF.md 5.4).

   The shared ROUTES table (guest.js) names screens the way the phone app does: /p/:id for a post, /u/:username, /tags/:tag, /chats, /me.
   The web's member app grew different addresses (/posts/:id, /u/:userId, /tag/:tag, /chat, /profile). A return path stored in an intent
   or sent in a link must be one the rules accept (parseRoute), so every web address is translated to its canonical twin first; the
   web router answers the canonical addresses too (App.jsx), so a replay lands on a real page.
   Pure; no window access.
   ========================================================= */
import { parseRoute, sanitizeReturnTo, SAFE_DEFAULT } from './guest.js'

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A web address (path + optional ?query) → the canonical address the rules know, or null when no screen of the rules matches it. */
export function canonicalOf(pathname, search = '') {
  const path = String(pathname || '').split('#')[0].replace(/\/+$/, '') || '/'
  const query = String(search || '')
  const seg = path.split('/').filter(Boolean)
  const head = seg[0]
  let canon
  if (path === '/' ) canon = '/home'
  else if (head === 'posts' && seg.length === 2) canon = `/p/${seg[1]}`
  else if (head === 'tag' && seg.length === 2) canon = `/tags/${seg[1]}`
  else if (head === 'chat') canon = seg.length >= 2 && seg[1] !== 'requests' && seg[1] !== 'join' ? `/chats/${seg[1]}` : '/chats'
  else if (head === 'profile') canon = '/me'
  else if (head === 'create' || head === 'settings') canon = `/${head}`
  else if (head === 'u' && seg.length === 3 && (seg[2] === 'followers' || seg[2] === 'following')) canon = path
  else canon = path
  const focus = /(?:^|[?&])focus=([a-z]+)(?:&|$)/.exec(query)?.[1]
  return focus ? `${canon}?focus=${focus}` : canon
}

/** The return path for a web address: canonical, checked by the rules, never anything else (unknown → /reels). */
export function returnToFor(pathname, search = '') {
  return sanitizeReturnTo(canonicalOf(pathname, search))
}

/** True when the rules say a guest may open this web address (the open table). Unknown addresses are not guest screens. */
export function isGuestScreen(pathname, search = '') {
  const r = parseRoute(canonicalOf(pathname, search))
  return !!r && r.open
}

export { SAFE_DEFAULT }
