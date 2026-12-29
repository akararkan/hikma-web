/* =========================================================
   Reels service — the reel-SPECIFIC slice of the post API.

   A reel is a post (postType=REEL), so CREATION is NOT here —
   reels are created through the generic post create with
   postType=REEL (see posts.create / posts.createMultipart;
   the backend additionally fans REELs into reels_by_day, §6.1).

   These are the endpoints that are reel-only and therefore kept
   separate from the generic post handling:
     - global reels discover feed   → POST_API §7.3
     - reel-watch view (REEL_WATCH) → POST_API §13.1 / §26
   ========================================================= */
import { http } from './http.js'
import { assetUrl } from './config.js'
import { postFromFeedItem, postFromResponse, authorFrom, timeAgo } from './adapters.js'
import { reelCardFrom } from './feed.js'

/** ReelViewResponse (watch-history entry) → view shape. */
function reelViewFrom(dto) {
  const r = dto.reel || {}
  return {
    id: dto.id,                                  // reelViewId (for delete)
    reelId: r.id,
    watchedSeconds: dto.watchedSeconds || 0,
    title: r.textPreview || '',
    mediaUrl: assetUrl(r.mediaUrl),
    thumb: assetUrl(r.thumbnailUrl || null),
    durationSeconds: r.durationSeconds || null,
    _author: authorFrom(r.author, r.author?.id),
    time: dto.timeAgo || timeAgo(dto.watchedAt),
    /* The server stamps watchedAt in UTC without a zone suffix; read it as UTC so "Today" is the reader's today. */
    watchedAt: dto.watchedAt ? Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(dto.watchedAt) ? dto.watchedAt : dto.watchedAt + 'Z') || null : null,
    /* `available` comes with the reel's summary (server, 2026-12-29): false = gone or no longer visible to the viewer. */
    unavailable: dto.available === false,
    _filled: typeof dto.available === 'boolean',
  }
}

/* FALLBACK for a backend whose watch history returns only the reel's id (no `available` flag): each distinct reel
   is read once through the ordinary post read — which applies the same visibility and moderation rules as
   everywhere else — and remembered for the session. A reel that is gone or not visible stays a plain tile. */
const watchedReelCache = new Map()   // reelId → Promise<{ title, mediaUrl, thumb, _author } | null>
function watchedReelInfo(reelId) {
  if (!watchedReelCache.has(reelId)) {
    watchedReelCache.set(reelId, http.get(`/api/v1/posts/${reelId}`).then(dto => {
      const post = postFromResponse(dto)
      const video = (post.media || []).find(m => m.type === 'VIDEO')
      return { title: post.body || '', mediaUrl: video?.mp4Url || null, thumb: video?.poster || null, _author: post._author }
    }).catch(() => null))
  }
  return watchedReelCache.get(reelId)
}
async function fillWatched(rows) {
  await Promise.allSettled(rows.filter(r => r.reelId && !r._filled && !r.mediaUrl && !r.thumb).map(async (r) => {
    const info = await watchedReelInfo(r.reelId)
    if (!info) { r.unavailable = true; return }
    r.title = r.title || info.title; r.mediaUrl = info.mediaUrl; r.thumb = info.thumb
    if (info._author?.id) r._author = info._author
  }))
  return rows
}

