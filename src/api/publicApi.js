/* =========================================================
   The public (guest) API — GET /api/v1/public/** (docs/guest/BRIEF.md section 6). One seam for everything a visitor reads.

   What makes it different from http.js, on purpose:
     · credential-free: `credentials: 'omit'`, and it NEVER reads the session — no Authorization header, no cookie. A signed-in
       app keeps using the normal endpoints; this module is for people who are not signed in (and for the public pages).
     · X-Guest-Id (the random device id, only when valid) and X-App-Language ride on every call; the server counts requests per
       device and per IP, nothing else is sent. Search text, ids and tokens are never logged here (nothing in this file logs).
     · one "not available" state: a 404 — whatever its body says — becomes the same PublicNotAvailable, so a stranger cannot
       learn whether a thing is hidden, private, removed or never existed.
     · 429 → ApiError with retryAfterSeconds from the Retry-After header (the screens say "Please wait N seconds").
     · injectable transport (a fetch-compatible function), so tests need no network.
   GET only. There is no write here and no auto-retry.
   ========================================================= */
import { ApiError, buildUrl, parseJson } from './http.js'
import { isValidGuestId } from '../lib/guest/guest.js'
import { guestStore } from '../lib/guest/guestStore.js'
import { takeBrowserSeed } from '../lib/guest/seed.js'
import { uiLang } from '../lib/uiLang.js'
import { pageOf, postViewFrom, reelViewFrom, commentViewFrom, profileViewFrom, personViewFrom, tagCountFrom, tagHeadFrom } from './publicAdapters.js'

export const PUBLIC_PREFIX = '/api/v1/public'

/** The one answer for hidden, private, removed, minor, flagged and never-existed. */
export class PublicNotAvailable extends ApiError {
  constructor() { super(404, 'NOT_AVAILABLE', 'Not available', null); this.name = 'PublicNotAvailable' }
}
export const isNotAvailable = (e) => e instanceof PublicNotAvailable
export const isOfflineError = (e) => e?.code === 'NETWORK'
export const isRateLimitedError = (e) => e?.status === 429

const defaultTransport = (url, init) => fetch(url, init)

export function createPublicApi({ transport = defaultTransport, guestId = () => guestStore.guestId(), language = () => { try { return uiLang() } catch { return 'en' } }, seed = takeBrowserSeed } = {}) {
  async function get(path, query) {
    /* The server already read this answer for the page that is open (window.__GUEST_SEED__, lib/guest/seed.js): use it once, no request. */
    const seeded = seed(path, query)
    if (seeded !== null && seeded !== undefined) return seeded
    const headers = { Accept: 'application/json' }
    const id = guestId()
    if (isValidGuestId(id)) headers['X-Guest-Id'] = id
    const lang = language()
    if (lang) headers['X-App-Language'] = lang
    let res
    try {
      res = await transport(buildUrl(PUBLIC_PREFIX + path, query), { method: 'GET', headers, credentials: 'omit', cache: 'default' })
    } catch {
      throw new ApiError(0, 'NETWORK', 'No connection', null)           // offline or blocked: the screen shows "No connection" + Retry
    }
    if (res.status === 404) throw new PublicNotAvailable()               // the body is never read: one state for every reason
    if (res.status === 429) {
      const header = parseInt(res.headers?.get?.('Retry-After') ?? '', 10)
      const secs = Number.isFinite(header) && header > 0 ? Math.min(header, 600) : 5
      const err = new ApiError(429, 'RATE_LIMITED', 'Too many requests', null)
      err.retryAfterSeconds = secs
      throw err
    }
    const text = await res.text().catch(() => '')
    if (!res.ok) throw new ApiError(res.status, 'PUBLIC_ERROR', `Request failed (${res.status})`, null)
    if (!text) return null
    try { return parseJson(text) } catch { throw new ApiError(res.status, 'PUBLIC_BAD_BODY', 'Unreadable answer', null) }
  }
  const enc = encodeURIComponent
  const lim = (limit, max) => (limit ? Math.max(1, Math.min(limit, max)) : undefined)
  const listQuery = ({ lang, cursor, limit } = {}, max = 20) => ({ lang, cursor, limit: lim(limit, max) })

  return {
    get,
    /* raw DTOs */
    raw: {
      reels: (o) => get('/reels', listQuery(o, 10)),
      posts: (o) => get('/posts', listQuery(o, 10)),
      post: (id) => get(`/posts/${enc(id)}`),
      comments: (id, o) => get(`/posts/${enc(id)}/comments`, listQuery(o, 20)),
      user: (username) => get(`/users/${enc(username)}`),
      userPosts: (username, o) => get(`/users/${enc(username)}/posts`, listQuery(o, 20)),
      popularUsers: (o) => get('/users/popular', listQuery(o, 20)),
      searchUsers: (q, o) => get('/search/users', { q, limit: lim(o?.limit, 20) }),
      searchTags: (q, o) => get('/search/tags', { q, limit: lim(o?.limit, 20) }),
      trendingTags: (o) => get('/tags/trending', { limit: lim(o?.limit, 20) }),
      tag: (tag, o) => get(`/tags/${enc(tag)}`, listQuery(o, 20)),
    },
    /* view shapes: what the existing screens render */
    async reels(o) { return pageOf(await this.raw.reels(o), reelViewFrom) },
    async posts(o) { return pageOf(await this.raw.posts(o), postViewFrom) },
    async post(id) { const p = postViewFrom(await this.raw.post(id)); if (!p) throw new PublicNotAvailable(); return p },
    /** One reel by id as a viewer row (a reel is a post whose kind is reel). */
    async reel(id) { const r = reelViewFrom(await this.raw.post(id)); if (!r) throw new PublicNotAvailable(); return r },
    async comments(id, o) { return pageOf(await this.raw.comments(id, o), commentViewFrom) },
    async user(username) { const u = profileViewFrom(await this.raw.user(username)); if (!u) throw new PublicNotAvailable(); return u },
    async userPosts(username, o) { return pageOf(await this.raw.userPosts(username, o), postViewFrom) },
    async popularUsers(o) { return pageOf(await this.raw.popularUsers(o), personViewFrom) },
    async searchUsers(q, o) {
      const text = String(q ?? '').trim()
      if (Array.from(text).length < 2) return { items: [], next: null }   // the server needs 2+ characters; do not spend a request
      return pageOf(await this.raw.searchUsers(text, o), personViewFrom)
    },
    async tag(tag, o) { return pageOf(await this.raw.tag(tag, o), postViewFrom) },
    /** The tag page: its head (key, label, post count) plus the first/next page of posts. */
    async tagPage(tag, o) { const res = await this.raw.tag(tag, o); return { ...tagHeadFrom(res, tag), ...pageOf(res, postViewFrom) } },
    async searchTags(q, o) {
      const text = String(q ?? '').trim().replace(/^#+/, '')
      if (Array.from(text).length < 2) return { items: [], next: null }
      return pageOf(await this.raw.searchTags(text, o), tagCountFrom)
    },
    /** The real trending list (last 7 days, server side). */
    async trendingTags(o) { return pageOf(await this.raw.trendingTags(o), tagCountFrom) },
  }
}

export const publicApi = createPublicApi()
