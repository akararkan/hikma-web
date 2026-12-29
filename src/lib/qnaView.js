/* =========================================================
   Q&A view logic — pure, no React, no network (tests/qnaView.test.js).

   Product decisions this file encodes (the user's, 2026-12-21):
     · NO accepted answers. Nothing here knows "accepted", "resolved" or "solved".
       A question is Open (no answers yet), Answered (≥ 1 answer) or Closed.
     · NO reactions on comments (replies). Answers keep their single LIKE — it is the only quality signal left,
       and it drives the "Top" sort.
     · A question may carry an optional COVER IMAGE, cropped to 16:9 on the client before upload.
     · Edit controls belong to the owner only — even for ADMIN (src/lib/roles.js).

   The cover field names are read tolerantly (cover object, or flat coverImageUrl / coverUrl …) so the client keeps working
   while the server contract settles; coverPayload() is the ONE place that decides what is written back.
   ========================================================= */
import { canEditContent } from './roles.js'

/** The cover is always cropped to this shape by the picker, and cards frame it the same way. */
export const COVER_RATIO = 16 / 9
/** Longest edge the picker produces (a 16:9 cover is never useful above this on a card or hero). */
export const COVER_MAX_WIDTH = 1600
export const COVER_MIN_WIDTH = 480
export const COVER_MAX_ZOOM = 4

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : null))

/**
 * Any question DTO / view object → a normalized cover, or null when there is none.
 *   { url, width, height, ratio, blurHash, thumbhash, dominantColor, variants, alt }
 * `ratio` is width / height when both are known, else the cover ratio (so a box can always be reserved).
 */
export function coverFromDto(dto) {
  if (!dto) return null
  const c = dto.cover && typeof dto.cover === 'object' ? dto.cover
    : dto.coverMedia && typeof dto.coverMedia === 'object' ? dto.coverMedia
    : null
  const url = (c && (c.url || c.src || c.mediaUrl)) || dto.coverImageUrl || dto.coverUrl || dto.coverMediaUrl
    || (typeof dto.cover === 'string' ? dto.cover : null) || null
  if (!url) {
    // Owner-only states carry no url (QNA_V2 §4 moderation): keep them so the UI can show "Under review" / "Not approved".
    const st = c?.status
    return st === 'PENDING_REVIEW' || st === 'REJECTED'
      ? { url: null, status: st, mediaId: c.mediaId || null, ratio: COVER_RATIO, width: null, height: null, blurHash: null, thumbhash: null, dominantColor: null, variants: null, alt: '' }
      : null
  }
  const width = num(c?.width ?? dto.coverWidth)
  const height = num(c?.height ?? dto.coverHeight)
  const given = num(c?.aspectRatio ?? dto.coverAspectRatio)
  const ratio = width && height ? width / height : given && given > 0 ? given : COVER_RATIO
  return {
    url,
    width: width || null,
    height: height || null,
    ratio,
    blurHash: c?.blurHash || c?.blurhash || dto.coverBlurHash || null,
    thumbhash: c?.thumbhash || c?.thumbHash || dto.coverThumbhash || null,
    dominantColor: c?.dominantColor || dto.coverDominantColor || null,
    variants: c?.variants || dto.coverVariants || null,
    status: c?.status || null,
    mediaId: c?.mediaId || null,
    alt: c?.altText || c?.alt || dto.coverAlt || '',
  }
}

/**
 * The frame ratio a cover is drawn in. Cards ALWAYS use the 16:9 frame (the picker made it 16:9, and a uniform frame
 * keeps a list of cards even); the detail hero follows the real shape inside [minRatio, maxRatio] so nothing is
 * stretched and a panorama or a tall photo cannot swallow the screen.
 */
export function coverFrame(cover, { mode = 'card', minRatio = 1.2, maxRatio = 2.4 } = {}) {
  if (mode === 'card') return COVER_RATIO
  const r = cover?.ratio || COVER_RATIO
  return Math.min(maxRatio, Math.max(minRatio, r))
}

/** What to write back with a create / edit (QNA_V2 §4): `coverMediaId` sets or replaces, `removeCover: true` clears,
 *  nothing leaves the cover alone. */
export function coverPayload({ mediaId, remove } = {}) {
  if (remove) return { removeCover: true }
  if (mediaId) return { coverMediaId: mediaId }
  return {}
}

/** Localized text for the cover error codes (QNA_V2 §6; ar / ckb / kmr are drafts flagged for native review). */
const COVER_ERRORS = {
  COVER_NOT_IMAGE: { en: 'The cover must be an image.', ar: 'يجب أن يكون الغلاف صورة.', ckb: 'بەرگ دەبێت وێنە بێت.', kmr: 'Bergê divê wêne be.' },
  COVER_TOO_LARGE: { en: 'The cover image is larger than 10 MB.', ar: 'صورة الغلاف أكبر من ١٠ ميغابايت.', ckb: 'وێنەی بەرگ لە ١٠ مێگابایت گەورەترە.', kmr: 'Wêneya bergê ji 10 MB mezintir e.' },
  MEDIA_NOT_READY: { en: 'The image is still being prepared. Try again in a moment.', ar: 'الصورة قيد التجهيز. حاول بعد لحظات.', ckb: 'وێنەکە هێشتا ئامادە دەکرێت. کەمێکی تر هەوڵبدەرەوە.', kmr: 'Wêne hê tê amadekirin. Piştî demekê dîsa biceribîne.' },
}
export const COVER_STATE_TEXT = {
  PENDING_REVIEW: { en: 'Cover under review', ar: 'الغلاف قيد المراجعة', ckb: 'بەرگ لە ژێر پشکنیندایە', kmr: 'Berg di bin vekolînê de ye' },
  REJECTED: { en: "This cover wasn't approved. You can upload another.", ar: 'لم تتم الموافقة على هذا الغلاف. يمكنك رفع غيره.', ckb: 'ئەم بەرگە پەسەند نەکرا. دەتوانیت یەکێکی تر باربکەیت.', kmr: 'Ev berg nehat pejirandin. Tu dikarî yeke din bar bikî.' },
}
/** The message for a cover-related error, or '' when the error is not one (callers fall back to their generic text). */
export function coverErrorText(err, lang = 'en') {
  const code = err?.code || err?.errorCode || err?.response?.errorCode
  const row = COVER_ERRORS[code]
  return row ? (row[lang] || row.en) : ''
}
export const coverStateText = (status, lang = 'en') => (COVER_STATE_TEXT[status] || {})[lang] || (COVER_STATE_TEXT[status] || {}).en || ''

