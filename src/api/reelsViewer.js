/* =========================================================
   Reels VIEWER API (backend docs/feed/REELS_VIEWER.md) — the per-reel actions of the full-screen viewer, every one
   with a fallback to the endpoints that already existed, so the viewer keeps working against a backend that has not
   deployed the contract yet:

     PUT/DELETE /reels/{id}/like   → POST/DELETE /posts/{id}/like → POST /posts/{id}/reactions (toggle)
     PUT/DELETE /reels/{id}/save   → POST /posts/{id}/saves (toggle — only sent when it moves the state)
     PUT/DELETE /reels/{id}/repost → (no legacy undo) a REPOST post
     POST /reels/{id}/share        → POST /posts/{id}/share + chat sends
     POST /reels/{id}/not-interested → POST /feed/feedback
     GET /reels/{id}/comments …    → /posts/{id}/comments …

   "Missing" means 404/405/501 WITHOUT one of the contract's own error codes: a real REEL_UNAVAILABLE 404 is an
   answer about the reel, never a reason to fall back.
   ========================================================= */
import { http } from './http.js'
import { assetUrl } from './config.js'
import { posts } from './posts.js'
import { authorFrom, commentFrom } from './adapters.js'
import { noteServerTime } from '../lib/serverClock.js'
import { enrichReelWith } from '../lib/reelItem.js'

const CONTRACT_CODES = new Set([
  'REEL_UNAVAILABLE', 'AUTH_REQUIRED', 'REPOST_DISABLED', 'REPOST_OWN', 'SHARE_DISABLED', 'SHARE_TARGET_INVALID',
  'SHARE_TOO_MANY_TARGETS', 'COMMENTS_OFF', 'COMMENT_RESTRICTED', 'COMMENT_TOO_LONG', 'COMMENT_EMPTY',
  'EDIT_WINDOW_CLOSED', 'NOT_COMMENT_AUTHOR', 'NOT_REEL_OWNER', 'PIN_LIMIT', 'PERMISSION_INVALID', 'COVER_INVALID',
  'CURSOR_INVALID', 'TRANSLATION_UNAVAILABLE', 'RATE_LIMITED',
  // v2 extras
  'COLLECTION_EXISTS', 'COLLECTION_NAME_INVALID', 'COLLECTION_NOT_FOUND', 'DOWNLOAD_DISABLED', 'REMIX_DISABLED',
  'REMIX_SOURCE_INVALID', 'TRANSLATION_LANGUAGE_UNSUPPORTED',
  'COLLECTION_LIMIT', 'NOT_SAVED', 'DOWNLOAD_NOT_READY', 'REMIX_NOT_FOUND', 'SHARE_STORY_NOT_PUBLIC',
  'TRANSLATION_EMPTY', 'TRANSLATION_FAILED',
])
const newKey = () => (globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random().toString(16).slice(2))

/** True when the error says "this endpoint does not exist here" (so the legacy route should answer instead). */
export function isMissingEndpoint(e) {
  if (!e) return false
  if (![404, 405, 501].includes(e.status)) return false
  return !CONTRACT_CODES.has(e.code)
}
export const isReelUnavailable = (e) => e?.code === 'REEL_UNAVAILABLE' || (e?.status === 404 && e?.code === 'REEL_UNAVAILABLE')

const idem = (key) => (key ? { headers: { 'Idempotency-Key': key } } : undefined)
const B = '/api/v1/reels'

/* ---------------------------------------------------------
   The reel item — new fields on top of the legacy card
   --------------------------------------------------------- */

/**
 * Merge the contract's additive fields (REELS_VIEWER.md §1) into a viewer row built by the legacy adapter. Every field
 * is optional: an older backend sends none of them and the row is returned unchanged (lib/reelItem.js).
 */
export function enrichReel(row, dto) {
  return enrichReelWith(row, dto, { toUrl: assetUrl, author: authorFrom, onServerTime: noteServerTime })
}

/* ---------------------------------------------------------
   Endpoints
   --------------------------------------------------------- */

