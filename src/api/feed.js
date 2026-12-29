/* =========================================================
   Feed service — /api/v1/feed, the personalised feed (v2).

   Web port of the mobile service (nibras-mobile
   src/features/feeds/services/feed.js). One request per page, every surface
   the same shape:

     { feedSessionId, requestId, degraded, items[], nextCursor, allCaughtUp }

   Rules the screens rely on (backend docs/feed/FEED_V2.md):
     · items are rendered IN ORDER RECEIVED — the server composes the page
       (slot budgets, diversity) and a client re-sort fights it;
     · `nextCursor` is opaque and authoritative; null = the end;
     · pass `feedSessionId` back with every page of ONE scroll so the server
       can hold "one story per post" and the friend-activity budget across
       pages — start a NEW session on refresh by omitting it.
   ========================================================= */
import { http } from './http.js'
import { assetUrl } from './config.js'
import { feedItemFrom, postFromFeedItem, timeAgo, modFlags } from './adapters.js'
import { enrichReel } from './reelsViewer.js'

/* ---- adapters ------------------------------------------------------------ */

function actorFrom(a) {
  return {
    id: a?.userId || a?.id || '',
    name: a?.displayName || 'Someone',
    avatar: a?.avatarUrl ? assetUrl(a.avatarUrl) : null,
    relationship: a?.relationship || null,
  }
}

const REEL_VERB = { LIKED: 'liked', REACTED: 'reacted', COMMENTED: 'commented', REPLIED: 'replied', SHARED: 'shared', ANSWERED: 'answered' }
const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || n

/** The Reels engine ships actors + an action but NO headline (unlike the post feed): build the
 *  same {key, params} the catalogue expects — social.reel.<verb>.<one|two|many>. */
function reelHeadline(action, actors, total) {
  const verb = REEL_VERB[action]
  if (!verb || !actors.length) return null
  const a = firstName(actors[0].name)
  if (total <= 1 || actors.length < 2) return { key: `social.reel.${verb}.one`, params: { name: a } }
  const b = firstName(actors[1].name)
  if (total === 2) return { key: `social.reel.${verb}.two`, params: { a, b } }
  return { key: `social.reel.${verb}.many`, params: { a, b, count: total - 2 } }
}

/** SocialContextDto → { action, placement, actors[], total, headline:{key,params} } (null when absent). */
export function socialFrom(s, { reel = false } = {}) {
  if (!s) return null
  const actors = (s.actors || []).map(actorFrom)
  const total = s.totalActorCount || actors.length
  return {
    action: s.primaryAction || null,
    placement: s.placement || 'HEADER',
    actors,
    total,
    headline: s.headline
      ? { key: s.headline.i18nKey, params: s.headline.params || {} }
      : reel ? reelHeadline(s.primaryAction, actors, total) : null,
  }
}

/** A Reels-engine card (feed unit / reels feed / friends) → the web's post view + `_reel`. */
export function reelCardFrom(r) {
  const c = r?.counts || {}
  const dto = {
    id: r.reelId || r.id,
    authorId: r.creator?.id,
    author: { id: r.creator?.id, fullName: r.creator?.displayName, profileImage: r.creator?.avatarUrl, username: null },
    entityType: 'POST',
    postType: 'REEL',
    textPreview: r.text || '',
    mediaUrl: r.video?.posterUrl || null,
    videoUrl: r.video?.url || null,
    videoHlsUrl: r.video?.hlsUrl || null,
    reactionCount: c.likes || 0, commentCount: c.comments || 0, shareCount: c.shares || 0, saveCount: 0, viewCount: 0,
    likedByMe: !!r.likedByMe, savedByMe: !!r.savedByMe,
    createdAt: r.createdAt || null,
  }
  const row = {
    ...postFromFeedItem(dto),
    kind: 'POST',
    durationMs: r.video?.durationMs || null,
    viewerFollows: !!r.creator?.viewerFollows,
    ...modFlags(r),                // text moderation v2: `limited` caption, the author's `limitedNote` / `decisionId`
    _reel: {
      social: socialFrom(r.socialContext, { reel: true }),
      reasons: r.reasonCodes || [],
      language: r.language || null,
    },
  }
  /* The Reels viewer contract (backend docs/feed/REELS_VIEWER.md) adds author.handle / publishedAt / counts.saves /
     viewer / permissions / ownerStatus … beside these legacy fields; an older backend sends none of them. */
  return enrichReel(row, r)
}

