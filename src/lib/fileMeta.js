/* =========================================================
   Shared file metadata — THE one place that knows what a file
   is (kind/family), what it may weigh per upload context, which
   extensions are blocked, and how to label it in the UI.
   Mirrors the backend policy (media.limits + media.security in
   application.yaml) so a doomed upload fails fast client-side;
   the server remains the authority.
   ========================================================= */

import { getVideoMaxBytes, videoTooLargeText, currentVideoLang } from './videoLimit.js'

/* U+2066 LEFT-TO-RIGHT ISOLATE … U+2069 POP DIRECTIONAL ISOLATE. A size is a number
   followed by a Latin unit; inside Arabic or Sorani text the bidi algorithm would
   otherwise show "277 KB" as "KB 277" (UI-W-006). The isolate keeps the run intact
   wherever the string lands — JSX text, " · " joins, titles and aria-labels. */
const ltr = (s) => `\u2066${s}\u2069`

export function fmtBytes(n) {
  if (n == null || isNaN(n)) return ''
  if (n < 1024) return ltr(`${n} B`)
  if (n < 1024 * 1024) return ltr(`${(n / 1024).toFixed(0)} KB`)
  if (n < 1024 * 1024 * 1024) return ltr(`${(n / 1024 / 1024).toFixed(1)} MB`)
  return ltr(`${(n / 1024 / 1024 / 1024).toFixed(2)} GB`)
}

export function extOf(name) {
  const s = String(name || '')
  const dot = s.lastIndexOf('.')
  return dot > 0 && dot < s.length - 1 ? s.slice(dot + 1).toLowerCase() : ''
}

/** Backend MediaKind mirror: IMAGE | VIDEO | AUDIO | FILE. */
export function kindOf(file) {
  const t = String(file?.type || '').toLowerCase()
  if (t.startsWith('image/')) return 'IMAGE'
  if (t.startsWith('video/')) return 'VIDEO'
  if (t.startsWith('audio/')) return 'AUDIO'
  return 'FILE'
}

/* Coarse display family → drives the chip badge color + icon. */
const FAMILY_BY_EXT = {
  pdf: 'pdf',
  doc: 'doc', docx: 'doc', odt: 'doc', rtf: 'doc', pages: 'doc',
  xls: 'sheet', xlsx: 'sheet', ods: 'sheet', csv: 'sheet', numbers: 'sheet',
  ppt: 'slides', pptx: 'slides', odp: 'slides', key: 'slides',
  zip: 'archive', gz: 'archive', tgz: 'archive', bz2: 'archive', xz: 'archive',
  '7z': 'archive', rar: 'archive', tar: 'archive',
  txt: 'text', md: 'text', log: 'text',
  json: 'code', xml: 'code', yaml: 'code', yml: 'code', html: 'code', css: 'code',
  py: 'code', java: 'code', c: 'code', cpp: 'code', h: 'code', ts: 'code',
  tsx: 'code', jsx: 'code', sql: 'code', r: 'code', ipynb: 'code', tex: 'code', bib: 'code',
}

export function familyOf(name, mime) {
  const t = String(mime || '').toLowerCase()
  if (t.startsWith('image/')) return 'image'
  if (t.startsWith('video/')) return 'video'
  if (t.startsWith('audio/')) return 'audio'
  if (t === 'application/pdf') return 'pdf'
  return FAMILY_BY_EXT[extOf(name)] || 'file'
}

/** Existing ui.jsx Icon name for a family. */
export function iconFor(family) {
  return { image: 'image', video: 'video', audio: 'music' }[family] || 'doc'
}

/** Short uppercase chip label — "PDF", "DOCX", "ZIP"; family as fallback. */
export function badgeOf(name, mime) {
  const ext = extOf(name)
  if (ext && ext.length <= 5) return ext.toUpperCase()
  const fam = familyOf(name, mime)
  return fam === 'file' ? 'FILE' : fam.toUpperCase()
}

/** Display name for a stored file when only its URL survived (posts persist
 *  mediaUrls, not original filenames): the decoded last path segment. */
