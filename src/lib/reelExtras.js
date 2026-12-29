/* =========================================================
   Reels viewer — v2 extras, pure logic (backend docs/feed/REELS_VIEWER.md "v2 extras"):
   picture-in-picture, Data saver source, collections, download polling, remix input checks, recorder format.
   No React and no HTTP here, so every rule is unit-tested (tests/reelExtras.test.js).
   ========================================================= */

/* ---------------------------------------------------------
   Picture-in-picture
   --------------------------------------------------------- */

/**
 * Which picture-in-picture API this video can use: 'standard' (requestPictureInPicture), 'webkit' (Safari's
 * presentation mode) or null. A photo reel's stand-in clock is not a <video> and gets null.
 */
export function pipSupport(video, doc = globalThis.document) {
  if (!video || typeof video !== 'object') return null
  if (video.disablePictureInPicture) return null
  if (typeof video.requestPictureInPicture === 'function' && doc && doc.pictureInPictureEnabled !== false) return 'standard'
  if (typeof video.webkitSetPresentationMode === 'function'
    && (typeof video.webkitSupportsPresentationMode !== 'function' || video.webkitSupportsPresentationMode('picture-in-picture'))) return 'webkit'
  return null
}

/** True while THIS video (or, with no video, any video) is floating in picture-in-picture. */
export function isPipActive(video, doc = globalThis.document) {
  if (doc && doc.pictureInPictureElement) return video ? doc.pictureInPictureElement === video : true
  return !!(video && video.webkitPresentationMode === 'picture-in-picture')
}

/** Enter or leave picture-in-picture. Resolves the new state (true = floating); rejects when the browser refuses. */
export async function togglePip(video, doc = globalThis.document) {
  const kind = pipSupport(video, doc)
  if (isPipActive(video, doc)) {
    if (doc && doc.pictureInPictureElement && typeof doc.exitPictureInPicture === 'function') await doc.exitPictureInPicture()
    else if (video && typeof video.webkitSetPresentationMode === 'function') video.webkitSetPresentationMode('inline')
    return false
  }
  if (kind === 'standard') { await video.requestPictureInPicture(); return true }
  if (kind === 'webkit') { video.webkitSetPresentationMode('picture-in-picture'); return true }
  throw Object.assign(new Error('Picture-in-picture is not supported'), { code: 'PIP_UNSUPPORTED' })
}

/* ---------------------------------------------------------
   Data saver
   --------------------------------------------------------- */

/**
 * The URL a player should load. In Data saver mode the server's `media.dataSaverUrl` (the ≤480p variant playlist) is
 * used when present — that is the only lever Safari's native HLS has; hls.js is also capped to its lowest level.
 * Without the field (older server, legacy video) the normal url stays.
 */
export function playbackUrl(reel, quality) {
  const m0 = reel?.media?.[0]
  if (!m0 || m0.type !== 'VIDEO') return null
  if (quality === 'saver' && m0.dataSaverUrl) return m0.dataSaverUrl
  return m0.url || null
}

/** The lowest rendition (by rung) of a reel, or null. */
export function lowestRendition(renditions) {
  if (!Array.isArray(renditions) || !renditions.length) return null
  return [...renditions].filter(r => r && (r.hlsUrl || r.mp4Url)).sort((a, b) => (a.rung || 0) - (b.rung || 0))[0] || null
}

/* ---------------------------------------------------------
   Collections
   --------------------------------------------------------- */

export const COLLECTION_NAME_MAX = 64

/** Clean a collection name the reader typed; '' when unusable (empty, control characters only, …). */
export function cleanCollectionName(raw) {
  let s = ''
  for (const ch of String(raw ?? '').normalize('NFC')) {
    const cp = ch.codePointAt(0)
    if (cp < 0x20 || cp === 0x7f) continue                                   // control characters
    if ((cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069)) continue // bidi overrides / isolates
    if (cp === 0x200b || cp === 0x200d || cp === 0xfeff) continue            // zero-width tricks (ZWNJ stays)
    s += ch
  }
  s = s.replace(/\s+/g, ' ').trim()
  return Array.from(s).slice(0, COLLECTION_NAME_MAX).join('').trim()
}

/** Collection list from GET /me/collections → [{ name, count, coverUrl }], default bucket (name null) first. */
export function normalizeCollections(list) {
  const rows = (Array.isArray(list) ? list : []).filter(Boolean).map(c => ({
    name: c.name == null || c.name === '' ? null : String(c.name),
    count: typeof c.count === 'number' ? c.count : null,
    coverUrl: c.coverUrl || null,
    updatedAt: c.updatedAt || null,
  }))
  const seen = new Set()
  const out = []
  for (const r of rows) {
    const k = r.name == null ? '#default' : 'n:' + r.name.toLocaleLowerCase('und')
    if (seen.has(k)) continue
    seen.add(k)
    out.push(r)
  }
  out.sort((a, b) => (a.name == null ? -1 : b.name == null ? 1 : 0))
  return out
}

/** Collection names derived from saved posts (the fallback when /me/collections is not deployed). */
export function collectionsFromSaved(posts) {
  const names = new Set()
  for (const p of Array.isArray(posts) ? posts : []) {
    const n = p?.savedCollectionName
    if (n && n !== 'Default') names.add(n)
  }
  return [{ name: null, count: null, coverUrl: null, updatedAt: null }, ...[...names].map(name => ({ name, count: null, coverUrl: null, updatedAt: null }))]
}

/* ---------------------------------------------------------
   Download
   --------------------------------------------------------- */

