/* =========================================================
   Allow-listed public DTOs for the seed (window.__GUEST_SEED__) and for everything the page prints (docs/guest/BRIEF.md 5.3).

   The seed is JSON the browser trusts as if the API had answered, so it is rebuilt field by field from the public shapes: a reel or
   post, a comment, an author card, the nine profile fields, a page {items, next}. Anything else in the upstream answer (viewer fields,
   `indexable`, moderation or account fields an upstream bug might leak) is dropped here, and so is any URL that is not http(s) or
   root-relative. Pure.
   ========================================================= */
import { PUBLIC_PROFILE_KEYS } from '../src/lib/guest/guest.js'
import { cleanText } from './escape.js'
import { safeUrl } from './origin.js'
import { isWithheld } from '../src/lib/textmod/withheld.js'

const str = (v, max = 5000) => (typeof v === 'string' ? v.slice(0, max) : '')
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const arr = (v) => (Array.isArray(v) ? v : [])

export function authorDto(a) {
  if (!a || typeof a !== 'object') return null
  return { id: str(String(a.id ?? ''), 64), username: str(a.username, 40), displayName: cleanText(a.displayName, 80), avatarUrl: safeUrl(a.avatarUrl), verified: a.verified === true }
}

export function mediaDto(m) {
  if (!m || typeof m !== 'object') return null
  const url = safeUrl(m.url)
  if (!url) return null
  const k = String(m.kind ?? m.type ?? '').toUpperCase()      // the API says lower case: image | video | audio
  const out = { position: num(m.position), kind: k === 'VIDEO' ? 'VIDEO' : k === 'AUDIO' ? 'AUDIO' : 'IMAGE', url, width: num(m.width) || null, height: num(m.height) || null, durationMs: num(m.durationMs) || null }
  const poster = safeUrl(m.thumbnailUrl) || safeUrl(m.posterUrl)   // `thumbnailUrl` is the contract's name for the poster; `posterUrl` is the brief's old one
  if (poster) out.thumbnailUrl = poster
  const hls = safeUrl(m.hlsUrl)
  if (hls) out.hlsUrl = hls
  return out
}

/** A tag is { tag, displayName } (a bare string is accepted and shown as itself). */
export function tagDto(t) {
  const tag = typeof t === 'string' ? t : t && typeof t === 'object' && typeof t.tag === 'string' ? t.tag : ''
  if (!tag || tag.length > 60) return null
  const label = t && typeof t === 'object' && typeof t.displayName === 'string' ? cleanText(t.displayName, 60) : ''
  return { tag, displayName: label || tag }
}

export function postDto(p) {
  if (!p || typeof p !== 'object' || p.id === undefined || p.id === null || !/^[A-Za-z0-9_-]{1,64}$/.test(String(p.id))) return null
  /* Text moderation v2: a limited or held post is never server-rendered for a guest: no caption, no title, no description, no JSON-LD, no seed.
     The page becomes the one "not available" answer (the public API should already have said 404; this is the second lock). */
  if (isWithheld(p)) return null
  return {
    id: String(p.id), kind: String(p.kind || '').toLowerCase() === 'reel' ? 'reel' : 'post',
    caption: str(p.caption), language: str(p.language, 12) || null, likeCount: num(p.likeCount), commentCount: num(p.commentCount), publishedAt: str(p.publishedAt, 40) || null,
    media: arr(p.media).map(mediaDto).filter(Boolean).slice(0, 20),
    tags: arr(p.tags).map(tagDto).filter(Boolean).slice(0, 30),
    author: authorDto(p.author),
  }
}

export function commentDto(c) {
  if (!c || typeof c !== 'object' || c.id === undefined || c.id === null) return null
  if (isWithheld(c)) return null                      // a limited / held comment is left out of the page and of the seed
  return { id: String(c.id).slice(0, 64), body: str(c.body, 2000), createdAt: str(c.createdAt, 40) || null, author: authorDto(c.author) }
}

export function profileDto(p) {
  if (!p || typeof p !== 'object' || typeof p.username !== 'string' || !p.username) return null
  const out = {}
  for (const k of PUBLIC_PROFILE_KEYS) out[k] = p[k] ?? null
  if (isWithheld(p)) out.bio = null                    // a bio behind a warning is not printed (profile, description, JSON-LD); the profile stays
  return {
    id: str(String(out.id ?? ''), 64), username: str(out.username, 40), displayName: cleanText(out.displayName, 80), avatarUrl: safeUrl(out.avatarUrl),
    bio: str(out.bio, 600), verified: out.verified === true, followersCount: num(out.followersCount), followingCount: num(out.followingCount), postsCount: num(out.postsCount),
  }
}

/** The tag page's head: the tag key, its label and its post count. */
export function tagHeadDto(res, fallbackTag = '') {
  const tag = typeof res?.tag === 'string' && res.tag && res.tag.length <= 60 ? res.tag : String(fallbackTag || '').slice(0, 60)
  return { tag, displayName: cleanText(res?.displayName, 60) || tag, postCount: num(res?.postCount) }
}

/** { items, next } with each item passed through `map`; rows the mapper refuses are dropped. */
export function pageDto(res, map) {
  return { items: arr(res?.items).map(map).filter(Boolean), next: typeof res?.next === 'string' && res.next ? res.next.slice(0, 500) : null }
}

/** Does the upstream answer say the thing may be indexed? Fail closed: only an explicit `true` counts. */
export const indexableOf = (res) => res?.indexable === true