export function fileNameFromUrl(url) {
  try {
    const path = String(url || '').split('?')[0].split('#')[0]
    const seg = path.split('/').filter(Boolean).pop() || ''
    return decodeURIComponent(seg) || 'Attachment'
  } catch {
    return 'Attachment'
  }
}

/* Backend media.security.blocked-extensions mirror (fail fast; server enforces). */
export const BLOCKED_EXTENSIONS = new Set([
  'exe', 'dll', 'msi', 'scr', 'com', 'pif', 'cpl',
  'bat', 'cmd', 'ps1', 'psm1', 'sh', 'bash', 'zsh', 'csh',
  'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh', 'hta',
  'jar', 'class', 'apk', 'app', 'dmg', 'deb', 'rpm', 'run', 'elf',
])

const MB = 1024 * 1024
/* Backend media.limits mirror, by kind. VIDEO is NOT here: its cap is the 30 MiB rule, read live from lib/videoLimit.js
   (the server's /media/videos/limits answer replaces the constant once known). */
const KIND_CAPS = { IMAGE: 25 * MB, AUDIO: 20 * MB, FILE: 100 * MB }
/* Profile-class surfaces cap images at 10MB (MediaSurface.PROFILE_IMAGE_MAX_BYTES). */
const PROFILE_IMAGE_CAP = 10 * MB

/** Upload contexts and what they accept. `kinds: null` → any kind. */
export const UPLOAD_CONTEXTS = {
  chat:     { surface: 'CHAT_MEDIA',   kinds: null,                          maxCount: 10 },
  post:     { surface: 'POST_MEDIA',   kinds: null,                          maxCount: 10 },
  story:    { surface: 'STORY',        kinds: ['IMAGE', 'VIDEO'],            maxCount: 1 },
  avatar:   { surface: 'AVATAR',       kinds: ['IMAGE'], imageCap: PROFILE_IMAGE_CAP, maxCount: 1 },
  cover:    { surface: 'PROFILE_COVER', kinds: ['IMAGE'], imageCap: PROFILE_IMAGE_CAP, maxCount: 1 },
  research: { surface: 'RESEARCH_MEDIA', kinds: null,                        maxCount: 20 },
  qna:      { surface: 'QNA_ATTACHMENT', kinds: null,                        maxCount: 1 },
}

export function capFor(context, file) {
  const ctx = UPLOAD_CONTEXTS[context] || UPLOAD_CONTEXTS.chat
  const kind = kindOf(file)
  if (kind === 'IMAGE' && ctx.imageCap) return ctx.imageCap
  if (kind === 'VIDEO') return getVideoMaxBytes()
  return KIND_CAPS[kind]
}

/**
 * Client-side fail-fast: split picked files into accepted + rejected-with-reason.
 * Every rule here is re-checked authoritatively server-side.
 */
export function validateFiles(files, context) {
  const ctx = UPLOAD_CONTEXTS[context] || UPLOAD_CONTEXTS.chat
  const ok = []
  const errors = []
  for (const file of Array.from(files || [])) {
    const kind = kindOf(file)
    const ext = extOf(file.name)
    if (ext && BLOCKED_EXTENSIONS.has(ext)) {
      errors.push({ file, reason: `.${ext} files are not allowed` })
      continue
    }
    if (ctx.kinds && !ctx.kinds.includes(kind)) {
      errors.push({ file, reason: `Only ${ctx.kinds.join('/').toLowerCase()} allowed here` })
      continue
    }
    const cap = capFor(context, file)
    if (file.size > cap) {
      /* A video over the 30 MiB rule gets the contract sentence in the reader's language (and `code`, so a composer can
         show the trim guidance); every other kind keeps the plain size line. */
      errors.push(kind === 'VIDEO'
        ? { file, code: 'VIDEO_TOO_LARGE', reason: videoTooLargeText(currentVideoLang(), cap) }
        : { file, reason: `Too large — limit is ${fmtBytes(cap)}` })
      continue
    }
    ok.push(file)
  }
  return { ok, errors }
}
