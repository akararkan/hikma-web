/* =========================================================
   Posts service — /api/v1/posts
   Feed, post CRUD, reactions, comments, saves, shares, views.
   Returns VIEW-shaped objects via the adapters.
   ========================================================= */
import { http } from './http.js'
import { feedItemFrom, postFromFeedItem, postFromResponse, commentFrom, suggestionFrom, rawSuggestionFrom, deletedItemFrom } from './adapters.js'

export const posts = {
  /* ---- Home feed ---------------------------------------------------------
     Two shapes over the same ranked pipeline (FEED_API §1):

       feed()  GET /feed        legacy BARE ARRAY. Kept for callers that only
                                want rows (and for `?ranked=false`); the server
                                tail-pins the chronologically-oldest timeline
                                item so `cursor = items.at(-1).createdAt` still
                                paginates correctly.
       home()  GET /feed/home   canonical. items + an explicit
                                nextCursor — the ONLY correct cursor for a
                                ranked page, because ranked order is not
                                chronological order.

     `ranked` defaults to true server-side; pass false for a "Latest" tab (the
     exact pre-ranking chronological read, same response shape). It is only put
     on the wire when explicitly given, so the default stays the server's. */

  /* TRAP: `/feed` takes BOTH `pageSize` and `limit`, and the server resolves
     them as `limit > 0 ? limit : pageSize` — where `limit` itself defaults to
     20. There is therefore no request in which `pageSize` is read: sending
     `pageSize=50` alone silently returns 20 rows. So the effective size is
     always sent as `limit`. (`/feed/home` has no such alias — it takes
     `pageSize` only, and that one is real.) */
  async feed({ cursor, limit, pageSize = 20, ranked } = {}) {
    const rows = await http.get('/api/v1/posts/feed', { cursor, limit: limit || pageSize, ranked })
    // Mixed stream: POST | RESEARCH | QUESTION, by entityType.
    return (rows || []).map(feedItemFrom)
  },

  /** The whole home screen in one request. Viewer-bound: anonymous → empty.
   *  The explore injections are FIRST-PAGE ONLY, so a
   *  cursor page legitimately comes back with items and nothing else. */
  async home({ cursor, pageSize = 20, ranked } = {}) {
    const res = await http.get('/api/v1/posts/feed/home', { cursor, pageSize, ranked })
    return {
      items: (res?.items || []).map(feedItemFrom),
      // Authoritative — never re-derive it from item order (guide §5).
      // null = end of feed.
      nextCursor: res?.nextCursor || null,
      ranked: res?.ranked !== false,
    }
  },

  async byAuthor(authorId, { cursor, pageSize = 20 } = {}) {
    const rows = await http.get(`/api/v1/posts/by-author/${authorId}`, { cursor, pageSize })
    return (rows || []).map(postFromFeedItem)
  },
  // NOTE: the reels feed (§7.3) and reel-watch view (§13.1/§26) are
  // reel-specific and live in their own namespace — see api.reels.

  /* ---- Single post ---- */
  async get(id) {
    return postFromResponse(await http.get(`/api/v1/posts/${id}`))
  },
  async create(command) {
    return postFromResponse(await http.post('/api/v1/posts', command))
  },
  async createMultipart(formData, opts) {
    /* uploadX (XHR) when the caller wants progress/cancel; plain upload otherwise. */
    return postFromResponse(await (opts?.onProgress || opts?.signal
      ? http.uploadX('/api/v1/posts', formData, opts)
      : http.upload('/api/v1/posts', formData, opts)))
  },
  /* PATCH only the allowed fields of the post's type (lib/postActions/editModel.js builds the body). `version` (the number
     the post was read with) goes out as If-Match "<version>": an older server ignores it, a newer one answers 409 / 412
     when the post changed since. Without a version the header is simply left off (an old app's behaviour). */
  async edit(id, command, { version } = {}) {
    const headers = version != null ? { 'If-Match': `"${version}"` } : undefined
    return postFromResponse(await http.patch(`/api/v1/posts/${id}`, command, headers ? { headers } : undefined))
  },
  async remove(id) {
    return http.del(`/api/v1/posts/${id}`)
  },
  /* Soft delete is undone here (30 days). Idempotent: restoring a live post answers 200. 404 after the purge. */
  async restore(id) {
    const dto = await http.post(`/api/v1/posts/${id}/restore`, {})
    return dto && typeof dto === 'object' && dto.id ? postFromResponse(dto) : null
  },
  /* Recently deleted: { items:[{ id, type, thumbnailUrl, deletedAt, purgeAfter }], nextCursor }. No caption text travels. */
  async deletedList({ cursor, limit = 20 } = {}) {
    const res = await http.get('/api/v1/me/posts/deleted', { cursor, limit })
    const rows = Array.isArray(res) ? res : (res?.items || [])
    return {
      items: rows.map(deletedItemFrom).filter(Boolean),
      nextCursor: Array.isArray(res) ? null : (res?.nextCursor || null),
    }
  },
  /* Delete forever, now. 204. */
  purgeDeleted(id) { return http.del(`/api/v1/me/posts/deleted/${id}`) },

  /* ---- Reactions (single LIKE, toggle) ---- */
  toggleReaction(id) { return http.post(`/api/v1/posts/${id}/reactions`, {}) },   // → { liked }
  unreact(id)        { return http.del(`/api/v1/posts/${id}/reactions`) },
  reactedByMe(id)    { return http.get(`/api/v1/posts/${id}/reactions/me`) },
  // §11.4 — posts a user has liked (light {userId,createdAt,postId} tuples; hydrate via get)
  reactionHistory(userId, pageSize = 20) { return http.get(`/api/v1/posts/users/${userId}/reactions`, { pageSize }) },

  /* ---- Comments & replies ---- */
  /* `sort`: relevant (people you follow first) | newest | oldest. Left off the wire
     when not given, so the server's default (oldest — the pre-v2 behaviour) applies. */
  async comments(postId, { cursor, pageSize = 20, sort } = {}) {
    const rows = await http.get(`/api/v1/posts/${postId}/comments`, { cursor, pageSize, sort })
    return (rows || []).map(commentFrom)
  },
  /* One page of top-level comments in the order asked for (docs/fixes/BRIEF.md §6): `sort` relevant | newest | oldest,
     an opaque `cursor` that belongs to that sort (a new sort starts again without one). → { items, nextCursor }.
     A server without the route answers through the list route above: same order, first page only. */
  async commentPage(postId, { sort = 'relevant', cursor, limit = 20 } = {}) {
    try {
      const r = await http.get(`/api/v1/posts/${postId}/comments/page`, { sort, cursor, limit })
      return {
        items: [...(r?.pinned || []), ...(r?.items || [])].map(commentFrom),
        nextCursor: r?.hasMore === false ? null : (r?.nextCursor || null),
      }
    } catch (e) {
      const noRoute = [404, 405, 501].includes(e?.status) && (!e?.code || e.code === 'ENDPOINT_NOT_FOUND')   // not "this post is gone"
      if (cursor || !noRoute) throw e
      return { items: await this.comments(postId, { pageSize: limit, sort }), nextCursor: null, legacy: true }
    }
  },
  async addComment(postId, { text, mediaUrl = null, mediaType = null }) {
    return commentFrom(await http.post(`/api/v1/posts/${postId}/comments`, { text, mediaUrl, mediaType }))
  },
  async replies(commentId, { pageSize = 20 } = {}) {
    const rows = await http.get(`/api/v1/posts/comments/${commentId}/replies`, { pageSize })
    return (rows || []).map(commentFrom)
  },
  async addReply(commentId, { text, mediaUrl = null }) {
    // ReplyResponse shares CommentResponse's fields → adapt the same way (§14.3)
    return commentFrom(await http.post(`/api/v1/posts/comments/${commentId}/replies`, { text, mediaUrl }))
  },
  editComment(commentId, text) { return http.patch(`/api/v1/posts/comments/${commentId}`, { text }) },
  deleteComment(commentId)     { return http.del(`/api/v1/posts/comments/${commentId}`) },
  toggleCommentReaction(postId, commentId) {
    return http.post(`/api/v1/posts/${postId}/comments/${commentId}/reactions`, {})
  },
  // §12.2 — explicit comment unlike (idempotent; no-op if not liked)
  unreactComment(postId, commentId) {
    return http.del(`/api/v1/posts/${postId}/comments/${commentId}/reactions`)
  },

  /* ---- Saves / shares / views ---- */
  toggleSave(id, collection)  { return http.post(`/api/v1/posts/${id}/saves`, {}, { query: { collection } }) },
  unsave(id)                  { return http.del(`/api/v1/posts/${id}/saves`) },
  savedByMe(id)               { return http.get(`/api/v1/posts/${id}/saves/me`) },
  async savedPosts(userId, { cursor, pageSize = 20 } = {}) {
    const rows = await http.get(`/api/v1/posts/users/${userId}/saves`, { cursor, pageSize })
    return (rows || []).map(postFromResponse)
  },
  share(id, caption)  { return http.post(`/api/v1/posts/${id}/shares`, caption ? { caption } : {}) },
  sharesList(id, pageSize = 20) { return http.get(`/api/v1/posts/${id}/shares`, { pageSize }) },   // §16.2 recent shares
  // ShareLinkInfo {shortUrl, canonicalUrl, token, shareCount}. shareLink previews (no bump);
  // recordShare bumps shareCount + writes the ledger + notifies the author (POST_SHARED).
  shareLink(id)       { return http.get(`/api/v1/posts/${id}/share-link`) },
  recordShare(id, caption) { return http.post(`/api/v1/posts/${id}/share`, caption ? { caption } : {}) },
  recordView(id)      { return http.post(`/api/v1/posts/${id}/views`, {}) },

  /* ---- Friend suggestions — "People you may know" -------------------------
     Every route here acts on the JWT PRINCIPAL: one user can never read or
     mutate another's suggestion state, so there is no `userId` param on any
     of them (the old one is gone server-side, not merely ignored).

     Two read shapes over the same store:

       suggestions()          raw `friend_suggestions_by_user` rows. `score` is
                              the ×10 fixed-point int and identity is NOT
                              hydrated — kept for back-compat/debug only.
       suggestionsDetailed()  canonical. Candidate identity is join-fetched
                              (avatars are real), deleted candidates are
                              dropped, `score` is the true double, and
                              `reason` is the engine's top-signals label.
     Render from the detailed one. */

  async suggestions({ limit = 20 } = {}) {
    const rows = await http.get('/api/v1/posts/suggestions', { limit })
    return (rows || []).map(rawSuggestionFrom).filter(Boolean)
  },

  async suggestionsDetailed({ limit = 20 } = {}) {
    const rows = await http.get('/api/v1/posts/suggestions/detailed', { limit })
    return (rows || []).map(suggestionFrom).filter(Boolean)
  },

  /* Explicit negative feedback. NOT the same as "hide it for now": it writes a
     `suggestion_dismissals` row AND deletes the stored suggestion, so the
     person is gone now and excluded from every future recompute. Permanent —
     confirm before calling it on anything the user might have mis-tapped. */
  dismissSuggestion(candidateId) { return http.post(`/api/v1/posts/suggestions/${candidateId}/dismiss`, {}) },   // 204

  /* 202 Accepted — the recompute is async, so the caller must re-READ after a
     beat rather than expecting fresh rows in the response. Also fired
     server-side on follow / unfollow / contact sync, which covers most cases;
     call this for onboarding and pull-to-refresh. */
  recomputeSuggestions() { return http.post('/api/v1/posts/suggestions/recompute', {}) },
}
