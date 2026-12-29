/* =========================================================
   Share links (spec §12.1): /p/{token} posts · /r/{token} reels · /u/{username} profiles.
   `token` is random and short (8–10 base62), never a database id. Pure helpers — the server resolves (`GET /api/v1/links/{token}`).
   ========================================================= */
const TOKEN = /^[0-9A-Za-z]{8,10}$/
export const isLinkToken = (s) => TOKEN.test(String(s || ''))

/** '/p/Ab3dEf9Z' → { kind:'POST', token } · '/r/…' → REEL · anything else → null. (Profiles keep the app's own /u/:id route.) */
export function parseLinkPath(pathname) {
  const m = String(pathname || '').match(/^\/(p|r)\/([^/?#]+)\/?$/)
  if (!m || !isLinkToken(m[2])) return null
  return { kind: m[1] === 'p' ? 'POST' : 'REEL', token: m[2] }
}

/** Absolute link for a token on this origin (the owner's production domain replaces the origin at deploy time). */
export const linkUrl = (kind, token, origin) => `${origin || ''}/${kind === 'REEL' ? 'r' : 'p'}/${token}`

/** Custom-scheme fallback for in-app browsers where Universal / App Links fail (spec §12.2). */
export const openInAppUrl = (kind, token) => `ikamobileapp://${kind === 'REEL' ? 'r' : 'p'}/${token}`

/** Where a resolved link lands inside the SPA. `resolved` = the `GET /links/{token}` body. */
export function destinationOf(resolved) {
  if (!resolved || resolved.available === false) return null
  const id = resolved.contentId ?? resolved.id
  if (id == null) return null
  switch (String(resolved.contentType || resolved.type || '').toUpperCase()) {
    case 'POST': return `/posts/${id}`
    case 'REEL': return `/reels/${id}`
    case 'PROFILE': return `/u/${id}`
    default: return null
  }
}
