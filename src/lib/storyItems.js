/* =========================================================
   storyItems — turn what the backend sends into what the player plays (pure)
   ---------------------------------------------------------
   Two wire shapes feed ONE player shape:

     · the playback contract  GET /stories/users/{authorId}   (docs/stories/STORY_PLAYBACK.md §3)
         items[] with media{url,hlsUrl,posterUrl,variants,width,height,thumbhash,dominantColor}, durationMs, seen,
         canReply, replyPolicy, closeFriendsOnly, viewerReaction, counts … plus firstUnseenIndex / nextAuthorId /
         prevAuthorId / preload;
     · the legacy rows  GET /stories/by-author/{authorId}   (StoryByAuthorEntity: storyId, storyType, mediaUrl,
         textContent, createdAt, variants, thumbhash …) — what every server before the contract answers.

   Browser pieces (asset URLs, image-variant picking, ThumbHash decoding, "3h" labels, the local seen store) are INJECTED
   as `h` so this file stays importable from node --test.
   ========================================================= */

export const REACTIONS = [
  { name: 'HEART', emoji: '❤️', label: 'Love' },
  { name: 'LAUGH', emoji: '😂', label: 'Haha' },
  { name: 'WOW', emoji: '😮', label: 'Wow' },
  { name: 'SAD', emoji: '😢', label: 'Sad' },
  { name: 'CLAP', emoji: '👏', label: 'Applause' },
  { name: 'FIRE', emoji: '🔥', label: 'Fire' },
]
export const reactionEmoji = (name) => REACTIONS.find(r => r.name === String(name || '').toUpperCase())?.emoji || null
export const reactionName = (emoji) => REACTIONS.find(r => r.emoji === emoji)?.name || null

const HEX_COLOR = /^#[0-9a-f]{6}$/i
const GRADIENTS = [
  'linear-gradient(160deg,#00172f,#1f4e7e)', 'linear-gradient(160deg,#3e5570,#1f4e7e)',
  'linear-gradient(160deg,#00305f,#3e5570)', 'linear-gradient(160deg,#163e66,#1f4e7e)',
  'linear-gradient(160deg,#0b1f3a,#2b4d73)',
]

/** A deterministic brand-blue plate for text stories and frames with no picture. */
export function gradientFor(id = '') {
  let h = 0
  const s = String(id)
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return GRADIENTS[h % GRADIENTS.length]
}

/** IMAGE | VIDEO | TEXT — LINKED_* cards are drawn as images when they carry media, otherwise as text cards. */
export function normalizeType(raw, hasMedia) {
  const t = String(raw || '').toUpperCase()
  if (t === 'VIDEO') return hasMedia ? 'VIDEO' : 'TEXT'
  if (t === 'IMAGE' || t === 'PHOTO') return hasMedia ? 'IMAGE' : 'TEXT'
  if (t === 'TEXT') return 'TEXT'
  return hasMedia ? 'IMAGE' : 'TEXT'
}

const ms = (iso) => { const t = iso ? new Date(iso).getTime() : 0; return Number.isFinite(t) ? t : 0 }

/** The background layers painted UNDER a frame: placeholder + dominant colour, then the picture. */
export function frameBackground({ id, url, thumbhash, dominantColor, type }, h) {
  if (!url) return gradientFor(id)
  const color = HEX_COLOR.test(dominantColor || '') ? dominantColor : '#0b131d'
  const ph = type !== 'VIDEO' && thumbhash && h?.thumbHashToDataURL ? h.thumbHashToDataURL(thumbhash) : null
  return ph
    ? `center/contain no-repeat url("${url}"), center/cover no-repeat url("${ph}"), ${color}`
    : `${color} center/contain no-repeat url("${url}")`
}