/* ---------------- crop math (canvas) ---------------- */

export function clampZoom(z) { return Math.min(COVER_MAX_ZOOM, Math.max(1, Number.isFinite(z) ? z : 1)) }
const clamp01 = v => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.5))

/**
 * The source rectangle (in natural pixels) to draw into a `ratio` frame.
 *   zoom 1  → the largest rect of that ratio that fits the image (the "cover" fit);
 *   zoom z  → that rect shrunk by z;
 *   ox, oy  → where the rect sits inside the slack, 0..1 (0.5 = centered).
 * The rect is always inside the image, so a crop can never include empty canvas.
 */
export function cropRect({ natW, natH, zoom = 1, ox = 0.5, oy = 0.5, ratio = COVER_RATIO }) {
  if (!(natW > 0 && natH > 0)) return { sx: 0, sy: 0, sw: 0, sh: 0 }
  const z = clampZoom(zoom)
  let sw = natW, sh = natW / ratio
  if (sh > natH) { sh = natH; sw = natH * ratio }
  sw /= z; sh /= z
  const sx = (natW - sw) * clamp01(ox)
  const sy = (natH - sh) * clamp01(oy)
  return { sx, sy, sw, sh }
}

/** Output pixel size for a crop: never upscales past the crop itself, never above COVER_MAX_WIDTH. */
export function outputSize(rect, { maxWidth = COVER_MAX_WIDTH, ratio = COVER_RATIO } = {}) {
  const w = Math.max(1, Math.min(maxWidth, Math.round(rect.sw)))
  return { width: w, height: Math.max(1, Math.round(w / ratio)) }
}

/** True when the image is too small to make a decent cover (the picker warns, never refuses). */
export function coverTooSmall(natW, natH) { return !(natW >= COVER_MIN_WIDTH && natH >= Math.round(COVER_MIN_WIDTH / COVER_RATIO)) }

/** Drag in preview pixels → new offsets. dx/dy are pointer deltas, `frame` the preview box, so panning moves with the finger. */
export function panOffsets({ ox, oy, dx, dy, natW, natH, zoom, ratio = COVER_RATIO, frameW, frameH }) {
  const r = cropRect({ natW, natH, zoom, ox, oy, ratio })
  const slackX = natW - r.sw, slackY = natH - r.sh
  const scaleX = r.sw / frameW, scaleY = r.sh / frameH     // natural px per preview px
  const nx = slackX > 0 ? clamp01(ox - (dx * scaleX) / slackX) : 0.5
  const ny = slackY > 0 ? clamp01(oy - (dy * scaleY) / slackY) : 0.5
  return { ox: nx, oy: ny }
}

/* ---------------- list / answers ---------------- */

/** Open → no answers; Answered → at least one (by count, NOT by acceptance); Closed → the server says so. */
export function questionState(q) {
  if (!q) return 'open'
  if (String(q.status || '').toUpperCase() === 'CLOSED') return 'closed'
  return (q.answers || 0) > 0 ? 'answered' : 'open'
}

/**
 * Sort answers. `top` = most liked first, ties newest first; `newest` / `oldest` by creation time.
 * Never reorders by acceptance (there is none). Stable and non-mutating.
 */
export function sortAnswers(list, mode = 'top') {
  const t = a => (a?.createdAt ? Date.parse(a.createdAt) || 0 : 0)
  const idx = new Map((list || []).map((a, i) => [a, i]))
  const arr = [...(list || [])]
  const cmp = {
    top: (a, b) => (b.likes || 0) - (a.likes || 0) || t(b) - t(a),
    newest: (a, b) => t(b) - t(a),
    oldest: (a, b) => t(a) - t(b),
  }[mode] || (() => 0)
  return arr.sort((a, b) => cmp(a, b) || idx.get(a) - idx.get(b))
}

/** Card body preview: first ~`max` characters cut on a word boundary, with a flag saying whether "See more" is needed. */
export function bodyPreview(body, max = 220) {
  const s = String(body || '').replace(/\s+/g, ' ').trim()
  if (s.length <= max) return { text: s, truncated: false }
  const cut = s.slice(0, max)
  const sp = cut.lastIndexOf(' ')
  return { text: (sp > max * 0.6 ? cut.slice(0, sp) : cut).trimEnd() + '…', truncated: true }
}

/** Owner-only edit rights (server `canEdit` wins). ADMIN never edits somebody else's question or answer. */
export function ownerCan(user, item) { return canEditContent(user, item) }
