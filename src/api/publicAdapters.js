/* =========================================================
   Public (guest) DTOs → the view shapes the existing screens already render (docs/guest/BRIEF.md 5.3).

   The public API answers with a small allow-list: a reel or post carries id, kind, caption, language, likeCount, commentCount,
   publishedAt, a media list (position, kind, url, width, height, durationMs), tags and an author card; a comment carries id, body,
   createdAt and an author card; a profile carries nine fields. Nothing here ever invents a viewer field (liked, saved, follows):
   a visitor has none, and the adapters below leave every one of them false.

   These functions are pure so tests/publicApi.test.js can run them without a browser.
   ========================================================= */
import { postFromResponse, commentFrom, userFrom, authorFrom } from './adapters.js'
import { reelCardFrom } from './feed.js'
import { isWithheld } from '../lib/textmod/withheld.js'

const arr = (v) => (Array.isArray(v) ? v : [])
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const str = (v) => (typeof v === 'string' ? v : '')

/* Text moderation v2 (docs/moderation/DESIGN.md §3, decision X6): GUESTS never see limited or held text. The public API already omits those
   items; this is the second lock (the same rule the server renderer uses: lib/textmod/withheld.js). A post, a reel or a comment marked
   `limited` / `held` is dropped whole, so it never reaches a screen or a seed; a bio marked `bioLimited` / `limited` / `held` is blanked
   and the profile stays. */
export const hiddenFromGuests = isWithheld

const kindOf = (m) => {
  const k = String(m?.kind ?? m?.type ?? '').toUpperCase()
  return k === 'VIDEO' ? 'VIDEO' : k === 'AUDIO' ? 'AUDIO' : 'IMAGE'      // the API says lower case: video | image | audio
}
const sortedMedia = (p) => arr(p?.media).filter(m => m && typeof m.url === 'string' && m.url).slice().sort((a, b) => num(a.position) - num(b.position))

/** Tags arrive as {tag, displayName} (or plain strings): `tags` keeps the canonical keys (links, watch history, counting). */
const tagNames = (list) => arr(list).map(t => (typeof t === 'string' ? t : t && typeof t.tag === 'string' ? t.tag : null)).filter(Boolean)
/** … and `tagItems` keeps the label to show: { tag, displayName }. */
export const tagItemsOf = (list) => arr(list).map(t => {
  const tag = typeof t === 'string' ? t : t && typeof t.tag === 'string' ? t.tag : ''
  if (!tag) return null
  return { tag, displayName: (t && typeof t === 'object' && typeof t.displayName === 'string' && t.displayName) || tag }
}).filter(Boolean)

/** The author card {id, username, displayName, avatarUrl, verified} in the shape authorFrom reads. */
export const authorDto = (a) => ({ id: a?.id, username: a?.username, fullName: a?.displayName || a?.username, profileImage: a?.avatarUrl || null, verified: !!a?.verified })

/** One public post → the view post (the shape PostCard renders). Every viewer field is false. */
export function postViewFrom(p) {
  if (!p || typeof p !== 'object' || !p.id) return null
  if (hiddenFromGuests(p)) return null
  const media = sortedMedia(p)
  const isReel = String(p.kind || '').toLowerCase() === 'reel'
  const dto = {
    id: p.id,
    author: authorDto(p.author), authorId: p.author?.id,
    postType: isReel ? 'REEL' : (media.some(m => kindOf(m) === 'VIDEO') ? 'VIDEO' : (media.length ? 'IMAGE' : 'TEXT')),
    visibility: 'PUBLIC', status: 'PUBLISHED',
    textContent: str(p.caption),
    mediaUrls: media.map(m => m.url),
    mediaTypes: media.map(kindOf),
    media: media.map(m => ({ url: m.url, width: m.width || null, height: m.height || null, durationMs: m.durationMs || null, thumbnailUrl: m.thumbnailUrl || m.posterUrl || null, ...(m.hlsUrl ? { variants: { hls: m.hlsUrl } } : {}) })),
    reactionCount: num(p.likeCount), commentCount: num(p.commentCount),
    createdAt: p.publishedAt || null,
    language: p.language || null,
  }
  const row = postFromResponse(dto)
  return { ...row, tags: tagNames(p.tags), tagItems: tagItemsOf(p.tags), language: p.language || null, publishedAt: p.publishedAt || null, _guest: true }
}