/** Playback-contract item → player item. */
export function mapContractItem(it, h = {}) {
  const media = it?.media || null
  const rawUrl = media?.url ? h.assetUrl?.(media.url) ?? media.url : null
  const type = normalizeType(it?.type || it?.storyType, !!rawUrl)
  let imageUrl = rawUrl
  if (type !== 'VIDEO' && rawUrl && media?.variants && h.pickImage) {
    const abs = {}
    for (const [k, v] of Object.entries(media.variants)) if (v) abs[k] = h.assetUrl?.(v) ?? v
    imageUrl = h.pickImage(abs, rawUrl) || rawUrl
  }
  const poster = media?.posterUrl ? (h.assetUrl?.(media.posterUrl) ?? media.posterUrl) : null
  const hls = media?.hlsUrl ? (h.assetUrl?.(media.hlsUrl) ?? media.hlsUrl) : null
  const createdAtMs = ms(it?.createdAt)
  return {
    id: it.id,
    authorId: it.authorId,
    type,
    mediaUrl: type === 'VIDEO' ? rawUrl : imageUrl,
    hlsUrl: hls,
    posterUrl: poster,
    bg: frameBackground({ id: it.id, url: type === 'VIDEO' ? poster : imageUrl, thumbhash: media?.thumbhash, dominantColor: media?.dominantColor, type }, h),
    text: it.text || '',
    hasMedia: !!rawUrl,
    width: media?.width || null,
    height: media?.height || null,
    processing: !!media?.processing,
    durationMs: typeof it.durationMs === 'number' ? it.durationMs : null,
    createdAt: it.createdAt || null,
    createdAtMs,
    expiresAt: it.expiresAt || null,
    time: h.timeAgo ? h.timeAgo(it.createdAt) : '',
    visibility: it.visibility || 'PUBLIC',
    closeFriendsOnly: !!it.closeFriendsOnly || it.visibility === 'CLOSE_FRIENDS',
    replyPolicy: it.replyPolicy || 'EVERYONE',
    canReply: it.canReply !== false,
    allowSave: it.allowSave !== false,
    moderationStatus: it.moderation && it.moderation !== 'APPROVED' ? (it.moderation === 'UNDER_REVIEW' ? 'IN_REVIEW' : it.moderation) : null,
    seen: !!it.seen,
    viewerReaction: it.viewerReaction || null,
    counts: it.counts || null,
    altText: it.altText || null,
    fitMode: it.fitMode || null,
    focal: it.focal || null,
  }
}

/** Legacy by-author row → player item (what a server without the playback contract answers). */
export function mapLegacyRow(r, h = {}) {
  const hasMedia = !!r?.mediaUrl
  const type = normalizeType(r?.storyType, hasMedia)
  const raw = hasMedia ? (h.assetUrl?.(r.mediaUrl) ?? r.mediaUrl) : null
  let imageUrl = raw
  if (type !== 'VIDEO' && raw && r.variants && h.pickImage) {
    const abs = {}
    for (const [k, v] of Object.entries(r.variants)) if (v) abs[k] = h.assetUrl?.(v) ?? v
    imageUrl = h.pickImage(abs, raw) || raw
  }
  const poster = r?.thumbnailUrl ? (h.assetUrl?.(r.thumbnailUrl) ?? r.thumbnailUrl) : null
  const createdAtMs = ms(r?.createdAt)
  return {
    id: r.storyId,
    authorId: r.authorId,
    type,
    mediaUrl: type === 'VIDEO' ? raw : imageUrl,
    hlsUrl: null,
    posterUrl: poster,
    bg: frameBackground({ id: r.storyId, url: type === 'VIDEO' ? poster : imageUrl, thumbhash: r.thumbhash, dominantColor: r.dominantColor, type }, h),
    text: r.textContent || '',
    hasMedia,
    width: r.mediaWidth || null,
    height: r.mediaHeight || null,
    processing: false,
    durationMs: typeof r.durationMs === 'number' ? r.durationMs : null,
    createdAt: r.createdAt || null,
    createdAtMs,
    expiresAt: r.expiresAt || null,
    time: h.timeAgo ? h.timeAgo(r.createdAt) : '',
    visibility: r.visibility || 'PUBLIC',
    closeFriendsOnly: r.visibility === 'CLOSE_FRIENDS',
    replyPolicy: 'EVERYONE',
    canReply: true,
    allowSave: true,
    moderationStatus: r.moderationStatus || null,
    seen: typeof h.isSeen === 'function' ? !!h.isSeen(r.storyId) : false,
    viewerReaction: null,
    counts: null,
    altText: null,
    fitMode: null,
    focal: null,
  }
}

