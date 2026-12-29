/* =========================================================
   The 30 MiB video rule, in the browser.

   The server limit (nibras.video.limits.max-upload-bytes = 31,457,280 bytes = 30 MiB) is authoritative;
   this file is the courtesy half: it refuses a doomed video BEFORE the upload starts, says why in the
   reader's language, and tells the person how much of the clip fits so there is a way out instead of a
   dead end. A file of exactly 31,457,280 bytes is accepted; one byte more is refused — the same boundary
   arithmetic as the backend's VideoLimits. Mirrors the mobile module (features/media/services/videoLimit.ts).

   NO in-browser re-encode: MediaRecorder / captureStream re-encodes in REAL TIME, to WebM in Chromium and
   not at all in some Safari versions — slow, lossy and not accepted everywhere — so "Trim to fit" here is
   guidance (how many seconds fit) and the person trims in their own editor. See docs/WEB_MEDIA_PARITY.md.

   Pure and dependency-free (http.js imports it), so it is unit-tested with `node --test`.
   ========================================================= */
import { uiLang } from './uiLang.js'


export const VIDEO_MAX_BYTES = 31_457_280
const MB = 1024 * 1024

let currentMax = VIDEO_MAX_BYTES

/** The limit in force for this session: the constant until /media/videos/limits answers. */
export function getVideoMaxBytes() { return currentMax }
export function setVideoMaxBytes(n) {
  const v = Number(n)
  if (Number.isFinite(v) && v > 0) currentMax = Math.floor(v)
}

/** 'en' | 'ar' | 'ckb' | 'kmr' from a language tag or the app's content-language code. */
export function videoLangOf(language) {
  const l = String(language || '').toLowerCase()
  if (l.startsWith('ar')) return 'ar'
  if (l === 'ku' || l.startsWith('ckb') || l.startsWith('ku-iq') || l === 'ku-arab') return 'ckb'   // the app's "KU" is Sorani
  if (l.startsWith('kmr') || l === 'ku-latn' || l === 'ku-tr') return 'kmr'
  return 'en'
}

/** The page's language — the app's UI language (lib/uiLang.js: the saved choice, else the profile's, else the browser's). */
export function currentVideoLang() {
  try { return uiLang() } catch { return 'en' }
}

/** "30 MB" for whole mebibytes, otherwise one decimal — the same rule as the backend's humanMb(). */
export function formatMb(bytes) {
  const mib = bytes / MB
  return Math.abs(mib - Math.round(mib)) < 1e-9 ? `${Math.round(mib)} MB` : `${mib.toFixed(1)} MB`
}

/* The spec's own drafts (§3.3) — DRAFTS: they need a native proofreader (Sorani: the project glossary and the Kurdish
   Academy standard). A string without a reviewed translation falls back to English, never to a guess. */
const TOO_LARGE = {
  en: 'Video is too large. The maximum size is {max}.',
  ar: 'حجم الفيديو كبير جدًا. الحد الأقصى هو {max}.',
  ckb: 'قەبارەی ڤیدیۆکە زۆر گەورەیە. زۆرترین قەبارە {max}.',
  kmr: 'Mezinahiya vîdyoyê pir mezin e. Mezinahiya herî zêde {max} ye.',
}

const OTHER = {
  SIZE_MISMATCH: { en: 'The uploaded video does not match its declared size. Please try again.', ar: 'حجم الفيديو المرفوع لا يطابق الحجم المُعلن. يرجى المحاولة مرة أخرى.' },
  UNSUPPORTED_FORMAT: { en: 'This video format is not supported.', ar: 'صيغة الفيديو هذه غير مدعومة.' },
  INVALID_VIDEO: { en: 'This file is not a valid video or is damaged.', ar: 'هذا الملف ليس فيديو صالحًا أو أنه تالف.' },
  DURATION_TOO_LONG: { en: 'This video is longer than the allowed duration.', ar: 'مدة هذا الفيديو أطول من المدة المسموحة.' },
  TARGET_UNREACHABLE: { en: 'This video cannot be made small enough without visibly reducing its quality. Try trimming it.', ar: 'لا يمكن تصغير هذا الفيديو بما يكفي دون خفض جودته بشكل ملحوظ. جرّب اقتطاعه.' },
}
OTHER.DURATION_TOO_LARGE = OTHER.DURATION_TOO_LONG   // spelled both ways in the briefs