export const reels = {
  /* GET /api/v1/reels/feed — the Reels engine (spec §14): retrieval from many
     sources, eligibility, ranking, sequencing, friend and exploration slots.
     The server owns the session: send `sessionId` back with every following
     request of one scroll (omit it to start a fresh one). `nextCursor` is
     opaque. `allCaughtUp` means "no more good reels" — the end, not an error;
     the server never pads with filler. `wellbeing` carries the break nudge
     { takeBreak, lateNight, suppressAutoplay, breakAfterMinutes, continuousMinutes }.
     Auth required (401 anonymous) — callers fall back to forYou(). */
  async feedV2({ cursor, batch = 10, sessionId, signal } = {}) {
    const res = await http.get('/api/v1/reels/feed', { cursor, batch, sessionId }, { signal })
    return {
      items: (res?.items || []).map(reelCardFrom),
      nextCursor: res?.nextCursor || null,
      sessionId: res?.sessionId || sessionId || null,
      batchId: res?.batchId || null,
      allCaughtUp: !!res?.allCaughtUp,
      wellbeing: res?.wellbeing || null,
    }
  },

  /* GET /api/v1/reels/friends — reels made or shared by people you follow. */
  async friends({ cursor, limit = 20, signal } = {}) {
    const res = await http.get('/api/v1/reels/friends', { cursor, limit }, { signal })
    return { items: (res?.items || []).map(reelCardFrom), nextCursor: res?.nextCursor || null }
  },

  /* POST /api/v1/reels/{id}/events — raw watch observations for ONE reel (≤50
     per call; events naming another reel are ignored). The server derives
     qualified / fast-skip / completed itself. 202 {accepted, ignored, duplicates}. */
  sendEvents(reelId, events, opts) {
    return http.post(`/api/v1/reels/${reelId}/events`, { events }, opts)
  },

  /* POST /api/v1/reels/session/end — frees the server-side session state. */
  endSession(sessionId, opts) {
    return http.post(`/api/v1/reels/session/end?sessionId=${encodeURIComponent(sessionId)}`, {}, opts)
  },

  /* GET /api/v1/posts/reels/for-you — ranked discover feed (engagement ×
     recency-decay × follow-boost). Auth optional; anon gets global ranking. */
  async forYou({ pageSize = 20 } = {}) {
    const rows = await http.get('/api/v1/posts/reels/for-you', { pageSize })
    return (rows || []).map(postFromFeedItem)
  },

  /* GET /api/v1/posts/reels/following — reels from accounts the viewer
     follows, newest first. Auth required; anon → empty list. Cursor = the
     createdAt of the last item from the previous page. */
  async following({ cursor, pageSize = 20 } = {}) {
    const rows = await http.get('/api/v1/posts/reels/following', { cursor, pageSize })
    return (rows || []).map(postFromFeedItem)
  },

  /* GET /api/v1/posts/reels/following/new-count — the Following-tab badge:
     reels from followed accounts posted in the last 7 days that this viewer
     has no watch session for (REELS §2b). `postIds` ride along so the client
     can strike a reel the moment it is watched instead of refetching.
     FALLBACK for a backend without the endpoint (404): the same answer is
     assembled client-side from page one of /reels/following and the viewer's
     recent watch history — two reads, same shape. */
  async followingNew() {
    try {
      const r = await http.get('/api/v1/posts/reels/following/new-count')
      const postIds = (r?.postIds || []).map(String)
      return { count: r?.count ?? postIds.length, postIds }
    } catch (e) {
      if (e?.status !== 404) throw e
      const [rows, hist] = await Promise.all([
        http.get('/api/v1/posts/reels/following', { pageSize: 50 }).catch(() => []),
        http.get('/api/v1/users/me/reels/watched', { page: 0, size: 100 }).catch(() => null),
      ])
      const seen = new Set((hist?.content || []).map(w => String(w.reel?.id ?? w.postId ?? '')))
      const since = Date.now() - 7 * 864e5
      const postIds = (rows || [])
        .filter(r => r?.id && r.createdAt && new Date(r.createdAt).getTime() > since && !seen.has(String(r.id)))
        .map(r => String(r.id))
      return { count: postIds.length, postIds }
    }
  },

  /* REELS_API §17.2  GET /api/v1/posts/reels/by-author/{authorId}
     Reel-only slice of an author's posts, newest first, cursor-paginated —
     the profile Reels tab. Pairs with reelCount from /users/{id}/stats so the
     tab count and list always agree (don't client-filter the mixed by-author
     feed — a 20-row page can contain zero reels). */
  async byAuthor(authorId, { cursor, pageSize = 20 } = {}) {
    const rows = await http.get(`/api/v1/posts/reels/by-author/${authorId}`, { cursor, pageSize })
    return (rows || []).map(postFromFeedItem)
  },

  /* §7.3  GET /api/v1/posts/reels   (alias: GET /api/v1/posts/feed/reels)
     Global, day-bucketed by UTC date, chronological within a day.
     `day` = 'YYYY-MM-DD' (UTC); omit for today. Anonymous-safe. Legacy
     discover — prefer for-you/following above. */
  async feed({ day, pageSize = 20 } = {}) {
    const rows = await http.get('/api/v1/posts/reels', { day, pageSize })
    return (rows || []).map(postFromFeedItem)
  },

  /* REELS_API §12.1  POST /api/v1/posts/{postId}/reels/view
     Records a watch SESSION (not deduped) carrying `watchedSeconds` in the
     JSON body → drives the "Watched reels" history. It does NOT bump the
     post's view_count — call posts.recordView (§11) separately for that.
     Fire-and-forget after a dwell threshold. */
  recordWatch(postId, watchedSeconds = 0) {
    return http.post(`/api/v1/posts/${postId}/reels/view`, { watchedSeconds })
  },

  /* REELS_API §12.2-12.4  reel-specific watch history.
     GET /api/v1/users/me/reels/watched/page?since=&until=&cursor=&limit= — newest first by cursor; `since` (inclusive)
     and `until` (exclusive) are ms timestamps here and ISO instants on the wire. Each row carries the reel's caption,
     still, video and author, or `available: false`.
     FALLBACK for a backend without the route (404): the old list (its first page only, ids only), each reel read
     separately and the date range applied here. */
  async watched({ cursor, since, until, size = 24 } = {}) {
    const iso = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : undefined)
    try {
      const res = await http.get('/api/v1/users/me/reels/watched/page', { since: iso(since), until: iso(until), cursor: cursor || undefined, limit: size })
      return { items: (res?.items || []).map(reelViewFrom), nextCursor: res?.nextCursor || null }
    } catch (e) {
      if (e?.status !== 404) throw e
      if (cursor) return { items: [], nextCursor: null }
      const res = await http.get('/api/v1/users/me/reels/watched', { page: 0, size: 100 })
      const rows = (res?.content || []).map(reelViewFrom)
        .filter(w => (!since || (w.watchedAt != null && w.watchedAt >= since)) && (!until || (w.watchedAt != null && w.watchedAt < until)))
      return { items: await fillWatched(rows), nextCursor: null }
    }
  },
  deleteWatched(reelViewId) { return http.del(`/api/v1/users/me/reels/watched/${reelViewId}`) },
  clearWatched()            { return http.del('/api/v1/users/me/reels/watched') },
}