/** Playback payload (either wire shape) → `{ items, firstUnseenIndex, nextAuthorId, prevAuthorId, preload, author, self, contract }`. */
export function normalizePlayback(resp, h = {}) {
  if (Array.isArray(resp)) {
    // legacy: a bare array of rows, oldest first is NOT guaranteed — play in time order
    const items = resp.map(r => mapLegacyRow(r, h)).sort((a, b) => a.createdAtMs - b.createdAtMs)
    const first = items.findIndex(i => !i.seen)
    return { items, firstUnseenIndex: first < 0 ? 0 : first, nextAuthorId: null, prevAuthorId: null, preload: null, author: null, self: false, contract: false }
  }
  const items = (resp?.items || []).map(it => mapContractItem(it, h)).sort((a, b) => a.createdAtMs - b.createdAtMs)
  const hint = Number.isInteger(resp?.firstUnseenIndex) ? resp.firstUnseenIndex : items.findIndex(i => !i.seen)
  return {
    items,
    firstUnseenIndex: hint >= 0 && hint < items.length ? hint : 0,
    nextAuthorId: resp?.nextAuthorId ?? null,
    prevAuthorId: resp?.prevAuthorId ?? null,
    preload: resp?.preload || null,
    author: resp?.author || null,
    self: !!resp?.self,
    contract: true,
  }
}

/** The contract's author block → the app's author view shape (what <Avatar>/headers read). */
export function authorView(a, h = {}) {
  if (!a) return null
  const handle = a.handle || ''
  const full = a.displayName || handle || 'Member'
  const initials = full.split(/\s+/).filter(Boolean).slice(0, 2).map(w => Array.from(w)[0]).join('').toUpperCase() || '·'
  return {
    id: a.authorId, handle, full, initials, verified: !!a.verified,
    profileImage: a.avatarUrl ? (h.assetUrl?.(a.avatarUrl) ?? a.avatarUrl) : null,
    avc: gradientFor(a.authorId || handle),
    followState: a.followState || null,
  }
}

/* ---- the tray ------------------------------------------------------------- */
/** Tray contract → rail rows `{ authorId, author, cover, count, at, time, serverUnseen, closeFriends, self, liveProgress }`. */
export function normalizeTray(resp, h = {}) {
  const items = Array.isArray(resp?.items) ? resp.items : null
  if (!items) return null
  const rows = []
  let mine = null
  for (const t of items) {
    const row = {
      authorId: t.authorId,
      author: authorView(t, h),
      cover: null,                                             // the tray carries avatars only; covers are filled in from playback
      count: t.total || 0,
      at: ms(t.latestAt),
      time: t.latestAt && h.timeAgo ? h.timeAgo(t.latestAt) : '',
      serverUnseen: !!t.hasUnseen,
      unseenCount: t.unseenCount || 0,
      firstUnseenStoryId: t.firstUnseenStoryId || null,
      closeFriends: !!t.closeFriends,
      self: !!t.self,
      liveProgress: t.liveProgress || null,
      hasStories: t.hasStories !== false && (t.total || 0) > 0,
    }
    if (t.self) { mine = row; continue }
    if (row.hasStories) rows.push(row)
  }
  return { mine, rows }
}

/** Is this ring lit? The server's word counts when present, the local frame-level record always counts too. */
export const ringUnseen = (row, localUnseen) => (row?.serverUnseen === undefined ? !!localUnseen : !!row.serverUnseen && !!localUnseen)

/* ---- preloading ----------------------------------------------------------- */
/** URLs worth warming for a set of items: images by `mediaUrl`, videos by poster (the clip itself is warmed by a hidden element). */
export function warmTargets(items, limit = 3) {
  const out = []
  for (const it of items || []) {
    if (out.length >= limit) break
    if (it.type === 'IMAGE' && it.mediaUrl) out.push({ kind: 'image', url: it.mediaUrl })
    else if (it.type === 'VIDEO' && it.mediaUrl) out.push({ kind: 'video', url: it.hlsUrl || it.mediaUrl, poster: it.posterUrl })
  }
  return out
}

/* ---- seen payload ---------------------------------------------------------- */
/** Frames to report: ids only, de-duplicated, never my own. */
export const seenIds = (frames, mine) => (mine ? [] : [...new Set((frames || []).map(f => f?.id).filter(Boolean).map(String))])