/** One API story → the row the home list renders (null when it carries nothing renderable). */
export function storyFrom(s) {
  if (s?.kind === 'REELS_UNIT') {
    return {
      kind: 'REELS_UNIT', id: s.storyId,
      reels: (s.reels || []).map(reelCardFrom),
      _story: { id: s.storyId, type: 'REELS_UNIT' },
    }
  }
  const p = s?.post
  if (!p) return null
  const a = p.author || {}
  const media = p.media || []
  const vid = media.find(m => m.type === 'VIDEO')
  const img = media.find(m => m.type === 'IMAGE')
  const cn = p.counts || {}
  const vs = p.viewerState || {}
  const dto = {
    id: p.id,
    authorId: a.id,
    author: { id: a.id, username: a.username, fullName: a.displayName, profileImage: a.avatarUrl, role: a.role, verified: !!a.verified },
    entityType: p.entityType,
    postType: p.postType,
    textPreview: p.text?.preview || '',
    mediaUrl: vid ? vid.posterUrl : img?.url,
    videoUrl: vid?.url,
    videoHlsUrl: vid?.hlsUrl,
    reactionCount: cn.reactions || 0, commentCount: cn.comments || 0, shareCount: cn.shares || 0,
    saveCount: cn.saves || 0, viewCount: cn.views || 0,
    likedByMe: !!vs.reaction, savedByMe: !!vs.saved,
    createdAt: p.createdAt,
  }
  const item = feedItemFrom(dto)
  /* A post with several images: the legacy adapter keeps one slot per feed row,
     the v2 card carries them all — rebuild the strip so an album stays an album. */
  const images = media.filter(m => m.type === 'IMAGE' && m.url)
  if ((item.kind === 'POST' || !item.kind) && !vid && images.length > 1) {
    item.media = images.map(m => {
      const url = assetUrl(m.url)
      return { type: 'IMAGE', url, label: 'image', bg: `center/cover no-repeat url("${url}")`, ratio: '16/10' }
    })
  }
  const featured = (s.featuredComments || []).map(f => ({
    id: f.commentId,
    author: actorFrom(f.author),
    text: f.text || '',
    createdAt: f.createdAt || null,
    time: timeAgo(f.createdAt),
    social: !!f.isSocial,
    reason: f.reason || null,
    dir: f.textDirection || 'ltr',
    likes: f.counts?.likes || 0,
    replies: f.counts?.replies || 0,
  }))
  return {
    ...item,
    dir: p.text?.direction || p.textDirection || 'ltr',
    language: p.language || null,
    myReaction: vs.reaction || null,
    _story: {
      id: s.storyId,
      type: s.storyType,
      social: socialFrom(s.socialContext),
      featured,
      reasons: s.reasonCodes || [],
      reactionTypes: p.reactionSummary?.topTypes || [],
      namedLikers: p.reactionSummary?.namedActors || [],
    },
  }
}

function page(res) {
  return {
    items: (res?.items || []).map(storyFrom).filter(Boolean),
    nextCursor: res?.nextCursor || null,
    sessionId: res?.feedSessionId || null,
    requestId: res?.requestId || null,
    allCaughtUp: !!res?.allCaughtUp,
    degraded: !!res?.degraded,
  }
}

/** The wire surface an impression batch is attributed to, per feed mode. */
export const FEED_SURFACE = {
  'for-you': 'FOR_YOU', latest: 'FOLLOWING', top: 'FOLLOWING', friends: 'FRIENDS',
  trending: 'TRENDING', research: 'RESEARCH', questions: 'QUESTIONS',
}