export const reelsViewer = {
  /** GET /reels/{id} — null when the backend lacks it; throws REEL_UNAVAILABLE as an answer. */
  async get(id, adapt) {
    try { return adapt ? adapt(await http.get(`${B}/${id}`)) : await http.get(`${B}/${id}`) }
    catch (e) { if (isMissingEndpoint(e)) return null; throw e }
  },

  /** Idempotent like. Resolves `{ liked, likes? }`. */
  async setLike(id, liked, key) {
    try { return await (liked ? http.put(`${B}/${id}/like`, {}, idem(key)) : http.del(`${B}/${id}/like`, idem(key))) }
    catch (e) {
      if (!isMissingEndpoint(e)) throw e
      try { return await (liked ? http.post(`/api/v1/posts/${id}/like`, {}) : http.del(`/api/v1/posts/${id}/like`)) }
      catch (e2) { if ([404, 405].includes(e2?.status)) return posts.toggleReaction(id); throw e2 }
    }
  },

  /** Idempotent save; `collection` optional. The legacy route is a toggle, so the caller only sends real changes. */
  async setSave(id, saved, key, collection) {
    try {
      return await (saved ? http.put(`${B}/${id}/save`, collection ? { collection } : {}, idem(key)) : http.del(`${B}/${id}/save`, idem(key)))
    } catch (e) {
      if (!isMissingEndpoint(e)) throw e
      return posts.toggleSave(id, collection)
    }
  },

  /** Idempotent repost. Legacy: a new REPOST post (no undo there). */
  async setRepost(id, on, key) {
    try { return await (on ? http.put(`${B}/${id}/repost`, {}, idem(key)) : http.del(`${B}/${id}/repost`, idem(key))) }
    catch (e) {
      if (!isMissingEndpoint(e)) throw e
      if (!on) throw e
      await posts.create({ postType: 'REPOST', visibility: 'PUBLIC', sharedPostId: id, textContent: '', mediaUrls: [], mediaTypes: [] })
      return { reposted: true }
    }
  },

  /** POST /reels/{id}/share. target CHAT | STORY | LINK | SYSTEM. Resolves `{ shares?, link?, sent?, failed? }`. */
  async share(id, { target = 'LINK', conversationIds = [], note = '' } = {}) {
    try { return await http.post(`${B}/${id}/share`, { target, conversationIds, note }, idem(newKey())) }
    catch (e) {
      if (!isMissingEndpoint(e)) throw e
      const r = await posts.recordShare(id, note || undefined).catch(() => null)
      return { shares: r?.shareCount, legacy: true }
    }
  },

  /** POST /reels/{id}/not-interested (scope REEL | CREATOR). */
  async notInterested(id, scope = 'REEL') {
    try { return await http.post(`${B}/${id}/not-interested`, { scope }, idem(newKey())) }
    catch (e) {
      if (!isMissingEndpoint(e)) throw e
      return http.post('/api/v1/feed/feedback', {
        postId: id, kind: 'NOT_INTERESTED', scope: scope === 'CREATOR' ? 'AUTHOR' : 'POST', reason: 'OTHER', surface: 'REELS',
      })
    }
  },

  /** Undo a not-interested (DELETE /feed/feedback/{feedbackId}). */
  undoFeedback(feedbackId) { return http.del(`/api/v1/feed/feedback/${feedbackId}`) },

  /** Comments page: `{ items, nextCursor, pinnedCommentId, commentsEnabled, count }`. sort top | newest | oldest.
   *  The reel route knows top and newest only (it answers newest for anything else), so `oldest` reads the same
   *  comments through the post route (a reel is a post) — see `oldestComments`. */
  async comments(id, { sort = 'top', cursor, limit = 30 } = {}) {
    if (sort === 'oldest') return this.oldestComments(id, { cursor, limit })
    try {
      const r = await http.get(`${B}/${id}/comments`, { sort, cursor, limit })
      return {
        items: (r?.items || []).map(c => ({ ...commentFrom(c), pinned: !!c.pinned, featured: !!c.featured })),
        nextCursor: r?.nextCursor || null,
        pinnedCommentId: r?.pinnedCommentId || null,
        commentsEnabled: r?.commentsEnabled !== false,
        count: typeof r?.count === 'number' ? r.count : null,
      }
    } catch (e) {
      if (!isMissingEndpoint(e)) throw e
      const rows = await posts.comments(id, { pageSize: limit, sort: sort === 'top' ? 'relevant' : 'newest' })
      return { items: rows || [], nextCursor: null, pinnedCommentId: null, commentsEnabled: true, count: null, legacy: true }
    }
  },

  /* Oldest first: the rows and the cursor come from GET /posts/{id}/comments/page?sort=oldest. The first page also
     asks the reel route for ONE row, because only that route knows the pin, the count and whether comments are on;
     the pinned comment still leads. Later pages are the post route alone. */
  async oldestComments(id, { cursor, limit = 30 } = {}) {
    const page = posts.commentPage(id, { sort: 'oldest', cursor, limit })
    if (cursor) { const p = await page; return { items: p.items, nextCursor: p.nextCursor, pinnedCommentId: null, commentsEnabled: true, count: null } }
    const [p, meta] = await Promise.all([page, this.comments(id, { sort: 'top', limit: 1 }).catch(() => null)])
    const pinId = meta?.pinnedCommentId || null
    const pin = pinId ? (meta.items || []).find(c => String(c.id) === String(pinId)) : null
    const rest = pin ? p.items.filter(c => String(c.id) !== String(pinId)) : p.items
    return {
      items: pin ? [{ ...pin, pinned: true, featured: false }, ...rest] : rest,
      nextCursor: p.nextCursor,
      pinnedCommentId: pinId,
      commentsEnabled: meta ? meta.commentsEnabled !== false : true,
      count: meta && typeof meta.count === 'number' ? meta.count : null,
    }
  },

  /** `key` = the idempotency key of THIS comment, reused on Retry so a slow first attempt is never posted twice. */
  async postComment(id, text, replyTo, key) {
    try { return commentFrom(await http.post(`${B}/${id}/comments`, { text, replyTo: replyTo || undefined }, idem(key || newKey()))) }
    catch (e) {
      if (!isMissingEndpoint(e)) throw e
      return replyTo ? posts.addReply(replyTo, { text }) : posts.addComment(id, { text })
    }
  },

  async editComment(id, cid, text) {
    try { return await http.patch(`${B}/${id}/comments/${cid}`, { text }) }
    catch (e) { if (!isMissingEndpoint(e)) throw e; return posts.editComment(cid, text) }
  },

  async deleteComment(id, cid) {
    try { return await http.del(`${B}/${id}/comments/${cid}`) }
    catch (e) { if (!isMissingEndpoint(e)) throw e; return posts.deleteComment(cid) }
  },

  pinComment(id, cid, pinned) { return pinned ? http.put(`${B}/${id}/comments/${cid}/pin`, {}) : http.del(`${B}/${id}/comments/${cid}/pin`) },

  /** Batched viewer events (§3). Resolves null when the endpoint is not deployed. */
  async events(events, opts) {
    try { return await http.post(`${B}/events`, { events }, opts) }
    catch (e) { if (isMissingEndpoint(e)) return null; throw e }
  },

  /** Creator insights; null when not deployed (the caller then shows the row's own counts). */
  async insights(id) {
    try { return await http.get(`${B}/${id}/insights`) }
    catch (e) { if (isMissingEndpoint(e)) return null; throw e }
  },

  /** Creator edits: caption, hideLikeCounts, permissions { comments: EVERYONE|FOLLOWERS|OFF, share, remix }. */
  patch(id, body, opts) { return http.patch(`${B}/${id}`, body, opts) },
  pinToProfile(id, pinned) { return pinned ? http.put(`${B}/${id}/pin`, {}) : http.del(`${B}/${id}/pin`) },
  archive(id, archived) { return archived ? http.put(`${B}/${id}/archive`, {}) : http.del(`${B}/${id}/archive`) },

  async remove(id) {
    try { return await http.del(`${B}/${id}`) }
    catch (e) { if (!isMissingEndpoint(e)) throw e; return http.del(`/api/v1/posts/${id}`) }
  },

  /** Caption translation. Resolves null when unavailable (501 TRANSLATION_UNAVAILABLE or not deployed);
   *  `{ unsupported: true }` when the provider lacks the language (422 TRANSLATION_LANGUAGE_UNSUPPORTED). */
  async translate(id, to) {
    try { return await http.post(`${B}/${id}/translate?to=${encodeURIComponent(to)}`, {}) }
    catch (e) {
      if (e?.code === 'TRANSLATION_LANGUAGE_UNSUPPORTED') return { unsupported: true }
      if (e?.status === 501 || isMissingEndpoint(e)) return null
      throw e
    }
  },

  /* ---- v2 extras (REELS_VIEWER.md "v2 extras") ---------------------------------------------------------------- */

  /** Watermarked download: POST starts (or returns) the job, GET polls it. `{ jobId, status, url, expiresAt }`. */
  requestDownload(id) { return http.post(`${B}/${id}/download`, {}, idem(newKey())) },
  downloadStatus(id) { return http.get(`${B}/${id}/download`) },

  /** Remix: `{ mediaId, audio: ORIGINAL|MINE|BOTH, caption }` → `{ remixId, status }`; then poll remixStatus. */
  remix(id, { mediaId, audio = 'BOTH', caption = '' }) { return http.post(`${B}/${id}/remix`, { mediaId, audio, caption }, idem(newKey())) },
  remixStatus(remixId) { return http.get(`${B}/remixes/${remixId}`) },

  /** Creator defaults for reels created from now on: `{ allowDownload, allowRemix }` (both off by default).
   *  Resolves null when the backend has not deployed it. */
  async creatorSettings() {
    try { return await http.get(`${B}/settings`) }
    catch (e) { if (isMissingEndpoint(e)) return null; throw e }
  },
  saveCreatorSettings(body) { return http.put(`${B}/settings`, body) },

  /** Server QR (public reels only). The viewer renders locally first; this is the fallback image URL. */
  qrUrl(id, kind = 'svg') { return assetUrl(`${B}/${id}/qr.${kind === 'png' ? 'png' : 'svg'}`) },
}

/* ---------------------------------------------------------
   Saved collections (/api/v1/me/collections). `list` resolves null when the backend has not deployed it, so the
   caller falls back to the names carried by saved posts.
   --------------------------------------------------------- */
const C = '/api/v1/me/collections'
const enc = (n) => encodeURIComponent(n)

export const collections = {
  async list() {
    try { return await http.get(C) }
    catch (e) { if (isMissingEndpoint(e)) return null; throw e }
  },
  create(name) { return http.post(C, { name }) },
  rename(name, next) { return http.patch(`${C}/${enc(name)}`, { name: next }) },
  remove(name, deleteItems = false) { return http.del(`${C}/${enc(name)}`, { query: { deleteItems } }) },
  items(name, { cursor, limit = 20 } = {}) { return http.get(`${C}/${enc(name)}/items`, { cursor, limit }) },
  /** Move an already-saved item into a collection. */
  moveItem(name, postId) { return http.put(`${C}/${enc(name)}/items/${postId}`, {}) },
}