export function videoTooLargeText(lang = 'en', maxBytes = currentMax) {
  return (TOO_LARGE[lang] || TOO_LARGE.en).replace('{max}', formatMb(maxBytes))
}

/** The picked video's size next to the limit: "This video is 45 MB. The maximum size is 30 MB." */
export function videoSizeLine(bytes, maxBytes = currentMax) {
  return `This video is ${formatMb(bytes)}. The maximum size is ${formatMb(maxBytes)}.`
}

const VIDEO_CODES = new Set(['VIDEO_TOO_LARGE', 'SIZE_MISMATCH', 'UNSUPPORTED_FORMAT', 'INVALID_VIDEO', 'DURATION_TOO_LONG', 'DURATION_TOO_LARGE', 'TARGET_UNREACHABLE'])

/** An error from the upload path that carries the video contract (413 VIDEO_TOO_LARGE, …). */
export function isVideoUploadError(e) { return VIDEO_CODES.has(String(e?.code || '')) }
export function isVideoTooLarge(e) { return String(e?.code || '') === 'VIDEO_TOO_LARGE' }

/** The localised sentence for a video upload error; the server's own text for anything else. */
export function videoErrorText(e, lang = 'en') {
  const code = String(e?.code || '')
  if (code === 'VIDEO_TOO_LARGE') {
    const max = Number(e?.details?.maxBytes ?? e?.payload?.details?.maxBytes) || currentMax
    return videoTooLargeText(lang, max)
  }
  const t = OTHER[code]
  return t ? (t[lang] || t.en) : String(e?.message || 'This video could not be uploaded.')
}

/** About how many seconds of THIS clip fit under the limit (10 % headroom for container + audio), or null when unknown. */
export function secondsThatFit(bytes, durationMs, maxBytes = currentMax) {
  if (!bytes || !durationMs || durationMs <= 0) return null
  const s = Math.floor((durationMs / 1000) * (maxBytes / bytes) * 0.9)
  return s >= 1 ? s : 1
}

export const isVideoFile = (f) => !!f && (String(f.type || '').toLowerCase().startsWith('video/') ||
  /\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i.test(String(f.name || '')))

/** null when the file is fine; otherwise the error body a 413 would carry (so callers handle ONE shape). */
export function checkVideoSize(file, maxBytes = currentMax) {
  if (!isVideoFile(file) || !(file.size > maxBytes)) return null
  return { code: 'VIDEO_TOO_LARGE', maxBytes, receivedBytes: file.size, i18nKey: 'video.upload.too_large' }
}

/** First video part of a FormData (or a File) that is over the limit → its check result, else null. */
export function findOversizeVideo(body, maxBytes = currentMax) {
  const parts = []
  if (body && typeof body.entries === 'function') for (const [, v] of body.entries()) parts.push(v)
  else if (body) parts.push(body)
  for (const p of parts) {
    if (p && typeof p === 'object' && 'size' in p) { const r = checkVideoSize(p, maxBytes); if (r) return r }
  }
  return null
}

/** True when the body carries a video part — the cue for the early-413 `X-Upload-Kind: video` header. */
export function hasVideoPart(body) {
  if (!body || typeof body.entries !== 'function') return isVideoFile(body)
  for (const [, v] of body.entries()) if (v && typeof v === 'object' && 'size' in v && isVideoFile(v)) return true
  return false
}

export const UPLOAD_KIND_VIDEO_HEADERS = { 'X-Upload-Kind': 'video' }

/** The advice shown under an oversize video (no half-working in-browser trimmer). */
export function trimAdvice(bytes, durationMs, maxBytes = currentMax) {
  const fit = secondsThatFit(bytes, durationMs, maxBytes)
  const base = 'Trim the clip in your device\'s video editor (or choose a shorter one), then pick it again.'
  return fit ? `About ${fit} seconds of this clip fit. ${base}` : base
}