/** One public reel → the viewer row (the shape components/Reels.jsx renders): the card adapter plus the viewer-contract fields it merges. */
export function reelViewFrom(p) {
  if (!p || typeof p !== 'object' || !p.id) return null
  if (hiddenFromGuests(p)) return null
  const media = sortedMedia(p)
  const video = media.find(m => kindOf(m) === 'VIDEO') || null
  const first = media[0] || null
  const a = p.author || {}
  const dto = {
    id: p.id, reelId: p.id,
    creator: { id: a.id, displayName: a.displayName || a.username, avatarUrl: a.avatarUrl || null, viewerFollows: false },
    text: str(p.caption),
    video: { url: video?.url || null, hlsUrl: video?.hlsUrl || null, posterUrl: video?.thumbnailUrl || video?.posterUrl || (video ? null : first?.url || null), durationMs: video?.durationMs || null },
    counts: { likes: num(p.likeCount), comments: num(p.commentCount) },
    createdAt: p.publishedAt || null, language: p.language || null,
    /* viewer contract fields (REELS_VIEWER.md): the author handle for @username, the tags, and a viewer block that says "nothing" */
    author: { id: a.id, handle: a.username, displayName: a.displayName || a.username, avatarUrl: a.avatarUrl || null, verified: !!a.verified, followState: 'NONE' },
    publishedAt: p.publishedAt || null, caption: str(p.caption), tags: tagNames(p.tags),
    viewer: { liked: false, saved: false, reposted: false, following: false },
    permissions: { comments: true, share: true, repost: false, download: false, remix: false },
  }
  const row = reelCardFrom(dto)
  return row ? { ...row, tagItems: tagItemsOf(p.tags), _guest: true } : null
}

/** A public comment → the view comment (read only). */
export function commentViewFrom(c) {
  if (!c || typeof c !== 'object' || !c.id) return null
  if (hiddenFromGuests(c)) return null
  return { ...commentFrom({ id: c.id, author: authorDto(c.author), authorId: c.author?.id, textContent: str(c.body), createdAt: c.createdAt || null, reactionCount: 0, replyCount: 0 }), liked: false }
}

/** The public profile card (9 fields) → the view user the profile screens read. */
export function profileViewFrom(p0) {
  if (!p0 || typeof p0 !== 'object' || !p0.username) return null
  const p = hiddenFromGuests(p0) ? { ...p0, bio: '' } : p0       // the bio is withheld, the profile is not
  const u = userFrom({
    id: p.id, username: p.username, fullName: p.displayName || p.username, avatarUrl: p.avatarUrl || null, bio: str(p.bio), verified: !!p.verified,
    profile: { displayName: p.displayName || '', profileBio: str(p.bio), avatarUrl: p.avatarUrl || null, followerCount: num(p.followersCount), followingCount: num(p.followingCount), postCount: num(p.postsCount) },
  })
  return { ...u, postsCount: num(p.postsCount), _guest: true }
}

/** A person in a list (popular, search) → { id, username, full, handle, … } the person rows render. */
export function personViewFrom(p0) {
  if (!p0 || typeof p0 !== 'object' || !p0.username) return null
  const p = hiddenFromGuests(p0) ? { ...p0, bio: '' } : p0
  const a = authorFrom(authorDto(p), p.id)
  return { ...a, id: p.id, username: p.username, bio: str(p.bio), followers: num(p.followersCount) }
}

/** A tag with its count (trending, tag search): { tag, displayName, postCount }. */
export function tagCountFrom(t) {
  if (!t || typeof t !== 'object' || typeof t.tag !== 'string' || !t.tag) return null
  return { tag: t.tag, displayName: str(t.displayName) || t.tag, postCount: num(t.postCount) }
}

/** The tag page's head: { tag, displayName, postCount } (the posts are a page beside it). */
export function tagHeadFrom(res, fallbackTag = '') {
  const tag = typeof res?.tag === 'string' && res.tag ? res.tag : String(fallbackTag || '')
  return { tag, displayName: str(res?.displayName) || tag, postCount: num(res?.postCount) }
}

/** A page: { items, next } with every row passed through `map`; rows the adapter refuses are dropped. */
export const pageOf = (res, map) => ({ items: arr(res?.items).map(map).filter(Boolean), next: typeof res?.next === 'string' && res.next ? res.next : null })
