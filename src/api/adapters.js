/* =========================================================
   Adapters — map backend DTOs onto the VIEW shapes the design
   components already expect. Each adapter attaches a resolved
   `_author` (and `_user`) object so the components can render
   identically whether the data is mock or live.
   ========================================================= */
import { coverFromDto } from '../lib/qnaView.js'
import { assetUrl } from './config.js'
import { normalizeRole, isVerifiedFlag } from '../lib/roles.js'
import { pickImageUrl } from '../lib/imageVariants.js'
import { imageSupportNow } from '../lib/imageSupport.js'

/* Plain-text projection of a possibly-HTML string — used for card previews so a
   body that arrives as HTML (e.g. an editor dumped tags into `abstractText`)
   never renders as raw `<h1 …>` markup. Dependency-free, no DOM side-effects. */
export function stripHtml(s) {
  if (!s || typeof s !== 'string' || s.indexOf('<') === -1) return s || ''
  return s
    .replace(/<\s*\/?(br|p|h[1-6]|li|div|tr|blockquote)[^>]*>/gi, ' ')   // block boundaries → space
    .replace(/<[^>]+>/g, '')                                              // strip remaining tags
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#3?9;/g, "'")
    .replace(/\s+/g, ' ').trim()
}

export function initialsOf(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '··'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/** A public @handle must never be an email. A username can't legally contain
 *  '@' (USER_API §8.1 charset), so if a stored value is email-like (legacy /
 *  bad-registration data) show only the local part — never leak the private
 *  email address as a handle (USER_API golden rule: email is private). */
export function handleOf(username, fallback = 'member') {
  const u = String(username || '').trim()
  if (!u) return fallback
  const at = u.indexOf('@')
  return at > 0 ? u.slice(0, at) : u
}

const AVATAR_GRADIENTS = [
  '#002147',
  '#4e6580',
  '#4a6b8a',
  '#8a4a5b',
  '#5b7a67',
  '#6b5b8a',
]
function gradientFor(id = '') {
  let h = 0
  for (let i = 0; i < String(id).length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length]
}

/** AuthorSummary → view author object used by Avatar/Verify/etc. */
export function authorFrom(a, fallbackId) {
  const id = a?.id || fallbackId || ''
  const full = a?.fullName || a?.authorFullName || a?.username || a?.authorUsername || 'Member'
  const handle = handleOf(a?.username || a?.authorUsername)
  return {
    id,
    full,
    handle,
    initials: initialsOf(full),
    avc: gradientFor(id || handle),
    profileImage: assetUrl(a?.profileImage || a?.authorProfileImage || null),
    verified: isVerifiedFlag(a),
    role: normalizeRole(a?.role),
  }
}

/** "Jun 2026"-style join label from an ISO instant. */
function monthYear(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
}
/** LinkPlatform/ContactPlatform enum → human label (GOOGLE_SCHOLAR → "Google Scholar"). */
function platformLabel(p) {
  if (!p) return 'Link'
  return String(p).toLowerCase().split('_').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ')
}
/** UserAttachment (profile CV/docs) → view file. Handles both the fileType/fileSize
 *  and the mimeType/sizeBytes field spellings across the two API doc revisions. */
export function userAttachmentFrom(a) {
  return {
    id: a.id,
    url: assetUrl(a.fileUrl),
    name: a.fileName || a.originalFileName || 'file',
    mime: a.fileType || a.mimeType || '',
    size: a.fileSize ?? a.sizeBytes ?? 0,
    description: a.description || '',
    order: a.displayOrder ?? 0,
  }
}

/** UserResponse (per USER_API, with nested `profile`) → view user/author.
 *  There are two roles only (USER | ADMIN — lib/roles.js). `verified` is the server's own flag (or a pre-computed
 *  `badges` array) — NEVER derived from a role, and there is no scholar/researcher account type. */
/* ProfileResponse.avatarMedia / coverMedia (backend docs/media/MEDIA_CAPABILITIES.md): optimized variants + a
   placeholder, present only when the image pipeline is ACTIVE. Values arrive relative → absolutised here. A
   moderation-held avatar comes as `{ variants: {} }` with no placeholder, which falls back to the legacy url. */
function profileMediaOf(m) {
  if (!m || typeof m !== 'object') return null
  const variants = {}
  for (const [k, v] of Object.entries(m.variants || {})) if (v) variants[k] = assetUrl(v)
  return {
    variants,
    placeholder: (m.thumbhash || m.blurhash || m.dominantColor)
      ? { thumbhash: m.thumbhash || null, blurhash: m.blurhash || null, dominantColor: m.dominantColor || null }
      : null,
  }
}
const dprNow = () => (typeof window !== 'undefined' && window.devicePixelRatio) || 1

/* Text moderation v2 (docs/moderation/DESIGN.md §3): the flags a text-bearing item can carry. `limited` — other readers see the text behind a
   warning; `limitedNote` — set for the AUTHOR, who sees the text plus a note; `held` — visible to its author alone, "Under review";
   `decisionId` — the id an appeal needs (author only). Absent flags stay absent, so an older server changes nothing. */
export function modFlags(dto) {
  if (!dto || typeof dto !== 'object') return {}
  const out = {}
  if (dto.limited === true) out.limited = true
  if (dto.limitedNote === true) out.limitedNote = true
  if (dto.held === true) out.held = true
  if (dto.decisionId != null && dto.decisionId !== '') out.decisionId = String(dto.decisionId)
  return out
}

/** Edit / delete own posts (docs/post-actions DESIGN.md), all additive: an older server sends none of these and the post
 *  simply behaves as before. `editedAt` (ISO) drives the "Edited" label, `version` the If-Match header of the next edit,
 *  `canEdit` is the server's word on who may edit (the top level wins over capabilities). */
export function editMeta(dto) {
  if (!dto || typeof dto !== 'object') return {}
  const out = {}
  if (typeof dto.editedAt === 'string' && dto.editedAt) out.editedAt = dto.editedAt
  const v = dto.version
  if (typeof v === 'number' || (typeof v === 'string' && v !== '' && !Number.isNaN(Number(v)))) out.version = Number(v)
  if (typeof dto.canEdit === 'boolean') out.canEdit = dto.canEdit
  else if (typeof dto.capabilities?.canEdit === 'boolean') out.canEdit = dto.capabilities.canEdit
  if (dto.unavailable === true || String(dto.status || '').toUpperCase() === 'DELETED') out.unavailable = true
  return out
}

/** One row of Recently deleted. No text, only a thumbnail, the kind and the dates. */
export function deletedItemFrom(dto) {
  if (!dto || dto.id == null) return null
  return {
    id: dto.id,
    type: String(dto.type || dto.postType || 'OTHER').toUpperCase(),   // the server sends the stored type: TEXT | EMBEDDED | REEL | VOICE_POST | REPOST
    thumbnail: dto.thumbnailUrl ? assetUrl(dto.thumbnailUrl) : null,
    deletedAt: dto.deletedAt || null,
    purgeAfter: dto.purgeAfter || null,
  }
}

export function meFrom(u) {
  if (!u) return null
  const p = u.profile || {}
  const avatarMedia = profileMediaOf(p.avatarMedia || u.avatarMedia)
  const coverMedia = profileMediaOf(p.coverMedia || u.coverMedia)
  const imgEnv = { ...(imageSupportNow() || {}), dpr: dprNow() }
  const fullName = [u.fname, u.lname].filter(Boolean).join(' ').trim()
  const full = p.displayName || fullName || u.fullName || u.username || u.handle || 'Member'
  const handle = handleOf(u.username || u.handle)
  const id = u.id || u.userId || handle
  const role = normalizeRole(u.role)
  const verified = isVerifiedFlag(u)
  return {
    id, full, handle,
    initials: initialsOf(full),
    avc: gradientFor(id),
    profileImage: pickImageUrl(avatarMedia?.variants, 'thumb', assetUrl(p.avatarUrl || u.avatarUrl || u.profileImage || null), imgEnv),
    coverImage: pickImageUrl(coverMedia?.variants, 'large', assetUrl(p.coverImageUrl || null), imgEnv),
    avatarPlaceholder: avatarMedia?.placeholder || null,
    coverPlaceholder: coverMedia?.placeholder || null,
    role,
    verified,
    badges: Array.isArray(u.badges) ? u.badges : [],   // §6.2 pre-computed, priority-sorted (render via <Badges>)
    emailVerified: !!u.isEmailVerified,
    onboardingStep: u.onboardingStep || '',                // phone sign-up: the next personalise step, or '' / 'done' (docs/signup/API.md)
    /* Own record only in practice (public cards don't carry it) — the Settings
       verify-email card shows which inbox the code went to. */
    email: u.email || '',
    bio: p.profileBio || u.bio || '',
    ...(p.bioLimited === true || u.bioLimited === true ? { bioLimited: true } : null),      // the bio is collapsed behind a warning for other readers
    ...(p.bioLimitedNote === true || u.bioLimitedNote === true || u.limitedNote === true ? { bioLimitedNote: true } : null),   // …and its owner sees a note
    ...(u.held === true || p.held === true ? { held: true } : null),                           // a write that was HELD (answers 2xx): the saving site must not say "saved" 
    // — rich profile detail (USER_MODEL_API ProfileResponse) — kept as DISTINCT
    //   fields (the old single `field` collapsed academic/institution/tagline). —
    field: p.academicTitle || p.institutionName || p.selfDescriber || '',   // back-compat
    displayName: p.displayName || '',
    selfDescriber: p.selfDescriber || '',
    academicTitle: p.academicTitle || '',
    institution: p.institutionName || '',
    location: p.location || '',
    website: p.websiteUrl || u.websiteUrl || '',
    orcid: u.orcidId || u.orcid || '',
    isForHire: !!p.isForHire,
    profileLocked: !!p.isProfileLocked,
    accountPrivate: !!p.accountPrivate,                     // docs/privacy/PRIVATE_ACCOUNTS.md §4.3 (additive)
    contentLanguage: p.contentLanguage || u.preferredLanguage || '',
    profileViews: p.profileViews ?? 0,
    joinedAt: monthYear(u.createdAt),
    links: (p.links || [])
      .map(l => ({ id: l.id, platform: l.platform || 'OTHER', url: l.url || '', label: l.description || platformLabel(l.platform), order: l.displayOrder ?? 0 }))
      .filter(l => l.url).sort((a, b) => a.order - b.order),
    contacts: (p.contacts || [])
      .map(c => ({ id: c.id, platform: c.platform || 'OTHER', label: platformLabel(c.platform), value: c.value || '', order: c.displayOrder ?? 0 }))
      .filter(c => c.value).sort((a, b) => a.order - b.order),
    attachments: (p.attachments || []).map(userAttachmentFrom).filter(a => a.url).sort((a, b) => a.order - b.order),
    followers: p.followerCount ?? 0,
    following: p.followingCount ?? 0,
    /* NOT on the followers/following wire — UserResponse list rows carry no
       relationship flag, so this is false there and must never drive a Follow
       button. Read GET /users/{id}/social-status (useFollowState) instead;
       kept only so a future wire that does send it flows through. */
    isFollowing: !!(u.isFollowing ?? p.isFollowing),
    posts: p.postCount ?? 0,
    contributions: p.researchCount ?? 0,
    raw: u,
  }
}

/** Alias — UserResponse rows in lists (followers, search, close friends, blocked). */
export const userFrom = meFrom

/** UserStatsResponse (USER_API §6.9) → profile stat-row counts (live, cross-store). */
export function userStatsFrom(s) {
  return {
    posts:     s?.postCount ?? 0,        // non-reel posts only (backend splits them)
    reels:     s?.reelCount ?? 0,
    research:  s?.researchCount ?? 0,
    questions: s?.questionCount ?? 0,
    followers: s?.followerCount ?? 0,
    following: s?.followingCount ?? 0,
  }
}

/** FollowSuggestionResponse → view person row (Who to follow / suggestions).
 *  Two roles only (USER | ADMIN); the Verified pill follows the server's verified flag, never a role. */
export function followSuggestionFrom(dto) {
  const full = dto.displayName || dto.username || 'Member'
  const handle = handleOf(dto.username)
  const id = dto.id || dto.candidateId || ''
  const role = normalizeRole(dto.role)
  return {
    id, full, handle,
    initials: initialsOf(full),
    avc: gradientFor(id || handle),
    profileImage: assetUrl(dto.avatarUrl || null),
    verified: isVerifiedFlag(dto),
    role,
    followers: dto.followerCount ?? 0,
    mutual: dto.mutualCount ?? 0,
    reason: dto.reason || '',
    isFollowing: !!dto.isFollowing,
  }
}

/** SuggestionResponse (`/posts/suggestions/detailed`) → view row for
 *  "People you may know".
 *
 *  Two things the raw `/suggestions` rows can't give a card, and the reason
 *  this endpoint is the canonical one:
 *
 *  · `candidate` is join-fetched, so the avatar is real rather than a
 *    placeholder waiting on a second request per row;
 *  · `score` is the true double here. The legacy rows carry the STORED value,
 *    which is `round(score × 10)` fixed-point because the Cassandra clustering
 *    column is an int — 287 means 28.7. Nothing but a debug readout should
 *    care, but a card that printed the raw int would be off by 10×.
 *
 *  `reason` arrives pre-joined with " · " ("4 mutual follows · in your
 *  contacts"); it is also split into `reasons[]` so a card can render the
 *  signals as separate chips without re-deriving the label. */
export function suggestionFrom(dto) {
  if (!dto) return null
  const a = authorFrom(dto.candidate, dto.candidateId)
  const reason = dto.reason || ''
  return {
    id: dto.candidateId || a.id,
    candidateId: dto.candidateId || a.id,
    _author: a,
    full: a.full, handle: a.handle, initials: a.initials, avc: a.avc,
    profileImage: a.profileImage, verified: a.verified, role: a.role,
    score: typeof dto.score === 'number' ? dto.score : 0,
    reason,
    reasons: reason.split('·').map(s => s.trim()).filter(Boolean),
    computedAt: dto.computedAt || null,
    time: timeAgo(dto.computedAt),
    isFollowing: false,   // a suggestion is by construction someone you don't follow
  }
}

/** Raw `friend_suggestions_by_user` row (legacy `/posts/suggestions`) → view
 *  row. Identity is NOT hydrated here — only `candidateId` — so this shape is
 *  for debugging and back-compat; render from `suggestionFrom`. The ×10
 *  fixed-point store is undone so both shapes report the same number. */
export function rawSuggestionFrom(dto) {
  if (!dto) return null
  return {
    id: dto.candidateId,
    candidateId: dto.candidateId,
    userId: dto.userId || null,
    score: (dto.score ?? 0) / 10,
    storedScore: dto.score ?? 0,
    reason: dto.reason || '',
    computedAt: dto.computedAt || null,
  }
}

export function timeAgo(iso) {
  if (!iso) return ''
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const s = Math.max(0, Math.floor((Date.now() - then) / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60); if (m < 60) return `${m}m`
  const h = Math.floor(m / 60); if (h < 24) return `${h}h`
  const d = Math.floor(h / 24); if (d < 7) return `${d}d`
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** Media keys keep the uploaded file's extension (`posts/media/{uuid}.jpg`),
 *  which is the only signal a feed row carries about what its media IS. */
const isImageUrl = (u) => {
  const s = String(u || '')
  return /^data:image\//i.test(s) || /\.(jpe?g|png|webp|gif|avif|heic|heif|bmp)([?#]|$)/i.test(s)
}

/** PostMediaDto.variants → absolutised map (urls arrive relative like every other media url); empty/legacy → null. */
function variantsFrom(m) {
  const raw = m?.variants
  if (!raw || typeof raw !== 'object') return null
  const out = {}
  for (const k of Object.keys(raw)) { if (raw[k]) out[k] = assetUrl(raw[k]) }
  return Object.keys(out).length ? out : null
}

/** Post-level layout from the create-flow API (additive; absent on legacy posts → null → the old rendering). */
export function layoutFrom(raw) {
  if (!raw || typeof raw !== 'object') return null
  const mode = String(raw.mode || raw.layoutMode || '').toUpperCase()
  if (!mode) return null
  return {
    mode,
    frameMode: String(raw.frameMode || 'FIRST').toUpperCase(),
    frameRatio: Number(raw.frameRatio) > 0 ? Number(raw.frameRatio) : null,
    version: Number(raw.version) || 1,
    /* GRID / MOSAIC tiles: COLUMNS | ROWS (additive 2026-12-25); null = the automatic arrangement. */
    arrangement: raw.arrangement === 'COLUMNS' || raw.arrangement === 'ROWS' ? raw.arrangement : null,
  }
}

/** Per-media create-flow fields (additive): the true shape, how to fit it, the focal point, alt text, video length. */
function layoutMediaFields(r) {
  if (!r) return {}
  const ar = Number(r.aspectRatio)
  const fx = Number(r.focal?.x ?? r.focalX), fy = Number(r.focal?.y ?? r.focalY)
  return {
    aspectRatio: ar > 0 ? ar : null,
    fitMode: r.fitMode ? String(r.fitMode).toUpperCase() : null,
    focal: Number.isFinite(fx) && Number.isFinite(fy) ? { x: fx, y: fy } : null,
    altText: r.altText || null,
    durationMs: Number(r.durationMs) > 0 ? Number(r.durationMs) : null,
  }
}

function mediaFromUrls(urls = [], types = [], rich = []) {
  const tarr = types || []   // default param only catches `undefined`; the backend can send `mediaTypes: null`
  const rarr = rich || []    // PostResponse.media[] descriptors, index-aligned with mediaUrls; absent on legacy rows
  return (urls || []).map((url, i) => {
    const t = tarr[i] || 'IMAGE'
    const src = assetUrl(url)   // backend media URLs are relative → make absolute
    const r = rarr[i]
    /* Quarantine: the rich descriptor of an asset the server has not approved carries url:null (the flat mediaUrls
       list still holds the persisted string). Such media is WITHHELD — never rendered, never fetched, and the
       placeholder tile never tries to build a URL for it. Legacy rows have no descriptor, or a url, and are untouched. */
    const withheld = !!(r && r.assetId && !r.url)
    const variants = variantsFrom(r)
    /* Additive pipeline fields (optimized images / quality-first video): `thumbhash` + `dominantColor` paint before
       the bytes land (ACTIVE mode only; legacy rows carry `blurhash`), width/height reserve the frame so the layout
       never jumps, `processing` marks a video whose rendition ladder is still being made. */
    const extra = {
      variants,
      blurhash: r?.blurhash || null,
      thumbhash: r?.thumbhash || null,
      dominantColor: r?.dominantColor || null,
      width: r?.width || null,
      height: r?.height || null,
      assetId: r?.assetId || null,
      processing: r?.processing === true,
      ...layoutMediaFields(r),
    }
    const ratio = extra.width && extra.height ? `${extra.width}/${extra.height}` : '16/10'
    if (withheld) return { type: t === 'VIDEO' ? 'VIDEO' : t === 'IMAGE' ? 'IMAGE' : t, label: 'withheld', withheld: true, ratio, ...extra }
    if (t === 'IMAGE') {
      /* `url` = the best single URL THIS browser decodes (lightbox, background, downloads); the <picture> in
         OptimizedImage chooses by itself from `variants`. Legacy media: the stored url, exactly as before. */
      const best = pickImageUrl(variants, 'feed', src, { ...imageSupportNow(), dpr: typeof window !== 'undefined' ? window.devicePixelRatio : 1 })
      const full = pickImageUrl(variants, 'full', src, { ...imageSupportNow() })
      return { type: 'IMAGE', url: best, fullUrl: full, label: 'image', bg: `center/cover no-repeat url("${best}")`, ratio, ...extra }
    }
    if (t === 'VIDEO') {
      /* Adaptive HLS (additive): once the pipeline has packaged this video, `variants.hls` carries the master
         playlist — preferred for playback (native on Safari, hls.js elsewhere), with the progressive MP4 in `url`
         as the fallback. Legacy rows carry no variants map and keep the extension-sniffed MP4 exactly as before. */
      const hls = variants?.hls || null
      const poster = r?.thumbnailUrl ? assetUrl(r.thumbnailUrl) : undefined
      return { type: 'VIDEO', url: hls || src, mp4Url: src, poster, label: 'video', bg: 'linear-gradient(160deg,#1a2836,#0b131d)', ratio, ...extra }
    }
    return { type: t, url: src, label: t.toLowerCase(), ...extra }
  })
}

const VIS_MAP = { FOLLOWERS_ONLY: 'FOLLOWERS', PUBLIC: 'PUBLIC', ONLY_ME: 'ONLY_ME' }

/* ---- Ranking provenance (FEED_API §2) --------------------------------------
   The ranked home feed adds four nullable fields to every FeedItemResponse.
   Two of them are per-row metadata that EVERY entity type carries, so they are
   mixed in from one place rather than copy-pasted into four adapters:

     source     FOLLOWING | SELF | EXPLORE | null
                — drives UI chrome ("Suggested for you").
     rankScore  the server's score. DEBUG/TELEMETRY ONLY: ordering is already
                applied server-side, so nothing may ever re-sort on it (that
                would fight the diversity re-ranker and break pagination).

   A pre-ranking backend, or `?ranked=false`, sends neither → both are null and
   every card falls back to its ordinary chrome. */
function rankMeta(dto) {
  return {
    source: dto?.source || null,
    rankScore: typeof dto?.rankScore === 'number' ? dto.rankScore : null,
  }
}

/** FeedItemResponse → view post (light list shape). */
export function postFromFeedItem(dto) {
  const a = authorFrom(dto.author, dto.authorId)
  // REEL: `videoUrl` is the playable VIDEO; `mediaUrl` is the cover/poster
  // (FeedItemResponse §3). For old rows videoUrl is null → fall back to the
  // cover (the viewer then re-hydrates via GET /posts/{id}). Non-reels keep
  // mediaUrl as an image thumbnail.
  const isReel = (dto.postType === 'REEL')
  const isVoice = (dto.postType === 'VOICE_POST')
  const video = dto.videoUrl ? assetUrl(dto.videoUrl) : null
  /* Adaptive HLS master (REEL-only, additive): preferred for playback when the
     pipeline has packaged the clip; `videoUrl` stays the progressive MP4 and
     remains the fallback for rows the packager hasn't reached. */
  const hls = isReel && dto.videoHlsUrl ? assetUrl(dto.videoHlsUrl) : null
  const cover = dto.mediaUrl ? assetUrl(dto.mediaUrl) : null   // VOICE_POST: this is the audio URL
  let media = []
  if (isReel && (video || hls || cover)) {
    /* A STILL reel — a photo posted as a reel — is exactly a reel row with no
       `videoUrl`: the server's own `firstVideoUrl` returns null when nothing in
       mediaTypes is VIDEO, while the cover falls back to the first URL. That is
       ALSO the shape of an old row whose video predates the videoUrl field, so
       the two are told apart by the file extension the storage layer keeps on
       every key (`posts/media/{uuid}.jpg`). Extension-less / unknown → assume
       video, which keeps the legacy hydrate-on-error path intact. */
    media = video || hls || !isImageUrl(cover)
      ? [{ type: 'VIDEO', url: hls || video || cover, poster: cover, label: 'video', bg: 'linear-gradient(160deg,#1a2836,#0b131d)', ratio: '9/16' }]
      : [{ type: 'IMAGE', url: cover, poster: cover, label: 'photo', bg: `center/cover no-repeat url("${cover}")`, ratio: '9/16' }]
  } else if (!isVoice && dto.mediaUrl) {
    media = mediaFromUrls([dto.mediaUrl], ['IMAGE'])
  }
  return {
    ...rankMeta(dto),
    id: dto.id,
    author: a.id,
    _author: a,
    type: dto.postType || 'TEXT',
    visibility: 'PUBLIC',
    /* Carry the wire status through instead of asserting PUBLISHED. A feed row
       is normally published — held posts are dropped by the server's own
       hydrator — but the composer inserts its freshly created post into this
       same shape, and that one CAN be "PENDING_REVIEW". Hard-coding here is
       what would silently strip the badge off it. */
    status: dto.status || 'PUBLISHED',
    time: timeAgo(dto.createdAt),
    body: dto.textPreview || '',
    location: null,
    media,
    layout: layoutFrom(dto.layout),
    videoUrl: video,        // progressive MP4 — kept as-is so fallbacks stay HLS-free
    videoHlsUrl: hls,
    audioUrl: isVoice ? cover : null,   // VOICE_POST playable audio (feed puts it in mediaUrl)
    /* Attached Sound — FeedItemResponse does NOT carry it today (the reels
       viewer re-reads GET /posts/{id} for the active clip). Carried here
       anyway so the day the feed row does include it, the extra read simply
       stops happening. */
    soundUrl: !isVoice && dto.audioTrackUrl ? assetUrl(dto.audioTrackUrl) : null,
    soundName: !isVoice && dto.audioTrackName ? dto.audioTrackName : '',
    // feed rows carry one media slot, so an overlay only appears on the full read
    overlayUrl: null,
    sharedPostId: dto.sharedPostId || null,   // feed items omit it → RepostEmbed fetches the full post
    likes: dto.reactionCount || 0,
    comments: dto.commentCount || 0,
    shares: dto.shareCount || 0,
    views: dto.viewCount || 0,
    saves: dto.saveCount || 0,
    liked: !!dto.likedByMe,
    saved: !!dto.savedByMe,
    createdAt: dto.createdAt || null,   // raw ISO Instant — drives cursor pagination (FEED_API §8)
    commentPreview: [],
    ...modFlags(dto),
    ...editMeta(dto),
  }
}

/* ---- Mixed home feed (HOME_FEED_FRONTEND_GUIDE) ----------------------------
   The home feed returns POST, RESEARCH and QUESTION rows in one
   RANKED stream, each carrying an `entityType` discriminator. Counters are
   POST-only (zeroed on research/Q&A at feed-read time — the
   detail page is the truth, and FeedCards hydrates them lazily on screen); the
   light cards carry just title (textPreview), cover (mediaUrl), author + time,
   and the raw createdAt.

   createdAt no longer drives pagination on the composite endpoint: a ranked
   page is NOT in chronological order, so `/feed/home` returns an explicit
   `nextCursor` computed from the raw timeline window. Only the legacy bare
   array at `/feed` is still cursor-derivable from the last element — which is
   exactly why the server tail-pins its oldest timeline row. */

/** FeedItemResponse (RESEARCH) → light research feed-card object. */
export function researchFromFeedItem(dto) {
  const a = authorFrom(dto.author, dto.authorId)
  return {
    ...rankMeta(dto),
    kind: 'RESEARCH',
    id: dto.id,
    author: a.id,
    _author: a,
    title: dto.textPreview || 'Untitled research',
    cover: dto.mediaUrl
      ? `center/cover no-repeat url("${assetUrl(dto.mediaUrl)}")`
      : 'radial-gradient(120% 100% at 30% 10%,#1f4e7e,#00172f)',
    hasCover: !!dto.mediaUrl,
    time: timeAgo(dto.createdAt),
    createdAt: dto.createdAt || null,
  }
}

/** A question's cover with every URL made absolute (relative paths arrive from the API like every other media url). */
function coverOf(dto) {
  const c = coverFromDto(dto)
  if (!c) return null
  let variants = null
  if (c.variants && typeof c.variants === 'object') {
    variants = {}
    for (const k of Object.keys(c.variants)) if (c.variants[k]) variants[k] = assetUrl(c.variants[k])
  }
  return { ...c, url: c.url ? assetUrl(c.url) : null, variants }
}

/** FeedItemResponse (QUESTION) → light Q&A feed-card object. */
export function questionFromFeedItem(dto) {
  const a = authorFrom(dto.author, dto.authorId)
  return {
    ...rankMeta(dto),
    kind: 'QUESTION',
    id: dto.id,
    author: a.id,
    _author: a,
    title: dto.textPreview || 'Untitled question',
    time: timeAgo(dto.createdAt),
    createdAt: dto.createdAt || null,
    cover: coverOf(dto),                             // optional cover (QNA v2); null when the question has none
    ...(typeof dto.canEdit === 'boolean' ? { canEdit: dto.canEdit } : {}),
  }
}

/** Mixed home-feed dispatcher — branch on `entityType` FIRST (guide §2). A null/
 *  unknown type is treated as POST (pre-migration rows read entity_type=null). */
export function feedItemFrom(dto) {
  switch (dto?.entityType) {
    case 'RESEARCH':     return researchFromFeedItem(dto)
    case 'QUESTION':     return questionFromFeedItem(dto)
    case 'POST':
    default:             return { ...postFromFeedItem(dto), kind: 'POST' }
  }
}

/** PostResponse (full) → view post. */
export function postFromResponse(dto) {
  const a = authorFrom(dto.author, dto.authorId)
  const all = dto.postType === 'VOICE_POST'
    ? [{ type: 'AUDIO', label: dto.audioTrackName || 'voice note', duration: '0:00' }]
    : mediaFromUrls(dto.mediaUrls, dto.mediaTypes, dto.media)   // dto.media: rich descriptors (variants.hls) — additive, null on legacy reads
  /* A REEL can carry an overlay document (text / emoji / moving stickers) as a
     second part. The backend types any non image/video/audio upload as OTHER,
     so that is the slot it comes back in — lifted out here so it can never
     reach a media renderer as a stray empty tile, and so the hydrate paths
     that replace `media` wholesale cannot lose it. */
  /* Typed OTHER is the whole signal: nothing else on this platform uploads a
     non image/video/audio part, and a blob: url (the mock, and any client that
     previews locally) has no extension to check. Whatever it is, it is fetched
     and validated before a single item is drawn, and anything unparseable is
     dropped silently — so a wrong guess costs one failed request, never a
     broken frame. */
  /* REEL-scoped now: regular posts can carry real generic-file attachments
     (typed OTHER by the backend) since POST_MEDIA accepts FILE — only a reel
     treats an OTHER part as its overlay document. */
  const overlay = dto.postType === 'REEL' ? all.find(m => m.type === 'OTHER' && m.url) : null
  /* A REEL's VOICEOVER travels the same way: recorded in the composer,
     uploaded as an audio part, typed AUDIO by classifyMedia. Lifted out for
     the same reasons as the overlay — an AUDIO entry inside a reel's `media`
     would render as a stray tile, and the hydrate paths would lose it.
     VOICE_POST is untouched: there the audio IS the post. */
  const voice = dto.postType === 'REEL' ? all.find(m => m.type === 'AUDIO' && m.url) : null
  const media = all.filter(m => m !== overlay && m !== voice)
  return {
    overlayUrl: overlay?.url || null,
    voiceoverUrl: voice?.url || null,
    id: dto.id,
    author: a.id,
    _author: a,
    type: dto.postType || 'TEXT',
    visibility: VIS_MAP[dto.visibility] || 'PUBLIC',
    status: dto.status || 'PUBLISHED',
    time: timeAgo(dto.createdAt),
    body: dto.textContent || '',
    location: dto.locationName || null,
    media,
    layout: layoutFrom(dto.layout),
    audioUrl: assetUrl(dto.audioTrackUrl || null),   // VOICE_POST playable audio
    /* The ATTACHED Sound (§19) — a picked track, not the media itself. A reel
       keeps its own recorded audio inside the video file, so these two are
       separate tracks the viewer plays together (and balances). VOICE_POST is
       the single type where `audioTrackUrl` IS the media (`audioUrl` above),
       so it deliberately exposes no added sound. */
    soundUrl: dto.postType === 'VOICE_POST' ? null : assetUrl(dto.audioTrackUrl || null),
    soundName: dto.postType === 'VOICE_POST' ? '' : (dto.audioTrackName || ''),
    sharedPostId: dto.sharedPostId || null,           // REPOST → original post id (embed it)
    likes: dto.reactionCount || 0,
    comments: dto.commentCount || 0,
    shares: dto.shareCount || 0,
    views: dto.viewCount || 0,
    saves: dto.saveCount || 0,
    liked: !!dto.likedByMe,
    saved: !!dto.savedByMe,
    createdAt: dto.createdAt || null,   // raw ISO Instant — for cursor pagination / sorting
    savedAt: dto.savedAt || null,                 // saved-list only → cursor for the Saved screen
    savedCollectionName: dto.savedCollectionName || null,
    commentPreview: [],
    commentsOff: dto.commentsOff === true,
    ...(Array.isArray(dto.tags) ? { tags: dto.tags.map(String) } : {}),
    ...(Array.isArray(dto.mentions) ? { mentions: dto.mentions.map(m => (typeof m === 'string' ? m : (m?.username || m?.handle || ''))).filter(Boolean) } : {}),
    ...modFlags(dto),
    ...editMeta(dto),
  }
}

/** CommentResponse → view comment-preview row. */
export function commentFrom(dto) {
  const a = authorFrom(dto.author, dto.authorId)
  return {
    id: dto.id,
    author: a.id,
    _author: a,
    body: dto.textContent || '',
    time: timeAgo(dto.createdAt),
    createdAt: dto.createdAt || null,   // raw ISO Instant — the comment order (lib/commentSort.js) and the reel panel's date read it
    likes: dto.reactionCount || 0,
    liked: !!dto.likedByMe,
    replyCount: dto.replyCount || 0,
    parentCommentId: dto.parentCommentId || dto.parentId || null,
    replyToCommentId: dto.replyToCommentId || null,
    replyToUserId: dto.replyToUserId || null,
    _replyToHandle: dto.replyToUsername || dto.replyToUserUsername || null,
    ...modFlags(dto),
    ...(typeof dto.editedAt === 'string' && dto.editedAt ? { editedAt: dto.editedAt, edited: true } : {}),
    ...(typeof dto.canEdit === 'boolean' ? { canEdit: dto.canEdit } : {}),
  }
}

/** QuestionResponse (§5) → view question. Every documented field is carried. */
export function questionFrom(dto) {
  const a = authorFrom({
    username: dto.authorUsername, fullName: dto.authorFullName, profileImage: dto.authorProfileImage, id: dto.authorId,
    // author verification carried when the backend provides it (field spelling varies across DTO revisions).
    // The role is never an account type any more — it is normalized to USER | ADMIN downstream.
    role: dto.authorRole || undefined,
    verified: dto.authorVerified ?? dto.isAuthorVerified ?? undefined,
  })
  return {
    kind: 'QUESTION',
    id: dto.id,
    author: a.id,
    _author: a,
    time: dto.timeAgo || timeAgo(dto.createdAt),     // prefer the server's "2 hours ago" string
    formattedDate: dto.formattedDate || '',          // "21 May 2026"
    createdAt: dto.createdAt || null,
    updatedAt: dto.updatedAt || null,
    status: dto.status || 'OPEN',
    title: dto.title || '',
    body: dto.body || '',
    answers: dto.answerCount || 0,
    views: dto.viewCount || 0,
    saves: dto.saveCount || 0,
    saved: !!dto.isSaved,
    answersLocked: !!dto.answersLocked,
    maxAnswers: dto.maxAnswers ?? null,
    acceptsNewAnswers: dto.acceptsNewAnswers ?? null,   // §5 — use this to gate the composer, not status
    /* No accepted answers (removed 2026-12-21): a question is Open / Answered / Closed by its answer count (src/lib/qnaView.js). */
    cover: coverOf(dto),                                // optional cover image (QNA v2)
    ...(typeof dto.canEdit === 'boolean' ? { canEdit: dto.canEdit } : (dto.capabilities && typeof dto.capabilities.canEdit === 'boolean' ? { canEdit: dto.capabilities.canEdit } : {})),
    savedAt: dto.savedAt || null,                    // saved-list endpoints only (§17)
    tags: dto.tags || [],
    keywords: dto.keywords || '',
    answerList: [],
    ...modFlags(dto),
  }
}

/** AnswerAttachmentResponse (§5/§16) → view attachment row. */
export function attachmentFrom(at) {
  return {
    id: at.id,
    answerId: at.answerId || null,
    url: assetUrl(at.fileUrl),
    name: at.originalFileName || 'file',
    mime: at.mimeType || '',
    mediaType: at.mediaType || 'OTHER',
    size: at.fileSize || 0,
    caption: at.caption || '',
    order: at.displayOrder ?? 0,
    duration: at.durationSeconds ?? null,
    thumbnailUrl: assetUrl(at.thumbnailUrl || null),
    createdAt: at.createdAt || null,
  }
}

/** AnswerSourceResponse (§5/§17) → view source row. Keeps every field +
    derives a clickable `href` (url → fileUrl) and a `sub` line. */
export function sourceFrom(s) {
  const sub = s.citationText || s.url || (s.isbn ? `ISBN ${s.isbn}` : '') || s.originalFileName || ''
  const href = s.url || s.fileUrl || null
  return {
    id: s.id,
    answerId: s.answerId || null,
    type: s.sourceType,
    title: s.title,
    citationText: s.citationText || '',
    sub,
    url: s.url || null,
    isbn: s.isbn || null,
    fileUrl: assetUrl(s.fileUrl || null),
    fileName: s.originalFileName || null,
    fileSize: s.fileSize ?? null,
    mimeType: s.mimeType || null,
    href: href ? assetUrl(href) : null,
    order: s.displayOrder ?? 0,
    createdAt: s.createdAt || null,
  }
}


/** ResearchSummaryResponse → view research card. */
export function researchFrom(dto) {
  const a = authorFrom({
    username: dto.researcherUsername, fullName: dto.researcherFullName, profileImage: dto.researcherProfileImage, id: dto.researcherId,
    // Anyone can publish research now: no role is implied, and "verified" is only what the server says.
    role: dto.researcherRole || undefined,
    verified: dto.researcherVerified ?? dto.verified ?? false,
  })
  return {
    kind: 'RESEARCH',
    id: dto.id,
    author: a.id,
    _author: a,
    time: timeAgo(dto.publishedAt || dto.createdAt),
    createdAt: dto.publishedAt || dto.createdAt || null,   // sortable timestamp for merged feeds
    status: dto.status || 'PUBLISHED',
    irc: dto.ircId || '',
    title: dto.title || '',
    abstract: stripHtml(dto.abstractText || ''),         // card preview = plain text (some rows store HTML here)
    abstractHtml: dto.abstractHtml || '',                // server-rendered preview HTML for feed cards
    bodyFormat: dto.bodyFormat || 'PLAIN',
    overview: dto.description || dto.abstractText || '',
    keywords: dto.keywords || '',
    visibility: dto.visibility || 'PUBLIC',
    tags: dto.tags || [],
    cover: dto.coverImageUrl ? `center/cover no-repeat url("${assetUrl(dto.coverImageUrl)}")` : 'radial-gradient(120% 100% at 30% 10%,#1f4e7e,#00172f)',
    hasVideo: !!dto.videoPromoThumbnailUrl,
    metrics: {
      views: dto.viewCount || 0, downloads: dto.downloadCount || 0, reactions: dto.reactionCount || 0,
      comments: dto.commentCount || 0, saves: dto.saveCount || 0, citations: dto.citationCount || 0,
    },
    liked: !!dto.currentUserReacted,
    saved: !!dto.currentUserSaved,
    contributors: [],
    sources: [],
    figures: [],
    citation: dto.citation || '',
  }
}

/** QuestionAnswerResponse (§5) → view answer row. Every documented field carried. */
export function answerFrom(dto) {
  const a = authorFrom({ username: dto.authorUsername, fullName: dto.authorFullName, profileImage: dto.authorProfileImage, id: dto.authorId })
  return {
    id: dto.id,
    questionId: dto.questionId || null,
    author: a.id,
    _author: a,
    time: dto.timeAgo || timeAgo(dto.createdAt),
    formattedDate: dto.formattedDate || '',
    createdAt: dto.createdAt || null,
    updatedAt: dto.updatedAt || null,
    ...(typeof dto.canEdit === 'boolean' ? { canEdit: dto.canEdit } : (dto.capabilities && typeof dto.capabilities.canEdit === 'boolean' ? { canEdit: dto.capabilities.canEdit } : {})),
    likes: dto.reactionCount || 0,
    myReaction: dto.myReaction || null,
    _liked: dto.myReaction === 'LIKE',
    body: dto.body || '',
    parentAnswerId: dto.parentAnswerId || null,
    replyToAnswerId: dto.replyToAnswerId || null,    // E2 — actual target before depth-1 hoisting
    replyToUserId: dto.replyToUserId || null,
    replyCount: dto.replyCount || 0,
    edited: !!dto.edited,
    editedAt: dto.editedAt || null,
    deleted: !!dto.deleted,
    deletedAt: dto.deletedAt || null,
    mediaUrl: assetUrl(dto.mediaUrl || null),
    mediaType: dto.mediaType || null,
    mediaThumbnailUrl: assetUrl(dto.mediaThumbnailUrl || null),
    voiceUrl: assetUrl(dto.voiceUrl || null),
    voiceDurationSeconds: dto.voiceDurationSeconds ?? null,
    links: dto.links || null,
    attachments: (dto.attachments || []).map(attachmentFrom),   // §16
    sources: (dto.sources || []).map(sourceFrom),               // §17
    ...modFlags(dto),
  }
}

/** Research CommentResponse → view comment (depth-1, replies inline). */
export function researchCommentFrom(dto) {
  const a = authorFrom({ id: dto.userId, username: dto.userUsername, fullName: dto.userFullName, profileImage: dto.userProfileImage })
  return {
    id: dto.id,
    author: a.id,
    _author: a,
    body: dto.content || '',
    time: dto.timeAgo || timeAgo(dto.createdAt),
    createdAt: dto.createdAt || null,   // raw ISO Instant — Most relevant / Oldest are sorted in the browser (lib/commentSort.js)
    likes: dto.likeCount || 0,
    liked: dto.myReaction === 'LIKE',
    replyCount: dto.replyCount || 0,
    edited: !!dto.isEdited,
    hidden: !!dto.isHidden,
    parentId: dto.parentId || null,
    mediaUrl: assetUrl(dto.mediaUrl || null),
    mediaType: dto.mediaType || null,
    mediaThumbnailUrl: assetUrl(dto.mediaThumbnailUrl || null),
    voiceUrl: assetUrl(dto.voiceUrl || null),
    voiceDurationSeconds: dto.voiceDurationSeconds ?? null,
    replies: (dto.replies || []).map(researchCommentFrom),
    ...modFlags(dto),
  }
}

/** ResearchResponse (full) → view research detail object. */
export function researchDetailFrom(dto) {
  const summary = researchFrom({
    ...dto,
    abstractText: dto.abstractText, viewCount: dto.viewCount, downloadCount: dto.downloadCount,
    reactionCount: dto.reactionCount, commentCount: dto.commentCount, saveCount: dto.saveCount,
    citationCount: dto.citationCount, publishedAt: dto.publishedAt, createdAt: dto.createdAt,
  })
  return {
    ...summary,
    overview: dto.description || dto.abstractText || '',
    description: dto.description || '',
    descriptionHtml: dto.descriptionHtml || '',          // server-rendered, sanitised HTML for direct render
    abstractHtml: dto.abstractHtml || '',
    abstractSource: dto.abstractText || '',              // RAW abstract (HTML/MD) — lossless fallback + edit prefill
                                                         // (summary.abstract is stripHtml'd to plain for card previews)
    bodyFormat: dto.bodyFormat || 'PLAIN',               // PLAIN | MARKDOWN | HTML (BodyFormat enum)
    keywords: dto.keywords || '',
    visibility: dto.visibility || 'PUBLIC',
    hasVideo: !!dto.videoPromoUrl,
    videoPromoUrl: assetUrl(dto.videoPromoUrl || null),
    videoPromoThumb: assetUrl(dto.videoPromoThumbnailUrl || null),
    videoPromoDuration: dto.videoPromoDurationSeconds ?? null,
    coverImageUrl: assetUrl(dto.coverImageUrl || null),         // raw URL for the editor (cover prefill / remove)
    scheduledPublishAt: dto.scheduledPublishAt || null,         // prefill the scheduler on drafts
    commentsEnabled: dto.commentsEnabled !== false,
    downloadsEnabled: true,   // no paper restricts its files (owner, 2026-12-27); the server reports true as well
    shareUrl: dto.shareUrl || null,
    slug: dto.slug || null,
    mediaFiles: (dto.mediaFiles || []).map(m => ({
      id: m.id,
      type: m.mediaType,
      url: assetUrl(m.fileUrl),
      name: m.originalFileName,
      mimeType: m.mimeType || null,
      fileSize: m.fileSize ?? null,
      caption: m.caption || '',
      altText: m.altText || '',
      thumbnailUrl: assetUrl(m.thumbnailUrl || null),
      duration: m.durationSeconds ?? null,
      width:  m.widthPx ?? null,
      height: m.heightPx ?? null,
      order:  m.displayOrder ?? 0,
    })),
    contributors: (dto.contributors || []).map(c => ({
      user: '', _user: authorFrom({ fullName: c.fullName, username: c.username, profileImage: c.profileImage, id: c.userId }),
      role: c.role || 'CONTRIBUTOR', note: c.contributionNote || '',
    })),
    sources: (dto.sources || []).map(sourceFrom),   // includes MEDIA_FILE → clickable fileUrl
    figures: (dto.mediaFiles || []).filter(m => m.mediaType === 'IMAGE').map(m => ({
      bg: m.fileUrl ? `center/cover no-repeat url("${assetUrl(m.fileUrl)}")` : 'linear-gradient(140deg,#3e5570,#1f4e7e)',
      label: m.caption || m.originalFileName || 'figure',
    })),
    citation: dto.citation || '',
  }
}

/** GlobalSearchHit (SEARCH_API §2, May 2026 shape) → view row.
 *  Canonical fields are `contentType` / `contentId`. The deprecated aliases
 *  `type` / `id` are still emitted by the backend for one release window —
 *  we read the canonical ones first and fall back so older deploys keep
 *  working. With `expand=true` (default) the hit carries enough to render
 *  a typeahead row WITHOUT a follow-up hydration call. */
export function searchHit(dto) {
  const contentType = dto?.contentType || dto?.type || ''
  const contentId   = dto?.contentId   || dto?.id   || ''
  return {
    type: contentType,                           // back-compat shorthand for existing callers
    id: contentId,
    contentType, contentId,
    /* ANSWER hits only, and ALWAYS present on them: the owning question.
       An answer has no page of its own, so this is not a preview nicety —
       it is the only way a hit can be opened at all. */
    parentId: dto?.parentId || null,
    score: dto?.score ?? 0,
    titlePreview: dto?.titlePreview || '',       // brief render data (no extra GET needed)
    /* Per type: content author's handle — except USER (the account's own
       username). authorName is the display name, except SOUND where it is the
       ARTIST. */
    authorUsername: dto?.authorUsername || '',
    authorName: dto?.authorName || '',
    createdAt: dto?.createdAt || null,
    time: timeAgo(dto?.createdAt),
  }
}

/** SoundEntity → view row. One shape for both ways into the library — search
 *  rows key the id as `id`, the Cassandra browse rows as `soundId` — so a
 *  picker can put a searched sound and a browsed sound in the same list.
 *  Media URLs are absolutised here: they come back relative. */
export function soundFrom(dto) {
  if (!dto) return null
  return {
    id: dto.id || dto.soundId || '',
    title: dto.title || '',
    artist: dto.artistName || '',
    artistName: dto.artistName || '',
    audioUrl: assetUrl(dto.audioUrl || null),
    /* The un-absolutised url, kept for the round trip: a post that adopts this
       sound stores it as its own `audioTrackUrl`, and baking this client's API
       host into a DB column would break every OTHER client. */
    audioUrlRaw: dto.audioUrl || null,
    cover: assetUrl(dto.coverArtUrl || null),
    coverArtUrl: assetUrl(dto.coverArtUrl || null),
    duration: dto.durationSeconds ?? null,
    durationSeconds: dto.durationSeconds ?? null,
    category: dto.category || '',
    status: dto.status || '',                    // APPROVED on every searchable row
    useCount: dto.useCount ?? 0,                 // the ranking signal, worth showing
    uploaderId: dto.uploaderId || null,
    createdAt: dto.createdAt || null,
  }
}

/** TrendingTagResponse (§7.3) → view chip. Already pre-ranked; render in order. */
export function trendingTagFrom(dto) {
  return {
    tag: dto?.tag || '',
    usageCount: dto?.usageCount ?? 0,
    rank: dto?.rank ?? 0,
  }
}

/** TagContentRow (§7.4) → view feed row for the tag page. `contentType` now
 *  includes POST / REEL (unified fan-out, May 2026) on top of QUESTION /
 *  RESEARCH. `titlePreview` is denormalized — and refreshed in place when
 *  the underlying title is edited, so it doesn't go stale. */
export function tagContentRowFrom(dto) {
  return {
    id: dto?.contentId || '',
    type: dto?.contentType || '',          // 'POST' | 'REEL' | 'QUESTION' | 'RESEARCH'
    contentType: dto?.contentType || '',
    contentId: dto?.contentId || '',
    authorId: dto?.authorId || '',
    titlePreview: dto?.titlePreview || '',
    createdAt: dto?.createdAt || null,
    time: timeAgo(dto?.createdAt),
  }
}

/** TagSuggestion (§7.6) → autocomplete row. Ordered by tag name ASC by
 *  default; client can re-sort by usageCount for "popular first". */
export function tagSuggestionFrom(dto) {
  return { tag: dto?.tag || '', usageCount: dto?.usageCount ?? 0 }
}
