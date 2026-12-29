/* =========================================================
   Edit own post: what may change per kind of post (docs/post-actions BRIEF 5.1), the draft, the diff and the checks.
   Pure and unit-tested. The media FILE of a post never changes: no replace, trim, add or reorder; at most one image may
   be removed (never the last) and the layout of several pictures may change.

   Kinds (from the post's type and media):
     TEXT     text posts                         text, audience, comments
     IMAGES   photo posts (EMBEDDED, any photo)  caption, location, audience, comments, layout, remove one
     VIDEO    video posts (EMBEDDED, video only) caption, location, audience, comments, cover
     REEL     reels                              caption, audience, comments, cover
     VOICE    voice posts / REPOST               caption, audience, comments

   Hashtags and @mentions are NOT fields: the server derives both from the caption, and a PATCH that carries `tags` or
   `mentions` is refused with 400 FIELD_NOT_EDITABLE. Edit the caption and they follow.
   ========================================================= */
import { layoutFromKey, keyFromLayout, layoutKeysFor } from '../create/arrangement.js'

/** Wire names (one place, so a contract tweak is one line). */
export const WIRE = Object.freeze({
  text: 'textContent', reelText: 'caption', location: 'locationName', locationLat: 'locationLat', locationLng: 'locationLng',
  visibility: 'visibility', commentsOff: 'commentsOff', layout: 'layout', removeMedia: 'removeMediaId', cover: 'coverUrl',
})

export const EDIT_FIELDS = Object.freeze({
  TEXT:   ['text', 'visibility', 'commentsOff'],
  IMAGES: ['text', 'location', 'visibility', 'commentsOff', 'layout', 'removeMedia'],
  VIDEO:  ['text', 'location', 'visibility', 'commentsOff', 'cover'],
  REEL:   ['text', 'visibility', 'commentsOff', 'cover'],
  VOICE:  ['text', 'visibility', 'commentsOff'],
})

/** Which kind of edit a post gets. */
export function editKind(post) {
  const type = String(post?.type || 'TEXT').toUpperCase()
  if (type === 'REEL') return 'REEL'
  if (type === 'VOICE_POST' || type === 'REPOST') return 'VOICE'
  const media = (post?.media || []).filter(m => m && (m.type === 'IMAGE' || m.type === 'VIDEO'))
  if (!media.length) return 'TEXT'
  return media.some(m => m.type === 'IMAGE') ? 'IMAGES' : 'VIDEO'
}

export const fieldsFor = (post) => EDIT_FIELDS[editKind(post)]
export const canEditField = (post, field) => fieldsFor(post).includes(field)

