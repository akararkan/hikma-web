/* =========================================================
   Notification / push routes → web router paths (spec §9.1).
   The server (and the mobile app) speak `/chat/{id}?m=…`, `/post/{id}`, `/reel/{id}`, `/profile/{id}`, `/story/{id}`,
   `/follow-requests`, `/settings/security`, `/create/uploads/{job}`. The web router names a few of these differently.
   `webRoute()` returns a router path, or null when the route has no home on the web (the row then opens nothing, never the
   catch-all redirect to Home).
   ========================================================= */
const ID = '([^/?#]+)'

const RULES = [
  [new RegExp(`^/chat/requests/?(\\?.*)?$`), () => '/chat/requests'],
  [new RegExp(`^/chat/${ID}(\\?.*)?$`), (m) => `/chat/${m[1]}${m[2] || ''}`],
  [new RegExp(`^/post/${ID}(\\?.*)?$`), (m) => `/posts/${m[1]}${m[2] || ''}`],
  [new RegExp(`^/posts/${ID}(\\?.*)?$`), (m) => `/posts/${m[1]}${m[2] || ''}`],
  [new RegExp(`^/reel/${ID}(\\?.*)?$`), (m) => `/reels/${m[1]}${m[2] || ''}`],
  [new RegExp(`^/reels/${ID}(\\?.*)?$`), (m) => `/reels/${m[1]}${m[2] || ''}`],
  [new RegExp(`^/profile/${ID}/?$`), (m) => `/u/${m[1]}`],
  [new RegExp(`^/users/me/followers/?$`), () => '/profile'],
  [new RegExp(`^/users/${ID}/?$`), (m) => (m[1] === 'me' ? '/profile' : `/u/${m[1]}`)],
  [new RegExp(`^/u/${ID}/?$`), (m) => `/u/${m[1]}`],
  [new RegExp(`^/followers/?$`), () => '/follow-requests'],
  [new RegExp(`^/follow-requests/?$`), () => '/follow-requests'],
  [new RegExp(`^/story/${ID}(\\?.*)?$`), (m) => `/stories/${m[1]}`],
  [new RegExp(`^/stories/${ID}(\\?.*)?$`), (m) => `/stories/${m[1]}`],
  [new RegExp(`^/create/uploads(/${ID})?/?$`), () => '/create/uploads'],
  [new RegExp(`^/settings/security/?$`), () => '/settings/security'],
  [new RegExp(`^/qna/${ID}(\\?.*)?$`), (m) => `/qna/${m[1]}${m[2] || ''}`],
  [new RegExp(`^/questions/${ID}(\\?.*)?$`), (m) => `/qna/${m[1]}${m[2] || ''}`],
  [new RegExp(`^/research/${ID}(\\?.*)?$`), (m) => `/research/${m[1]}${m[2] || ''}`],
  [new RegExp(`^/researches/${ID}(\\?.*)?$`), (m) => `/research/${m[1]}${m[2] || ''}`],
  [new RegExp(`^/announcements/${ID}/?$`), () => '/notifications'],
  [new RegExp(`^/notifications/?$`), () => '/notifications'],
]

export function webRoute(route) {
  if (!route || typeof route !== 'string') return null
  let r = route.trim()
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(r)) {                     // an absolute URL: keep only same-site paths, drop everything else
    try { const u = new URL(r); r = u.pathname + u.search } catch { return null }
  }
  if (!r.startsWith('/') || r.startsWith('//')) return null     // never an open redirect
  for (const [re, to] of RULES) { const m = r.match(re); if (m) return to(m) }
  return null
}

/** `?comment=…` / `?m=…` → the id to scroll to and highlight (spec §9.2 rule 5), else null. */
export function highlightOf(search) {
  const p = new URLSearchParams(search || '')
  return p.get('m') || p.get('comment') || null
}