export const DOWNLOAD_MAX_POLLS = 40

/** Wait before poll number `attempt` (0-based): 1 s, 1.5 s, 2 s … capped at 5 s. */
export const downloadPollDelay = (attempt) => Math.min(5000, 1000 + Math.max(0, attempt) * 500)

/**
 * Read the download job answer → { state: 'pending'|'ready'|'failed'|'none', url, expiresAt, error }.
 * Statuses (FINAL contract §C): NONE | PENDING | READY | FAILED, with `error` DOWNLOAD_FAILED | DOWNLOAD_TOO_LARGE.
 * The READY url is a 10-minute presigned link.
 */
export function downloadState(r) {
  const s = String(r?.status || '').toUpperCase()
  if (s === 'READY' && r?.url) return { state: 'ready', url: r.url, expiresAt: r.expiresAt || null, error: null }
  if (s === 'FAILED' || s === 'ERROR') return { state: 'failed', url: null, expiresAt: null, error: r?.error || 'DOWNLOAD_FAILED' }
  if (s === 'NONE') return { state: 'none', url: null, expiresAt: null, error: null }
  return { state: 'pending', url: null, expiresAt: null, error: null }
}

/** True while a presigned download URL is still usable (with a 30 s safety margin). */
export function downloadUrlFresh(expiresAt, now = Date.now()) {
  const t = Date.parse(expiresAt || '')
  return !Number.isFinite(t) || t - now > 30_000
}

/** A safe file name for the downloaded clip: nibras-<handle>-<id8>.mp4 (ASCII only). */
export function downloadFileName(reel) {
  const h = String(reel?._author?.handle || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30)
  const id = String(reel?.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'reel'
  return `nibras-${h ? h + '-' : ''}${id}.mp4`
}

/* ---------------------------------------------------------
   Remix
   --------------------------------------------------------- */

export const REMIX_AUDIO = ['ORIGINAL', 'MINE', 'BOTH']

/** Why a picked file cannot be used for a remix, or null: 'type' | 'size' | 'empty'. */
export function remixFileProblem(file, { maxBytes } = {}) {
  if (!file || typeof file.size !== 'number') return 'empty'
  if (file.size === 0) return 'empty'
  const t = String(file.type || '')
  if (t && !t.startsWith('video/')) return 'type'
  if (!t && !/\.(mp4|mov|m4v|webm|mkv)$/i.test(String(file.name || ''))) return 'type'
  if (maxBytes && file.size > maxBytes) return 'size'
  return null
}

/**
 * The MediaRecorder format to record a remix in: MP4/H.264 where the browser can (Safari, recent Chrome), else WebM.
 * The server re-encodes either way. `isTypeSupported` is MediaRecorder.isTypeSupported (injected for tests).
 */
export function pickRecorderMime(isTypeSupported) {
  const order = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ]
  if (typeof isTypeSupported !== 'function') return ''
  for (const m of order) { try { if (isTypeSupported(m)) return m } catch { /* keep looking */ } }
  return ''
}

/** File extension for a recorder mime. */
export const recorderExt = (mime) => (String(mime).startsWith('video/mp4') ? 'mp4' : 'webm')

/**
 * The URL the remix preview plays the ORIGINAL from: a light progressive MP4 when the reel has one (instant, no HLS
 * setup), else the lowest HLS rung, else the reel's own url. null for a photo reel.
 */
export function remixSourceUrl(reel) {
  const m0 = reel?.media?.[0]
  if (!m0 || m0.type !== 'VIDEO') return null
  const rs = Array.isArray(m0.renditions) ? [...m0.renditions].sort((a, b) => (a.rung || 0) - (b.rung || 0)) : []
  const mp4 = rs.find(r => r.mp4Url && (r.rung || 0) <= 720)?.mp4Url || m0.mp4 || rs.find(r => r.mp4Url)?.mp4Url
  return mp4 || lowestRendition(rs)?.hlsUrl || m0.dataSaverUrl || m0.url || null
}

/**
 * Keep the original in step with the reader's clip: returns the time to seek the original to, or null when they are
 * close enough (≤ 0.25 s) — so the preview does not stutter from constant seeking. Past the original's end it holds.
 */
export function syncTarget(mine, orig, origDuration) {
  if (!Number.isFinite(mine)) return null
  const target = Number.isFinite(origDuration) && origDuration > 0 ? Math.min(mine, Math.max(0, origDuration - 0.05)) : mine
  if (Number.isFinite(orig) && Math.abs(orig - target) <= 0.25) return null
  return target
}

/** Remix job answer → 'processing' | 'ready' | 'failed'. */
export function remixState(r) {
  const s = String(r?.status || '').toUpperCase()
  if (s === 'READY' && r?.reelId) return 'ready'
  if (s === 'FAILED') return 'failed'
  return 'processing'
}

/** Camera/mic permission problem → message key ('cameraDenied' | 'cameraMissing' | 'cameraBusy' | 'cameraFailed'). */
export function cameraErrorKey(e) {
  const n = e?.name || ''
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'cameraDenied'
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'cameraMissing'
  if (n === 'NotReadableError' || n === 'AbortError') return 'cameraBusy'
  return 'cameraFailed'
}

/* ---------------------------------------------------------
   QR
   --------------------------------------------------------- */

/** QR render options: Oxford Blue on white (never yellow), quiet zone 2, error correction M. */
export const QR_OPTIONS = Object.freeze({ errorCorrectionLevel: 'M', margin: 2, width: 280, color: { dark: '#002147', light: '#ffffff' } })