export const feed = {
  /** GET /feed/for-you — followed posts, friend activity, interests, discovery, a Reels unit. */
  async forYou({ cursor, limit = 20, sessionId, signal } = {}) {
    return page(await http.get('/api/v1/feed/for-you', { cursor, limit, sessionId }, { signal }))
  },
  /** GET /feed/following — strict chronological ("Latest"); `top` ranks the same window. */
  async following({ cursor, limit = 20, sessionId, top = false, signal } = {}) {
    return page(await http.get('/api/v1/feed/following', { cursor, limit, sessionId, order: top ? 'top' : undefined }, { signal }))
  },
  async friends({ cursor, limit = 20, sessionId, signal } = {}) {
    return page(await http.get('/api/v1/feed/friends', { cursor, limit, sessionId }, { signal }))
  },
  /** scope: global | region | topic | community (+ scopeId for topic / community). */
  async trending({ cursor, limit = 20, scope, scopeId, signal } = {}) {
    return page(await http.get('/api/v1/feed/trending', { cursor, limit, scope, scopeId }, { signal }))
  },
  async research({ cursor, limit = 20, signal } = {}) {
    return page(await http.get('/api/v1/feed/research', { cursor, limit }, { signal }))
  },
  async questions({ cursor, limit = 20, signal } = {}) {
    return page(await http.get('/api/v1/feed/questions', { cursor, limit }, { signal }))
  },
  /** One page of the feed for `mode` (for-you | latest | top | friends | trending | research | questions). */
  load(mode, opts = {}) {
    switch (mode) {
      case 'latest': return feed.following(opts)
      case 'top': return feed.following({ ...opts, top: true })
      case 'friends': return feed.friends(opts)
      case 'trending': return feed.trending(opts)
      case 'research': return feed.research(opts)
      case 'questions': return feed.questions(opts)
      default: return feed.forYou(opts)
    }
  },
  /** How many followed posts are newer than `since` (an ISO instant or a feed cursor) — the "New posts" pill. */
  newCount(since) { return http.get('/api/v1/feed/new-count', { since }) },

  /* ---- what the viewer DOES to the feed ---- */

  /** Batched, idempotent by eventId. The server decides what counts as a qualified impression. */
  impressions({ requestId, surface = 'FOR_YOU', events }, opts) {
    return http.post('/api/v1/feed/impressions', { requestId, surface, events }, opts)
  },
  /** kind: HIDE | NOT_INTERESTED | SHOW_FEWER | MORE_LIKE_THIS | REPORT · scope: POST | AUTHOR | TOPIC → { feedbackId } */
  /* `contentType` (RESEARCH | QUESTION | POST) — optional: research papers and questions take the same feedback model
     (backend FEED_V2 "Feedback … for research papers and questions"); omitted → detected from the id. */
  feedback({ postId, kind, scope = 'POST', reason, surface = 'FOR_YOU', contentType }) {
    return http.post('/api/v1/feed/feedback', { postId, kind, scope, reason, surface, contentType: contentType || undefined })
  },
  undoFeedback(feedbackId) { return http.del(`/api/v1/feed/feedback/${feedbackId}`) },
  muteFriendActivity(actorId) { return http.post('/api/v1/feed/mute-friend-activity', { actorId }) },
  unmuteFriendActivity(actorId) { return http.del(`/api/v1/feed/mute-friend-activity/${actorId}`) },
  mutedFriendActivity() { return http.get('/api/v1/feed/mute-friend-activity') },

  /* ---- explanations and reactions ---- */

  /** A typed item (research / question) asks the type-neutral alias; a plain post keeps the original route. */
  why(postId, contentType) {
    return contentType && contentType !== 'POST'
      ? http.get(`/api/v1/feed/items/${postId}/why-seeing-this`, { type: contentType })
      : http.get(`/api/v1/posts/${postId}/why-seeing-this`)
  },
  reactors(postId, limit = 30) { return http.get(`/api/v1/posts/${postId}/reactors`, { limit }) },
  /** Idempotent: a duplicated request records one like. → { reacted } */
  like(postId) { return http.post(`/api/v1/posts/${postId}/like`, {}) },
  unlike(postId) { return http.del(`/api/v1/posts/${postId}/like`) },
  /** type: LIKE | LOVE | INSIGHT | SUPPORT */
  react(postId, type) { return http.post(`/api/v1/posts/${postId}/react`, { type }) },
  /** sort: relevant (friends first) | newest | oldest */
  comments(postId, { sort = 'relevant', offset = 0, pageSize = 20 } = {}) {
    return http.get(`/api/v1/posts/${postId}/comments`, { sort, offset, pageSize })
  },

  /* ---- who may see MY activity (spec §3.4) ---- */

  activitySharing() { return http.get('/api/v1/me/privacy/activity-sharing') },
  /** Partial update: { shareActivityWith, shareLikes, shareComments, shareShares } → the merged settings. */
  setActivitySharing(patch) { return http.put('/api/v1/me/privacy/activity-sharing', patch) },

  /** Headline strings: { language, needsNativeReview, strings: { 'social.liked.one': '{name} liked this' } } */
  i18n(lang = 'en') { return http.get('/api/v1/feed/i18n', { lang }) },
}