const HASHTAG = /(?:^|[\s(])#([\p{L}\p{N}_]{1,100})/gu
const MENTION = /(?:^|[\s(])@([A-Za-z0-9._]{2,40})/g

/** Hashtags in a caption, lower-cased, in order, no repeats (the server derives the same list from the text). */
export function hashtagsOf(text) {
  const out = []
  for (const m of String(text || '').matchAll(HASHTAG)) { const t = m[1].toLowerCase(); if (!out.includes(t)) out.push(t) }
  return out
}
/** @handles in a caption, lower-cased, in order, no repeats. */
export function mentionsOf(text) {
  const out = []
  for (const m of String(text || '').matchAll(MENTION)) { const h = m[1].toLowerCase().replace(/[._]+$/, ''); if (h && !out.includes(h)) out.push(h) }
  return out
}

export const cleanTags = (list) => {
  const out = []
  for (const raw of list || []) { const t = String(raw || '').trim().replace(/^#+/, '').toLowerCase(); if (t && !out.includes(t)) out.push(t) }
  return out
}

/** A coordinate as a finite number, or null (a blank, NaN or non-number is "none"). */
export const coordOf = (v) => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null }
export const LAT_RANGE = Object.freeze([-90, 90])
export const LNG_RANGE = Object.freeze([-180, 180])
/** The server refuses a latitude outside -90..90 or a longitude outside -180..180 (INVALID_FIELD): say so before sending. */
export const coordsValid = (lat, lng) => {
  const a = coordOf(lat), b = coordOf(lng)
  if (a != null && (a < LAT_RANGE[0] || a > LAT_RANGE[1])) return false
  if (b != null && (b < LNG_RANGE[0] || b > LNG_RANGE[1])) return false
  return (a == null) === (b == null)            // both or neither: half a position means nothing
}


/** The draft the dialog starts from. Everything it can change, in the shape the controls use. */
export function draftFromPost(post) {
  const imgs = (post?.media || []).filter(m => m && (m.type === 'IMAGE' || m.type === 'VIDEO'))
  const text = String(post?.body ?? '')
  return {
    text,
    location: String(post?.location || ''),
    lat: coordOf(post?.locationLat ?? post?.lat),
    lng: coordOf(post?.locationLng ?? post?.lng),
    visibility: post?.visibility || 'PUBLIC',
    commentsOff: post?.commentsOff === true,
    layoutKey: keyFromLayout(post?.layout, imgs.length),
    removedMedia: null,            // the assetId of the one image taken out, or null
    coverUrl: null,                // a newly uploaded cover (an owned asset's URL), or null = unchanged
  }
}

const norm = (d) => ({ ...d, text: String(d.text ?? ''), location: String(d.location ?? '').trim(), lat: coordOf(d.lat), lng: coordOf(d.lng) })

/** The fields that differ between the starting draft and the current one, limited to what this post may change. */
export function changedFields(post, start, draft) {
  const a = norm(start), b = norm(draft), allowed = new Set(fieldsFor(post))
  const out = []
  if (allowed.has('text') && a.text.trim() !== b.text.trim()) out.push('text')
  if (allowed.has('location') && (a.location !== b.location || a.lat !== b.lat || a.lng !== b.lng)) out.push('location')
  if (allowed.has('visibility') && a.visibility !== b.visibility) out.push('visibility')
  if (allowed.has('commentsOff') && !!a.commentsOff !== !!b.commentsOff) out.push('commentsOff')
  if (allowed.has('layout') && (a.layoutKey || null) !== (b.layoutKey || null)) out.push('layout')
  if (allowed.has('removeMedia') && b.removedMedia) out.push('removeMedia')
  if (allowed.has('cover') && b.coverUrl) out.push('cover')
  return out
}

export const isDirty = (post, start, draft) => changedFields(post, start, draft).length > 0

/** Number of pictures / videos that would remain after the draft's removal. */
export const mediaCount = (post, draft) => {
  const n = (post?.media || []).filter(m => m && (m.type === 'IMAGE' || m.type === 'VIDEO')).length
  return draft?.removedMedia ? n - 1 : n
}

/** "Remove this photo" is allowed only while at least two remain, only on a photo post, and only for a picture with an id. */
export const canRemoveImage = (post, draft) => canEditField(post, 'removeMedia') && mediaCount(post, draft) >= 2

/** A cover is sent only if it is a URL the server itself gave for an uploaded picture: the proxy path
 *  `/api/v1/media/(media|images)/<id>/<file>` (on our origin or our CDN), no query, fragment, user-info, `..` or `//`.
 *  Anything else is not sent (the server would answer 400 COVER_INVALID anyway). */
export function coverUrlOk(url) {
  if (typeof url !== 'string' || !url || url.startsWith('//') || /[\s\\]/.test(url)) return false
  let u
  try { u = new URL(url, 'https://nibras.invalid') } catch { return false }
  if (u.search || u.hash || u.username || u.password || url.includes('#') || url.includes('?')) return false
  if (u.pathname.includes('..') || u.pathname.includes('//')) return false
  return /^\/api\/v1\/media\/(media|images)\/[^/]+\/[^/]+$/.test(u.pathname)
}

/** Why the draft cannot be saved (an i18n key), or null. */
export function validate(post, draft) {
  if (editKind(post) === 'TEXT' && !String(draft?.text ?? '').trim()) return 'post.emptyText'
  if (canEditField(post, 'cover') && draft?.coverUrl && !coverUrlOk(draft.coverUrl)) return 'post.coverInvalid'
  if (canEditField(post, 'location') && !coordsValid(draft?.lat, draft?.lng)) return 'post.badLocation'
  return null
}

/** The PATCH body: ONLY the changed fields that this post's kind allows (never the media list, never a user id). */
export function buildPatch(post, start, draft) {
  const body = {}
  const d = norm(draft)
  const reel = editKind(post) === 'REEL'
  for (const f of changedFields(post, start, draft)) {
    if (f === 'text') body[reel ? WIRE.reelText : WIRE.text] = d.text.trim()
    else if (f === 'location') {
      body[WIRE.location] = d.location || null   // the server wants the NAME (string) or null to clear; a bare `location` key must be an object
      if (d.lat != null && d.lng != null) { body[WIRE.locationLat] = d.lat; body[WIRE.locationLng] = d.lng }
      else if (!d.location) { body[WIRE.locationLat] = null; body[WIRE.locationLng] = null }   // clearing the place clears its point
    }
    else if (f === 'visibility') body[WIRE.visibility] = d.visibility === 'FOLLOWERS' ? 'FOLLOWERS_ONLY' : d.visibility
    else if (f === 'commentsOff') body[WIRE.commentsOff] = !!d.commentsOff
    else if (f === 'layout') {
      const count = mediaCount(post, draft)
      const { mode, arrangement } = layoutFromKey(d.layoutKey, count)
      body[WIRE.layout] = { mode, frameMode: post?.layout?.frameMode || 'FIRST', arrangement: arrangement || 'AUTO' }
    }
    else if (f === 'removeMedia') body[WIRE.removeMedia] = d.removedMedia
    else if (f === 'cover') body[WIRE.cover] = d.coverUrl
  }
  return body
}

/** The layout choices for the picture count left after a removal. */
export const layoutChoices = (post, draft) => layoutKeysFor(mediaCount(post, draft))

/** A server's own list of refused fields (400 FIELD_NOT_EDITABLE `details.fields`) → names only. */
export const refusedFields = (err) => {
  const f = err?.details?.fields ?? err?.payload?.details?.fields ?? err?.payload?.fields
  return Array.isArray(f) ? f.map(String) : []
}
