/* =========================================================
   The renderer's ONE way to read the public API (GET ${PUBLIC_API_ORIGIN}/api/v1/public/**). The seam is `fetchImpl`, so tests
   (and scripts/ssr-smoke.mjs) run without a network.

   What is sent: Accept and nothing else. The renderer is a server: it never forwards the visitor's cookies or Authorization header,
   and it sends no X-Guest-Id (a guest id belongs to a device, not to a server). What is read: JSON.
   Answers: { ok:true, data } · { ok:false, reason:'missing' } for every 4xx that is not a rate limit (hidden, private, removed, malformed
   look the same) · { ok:false, reason:'error' } for 429, 5xx, a network failure, a timeout or an unreadable body (the page then falls
   back to the plain shell and the browser asks for itself). Never logs.
   ========================================================= */
import { apiOrigin } from './origin.js'

export const PUBLIC_PREFIX = '/api/v1/public'

export function createReader({ fetchImpl = globalThis.fetch, env = {}, timeoutMs = 4000 } = {}) {
  const base = apiOrigin(env)
  /* The server-to-server key (backend docs/guest/RENDER_KEY.md): the renderer calls from shared IPs with no guest id, so it asks for its own bucket.
     Sent only to the configured API origin, never logged, never put in a page. Empty = not used. */
  const renderKey = String(env.GUEST_RENDER_KEY || '').trim()
  async function get(path, { prefix = PUBLIC_PREFIX } = {}) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null
    try {
      const res = await fetchImpl(base + prefix + path, { method: 'GET', headers: renderKey ? { Accept: 'application/json', 'X-Render-Key': renderKey } : { Accept: 'application/json' }, redirect: 'manual', signal: ctl?.signal })
      if (res.status === 429 || res.status >= 500 || res.status === 0) return { ok: false, reason: 'error' }
      if (res.status >= 300) return { ok: false, reason: 'missing' }            // 404 and every other refusal read the same; a redirect is not an answer
      const text = await res.text()
      let data
      try { data = JSON.parse(text) } catch { return { ok: false, reason: 'error' } }
      return data && typeof data === 'object' ? { ok: true, data } : { ok: false, reason: 'error' }
    } catch {
      return { ok: false, reason: 'error' }
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
  const enc = encodeURIComponent
  return {
    get,
    post: (id) => get(`/posts/${enc(id)}`),
    comments: (id) => get(`/posts/${enc(id)}/comments?limit=20`),
    user: (username) => get(`/users/${enc(username)}`),
    userPosts: (username) => get(`/users/${enc(username)}/posts?limit=20`),
    tag: (tag) => get(`/tags/${enc(tag)}?limit=20`),
    policy: (key) => get(`/policies/${enc(key)}`, { prefix: '/api/v1/app' }),
  }
}
