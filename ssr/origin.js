/* Where the page says it lives. `PUBLIC_WEB_ORIGIN` (env) wins; otherwise the request's own host (Vercel sets x-forwarded-host/-proto).
   Anything that does not look like a plain origin is refused and the page simply carries no absolute address (never a made-up one). */
const ORIGIN_RE = /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/
const HOST_RE = /^[A-Za-z0-9.-]+(?::\d{1,5})?$/

export const DEFAULT_API_ORIGIN = 'https://irc-bakend-production.up.railway.app'

const firstOf = (h) => String(Array.isArray(h) ? h[0] : (h ?? '')).split(',')[0].trim()

export function webOrigin(headers = {}, env = {}) {
  const configured = String(env.PUBLIC_WEB_ORIGIN || '').trim().replace(/\/+$/, '')
  if (configured) return ORIGIN_RE.test(configured) ? configured : null
  const host = firstOf(headers['x-forwarded-host']) || firstOf(headers.host)
  if (!HOST_RE.test(host)) return null
  const proto = firstOf(headers['x-forwarded-proto']).toLowerCase()
  return `${proto === 'http' ? 'http' : 'https'}://${host}`
}

export function apiOrigin(env = {}) {
  const v = String(env.PUBLIC_API_ORIGIN || '').trim().replace(/\/+$/, '')
  return ORIGIN_RE.test(v) ? v : DEFAULT_API_ORIGIN
}

/** An address that may appear in an attribute: http(s) absolute, or root-relative resolved against `origin`. Everything else → null. */
export function absUrl(u, origin) {
  const s = typeof u === 'string' ? u.trim() : ''
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
  if (!s || s.length > 2000 || /[\u0000-\u001f\u007f\s\\]/.test(s)) return null
  if (/^https?:\/\/[^/]/i.test(s)) return s
  if (s.startsWith('/') && !s.startsWith('//')) return origin ? origin + s : null
  return null
}

/** The same check without resolving: a value safe to hand to the browser inside the seed (absolute http(s) or root-relative). */
export function safeUrl(u) {
  const s = typeof u === 'string' ? u.trim() : ''
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is refused
  if (!s || s.length > 2000 || /[\u0000-\u001f\u007f\s\\]/.test(s)) return null
  if (/^https?:\/\/[^/]/i.test(s)) return s
  if (s.startsWith('/') && !s.startsWith('//')) return s
  return null
}
