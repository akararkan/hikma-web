/* =========================================================
   Media pipeline — /api/v1/media (settings module §20)
   upload-intent → client PUTs bytes STRAIGHT to storage →
   complete → poll status until READY / FAILED_*.

   Wire truths:
   - `X-Media-Tier` header carries the user's tier; any garbage
     resolves to HIGH server-side, so we just pass it through.
   - sha256 is optional but enables dedup: a hit answers with
     presignedPutUrl:null + status READY — nothing to upload.
   - The presigned PUT binds the Content-Type to the intent's
     mime, and it is a FOREIGN origin: never send the app's
     Authorization header there (hence the bare XHR below).
   - complete/delete answer 202 with empty bodies.
   ========================================================= */
import { http } from './http.js'
import { VIDEO_MAX_BYTES, getVideoMaxBytes, setVideoMaxBytes, videoTooLargeText, currentVideoLang } from '../lib/videoLimit.js'

export const MEDIA_STATUS_FAILED = new Set(['FAILED_VALIDATION', 'FAILED_MODERATION', 'FAILED_PROCESSING'])

/** The server's own caps (MediaProperties.Limits), mirrored so the client can
 *  refuse an impossible upload BEFORE reading half a gigabyte into a tab.
 *  The server stays the authority — this is a courtesy, not a contract. */
export const MEDIA_LIMITS = {
  IMAGE: 26_214_400,        // 25 MB
  AUDIO: 26_214_400,
  /* Video: 30 MiB = 31,457,280 bytes (nibras.video.limits.max-upload-bytes). A file of exactly this size is
     accepted; one byte more is refused with 413 VIDEO_TOO_LARGE. Applies to NEW uploads only. Mirrors
     lib/videoLimit.js — the server stays the authority (GET /media/videos/limits). */
  VIDEO: VIDEO_MAX_BYTES,
  FILM: VIDEO_MAX_BYTES,
  VIDEO_CLIP: VIDEO_MAX_BYTES,
}

/** Above this we skip the SHA-256 entirely: the digest needs the whole file in
 *  an ArrayBuffer, and dedup is an optimisation, not a requirement. */
const HASH_MAX_BYTES = 64 * 1024 * 1024

let limitsOnce = null
/* GET /api/v1/media/capabilities (backend docs/media/MEDIA_CAPABILITIES.md) — configuration only; cached for a few
   minutes and re-read on the next app start. A failure answers `null`, which keeps every legacy path. */
const CAPS_TTL_MS = 5 * 60 * 1000
let capsCache = null              // { at, value }
let capsInflight = null
/** Image statuses after which the optimized image is displayable or final. */
/* ImageModel.Status (backend): UPLOADED → VALIDATING → PROCESSING → PARTIAL (FAST lane done, displayable) → READY. */
const IMAGE_DONE = new Set(['PARTIAL', 'READY'])
const IMAGE_FAILED = new Set(['REJECTED', 'FAILED'])

export const media = {
  /* ---- primitives ---- */
  uploadIntent({ mime, sizeBytes, sha256, type = 'IMAGE' }, tier) {
    /* The backend controller is mounted at /api/v1/media/ASSETS — the bare /api/v1/media/upload-intent path this
       client used to call answers 405 (it falls through to the GET /media/{id} mapping). */
    return http.post('/api/v1/media/assets/upload-intent',
      { mime, sizeBytes, sha256: sha256 || undefined, type },
      { headers: tier ? { 'X-Media-Tier': tier } : {} })
  },
  complete(id) { return http.post(`/api/v1/media/assets/${id}/complete`) },     // 202
  status(id) { return http.get(`/api/v1/media/assets/${id}`) },                 // {mediaId,type,status,width,height,durationMs,blurhash,storedBytes,errorMessage,renditions[]}
  remove(id) { return http.del(`/api/v1/media/assets/${id}`) },                 // 202; hard delete, second call 404

  /** Moderation state of an asset (owner or moderator only): { id, status, reason, public, appeal:{status,canAppeal,deadline}, updatedAt }.
   *  status = PENDING_SCAN | SCANNING | APPROVED | REVIEW | REJECTED | SCAN_FAILED. Never carries a score. 403 for anyone else. */
  moderation(id) { return http.get(`/api/v1/media/${id}/status`) },
  /** Contest a restriction (owner). One appeal per decision; the server enforces the window. */
  appeal(id, text) { return http.post(`/api/v1/media/${id}/appeal`, { text }) },

  /* ---- quality-first video pipeline (backend docs/media/VIDEO_COMPRESSION.md) -------------------------------
     Additive. `videoLimits` is what the client should pre-check against ({ enforced, maxBytes, maxDisplay,
     maxDurationSeconds, pipelineMode }); `videoStatus` adds progress / ETA and the renditions of a video
     (PENDING_UPLOAD → UPLOADED → VALIDATING → PLANNING → PROCESSING → PARTIAL → READY, or REJECTED / FAILED).
     PARTIAL means "already playable, better renditions still coming". */
  videoLimits(useCase = 'post') { return http.get('/api/v1/media/videos/limits', { useCase }) },
  videoStatus(id) { return http.get(`/api/v1/media/videos/${id}`) },
  /** Ask once per page load (composers call this on mount); later calls resolve to the cached answer. */
  ensureVideoLimits(useCase = 'post') { return (limitsOnce ??= media.refreshVideoLimits(useCase)) },
  /** Read the server's limit once and let every guard in the app use it. Fails quietly: the constant stays. */
  async refreshVideoLimits(useCase = 'post') {
    try {
      const l = await media.videoLimits(useCase)
      if (l?.enforced !== false && Number(l?.maxBytes) > 0) { setVideoMaxBytes(l.maxBytes) }
      return l
    } catch { return null }
  },

  /** Media capabilities for this user (cached). Never throws: null when unknown. */
  async capabilities({ fresh = false } = {}) {
    if (!fresh && capsCache && Date.now() - capsCache.at < CAPS_TTL_MS) return capsCache.value
    if (!capsInflight) {
      capsInflight = http.get('/api/v1/media/capabilities')
        .then(v => { capsCache = { at: Date.now(), value: v || null }; return capsCache.value })
        .catch(() => { capsCache = { at: Date.now(), value: null }; return null })
        .finally(() => { capsInflight = null })
    }
    return capsInflight
  },

  /* ---- video caption tracks (backend docs/media/VIDEO_COMPRESSION.md "Captions") ----
     Private WebVTT, uploaded by the owner (no speech recognition). The track file needs the viewer's auth, so it is
     fetched as a blob and handed to <track> as an object URL — a bare <track src> would carry no token. */
  async captions(videoId) {
    const rows = await http.get(`/api/v1/media/videos/${videoId}/captions`)
    return (rows || []).map(r => ({ language: r.language, label: r.label || r.language, sizeBytes: r.sizeBytes ?? null }))
  },
  async captionTrackBlob(videoId, lang) {
    const res = await http.download(`/api/v1/media/videos/${videoId}/captions/${encodeURIComponent(lang)}`)
    return res?.blob || null
  },
  /** Owner only. `file` is the .vtt; 400 CAPTION_* explains a refused file, 403 CAPTION_NOT_OWNER. */
  async uploadCaption(videoId, lang, file, label) {
    /* A typed Blob as the body: fetch sends it verbatim with its own Content-Type (`multipart: true` only means
       "don't JSON-encode this and don't set a type" in request()). */
    const body = new Blob([await file.text()], { type: 'text/vtt' })
    return http.put(`/api/v1/media/videos/${videoId}/captions/${encodeURIComponent(lang)}`, body, {
      query: label ? { label } : undefined,
      multipart: true,
    })
  },
  deleteCaption(videoId, lang) { return http.del(`/api/v1/media/videos/${videoId}/captions/${encodeURIComponent(lang)}`) },

  /* ---- optimized image pipeline (presigned upload → PUT → complete; docs/media/IMAGE_OPTIMIZATION.md) ---- */
  imageUploadUrl({ mime, sizeBytes, sha256, surface, fileName }, tier) {
    return http.post('/api/v1/media/images/upload-url',
      { mime, sizeBytes, sha256: sha256 || undefined, surface: surface || undefined, fileName: fileName || undefined },
      { headers: tier ? { 'X-Media-Tier': tier } : {} })
  },
  imageComplete(id) { return http.post(`/api/v1/media/images/${id}/complete`, {}) },   // 202 { id, status }
  imageStatus(id) { return http.get(`/api/v1/media/images/${id}`) },                   // ImageView

  /** SHA-256 hex of a File/Blob via WebCrypto. Returns null when the digest
   *  isn't available (non-secure context) — the hash is optional anyway. */
  async sha256Of(file) {
    try {
      if (!crypto?.subtle?.digest) return null
      const buf = await file.arrayBuffer()
      const hash = await crypto.subtle.digest('SHA-256', buf)
      return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('')
    } catch { return null }
  },

  /** The whole pipeline in one call.
   *  upload(file, { type, tier, onProgress, signal }) → final MediaStatusResponse.
   *  onProgress(fraction 0..1) covers the byte transfer only; after that the
   *  poll loop runs until READY or a FAILED_* status (which rejects with an
   *  Error carrying .status = the failed state). */
  async upload(file, { type = 'IMAGE', tier, onProgress, signal, pollMs = 1200, maxPolls = 150 } = {}) {
    /* Refuse an oversize file up front. Doing this after sha256Of would mean
       buffering the entire 512 MB into the tab just to be told MEDIA_TOO_LARGE. */
    const isVideo = type === 'VIDEO' || type === 'FILM' || type === 'VIDEO_CLIP'
    const cap = isVideo ? getVideoMaxBytes() : MEDIA_LIMITS[type]
    if (cap && file.size > cap) {
      const err = new Error(isVideo
        ? videoTooLargeText(currentVideoLang(), cap)
        : `That file is too large — the limit is ${Math.round(cap / 1024 / 1024)} MB.`)
      err.code = isVideo ? 'VIDEO_TOO_LARGE' : 'MEDIA_TOO_LARGE'
      err.details = { maxBytes: cap, receivedBytes: file.size, i18nKey: isVideo ? 'video.upload.too_large' : undefined }
      throw err
    }
    // Dedup is optional; a huge file skips the digest rather than the upload.
    const sha256 = file.size <= HASH_MAX_BYTES ? await media.sha256Of(file) : null

    /* Optimized image upload — only when the server says this user is inside the ACTIVE rollout. Any failure BEFORE
       the bytes move (capabilities unknown, upload-url refused) falls back to the legacy intent below. */
    if (type === 'IMAGE') {
      const caps = await media.capabilities()
      if (caps?.images?.uploadApi === 'OPTIMIZED') {
        const slot = await media.imageUploadUrl({ mime: file.type || 'application/octet-stream', sizeBytes: file.size, sha256, fileName: file.name }, tier)
          .catch(() => null)
        if (slot?.imageId && slot?.uploadUrl) {
          await putBytes(slot.uploadUrl, file, onProgress, signal, slot.headers)
          return media.finishOptimizedImage(slot.imageId, { signal, pollMs })
        }
      }
    }

    const intent = await media.uploadIntent({ mime: file.type || 'application/octet-stream', sizeBytes: file.size, sha256, type }, tier)

    if (!intent.deduped) {
      await putBytes(intent.presignedPutUrl, file, onProgress, signal)
      await media.complete(intent.mediaId)
    } else onProgress?.(1)

    /* Poll until the worker settles. Deduped assets are READY immediately. */
    let last = null
    for (let i = 0; i < maxPolls; i++) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      last = await media.status(intent.mediaId)
      if (last.status === 'READY') return last
      if (MEDIA_STATUS_FAILED.has(last.status)) {
        const err = new Error(last.errorMessage || `Upload failed (${last.status})`)
        err.status = last.status
        throw err
      }
      await new Promise(r => setTimeout(r, pollMs))
    }
    const err = new Error('Timed out waiting for media processing')
    err.status = last?.status || 'TIMEOUT'
    throw err
  },

  /** complete → a short wait for the FAST lane. The asset is PROCESSING the moment `complete` answers, which posts
   *  already accept, so a slow worker never blocks the composer: after ~12 s the upload returns as PROCESSING. The
   *  return value has the legacy status shape (`mediaId`, `status`, `type`, size) plus `optimized: true`. */
  async finishOptimizedImage(imageId, { signal, pollMs = 1200, maxWaitMs = 12000 } = {}) {
    await media.imageComplete(imageId)
    const started = Date.now()
    let view = null
    while (Date.now() - started < maxWaitMs) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      try { view = await media.imageStatus(imageId) } catch { view = null }
      if (view && IMAGE_FAILED.has(view.status)) {
        const err = new Error(view.errorMessage || `Upload failed (${view.status})`)
        err.status = view.status
        err.code = view.errorCode || undefined
        throw err
      }
      if (view && IMAGE_DONE.has(view.status)) break
      await new Promise(r => setTimeout(r, pollMs))
    }
    return {
      mediaId: imageId, type: 'IMAGE', optimized: true,
      status: view && IMAGE_DONE.has(view.status) ? 'READY' : 'PROCESSING',
      width: view?.width ?? null, height: view?.height ?? null,
      placeholder: view?.placeholder || null, imageStatus: view?.status || 'PROCESSING',
      renditions: [],
    }
  },
}

/* Raw PUT to the presigned URL. XHR (not fetch) purely for upload progress
   events; no credentials, no app headers — the URL itself is the auth. */
function putBytes(url, file, onProgress, signal, signedHeaders) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    /* A presigned slot may dictate its own headers (the optimized image API signs Content-Type); send exactly those. */
    const headers = signedHeaders && Object.keys(signedHeaders).length
      ? signedHeaders : { 'Content-Type': file.type || 'application/octet-stream' }
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
    if (onProgress) xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total) }
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? resolve() : reject(new Error(`Storage PUT failed (${xhr.status})`))
    xhr.onerror = () => reject(new Error('Storage PUT failed (network)'))
    xhr.onabort = () => reject(new DOMException('Aborted', 'AbortError'))
    if (signal) {
      if (signal.aborted) { xhr.abort(); return }
      signal.addEventListener('abort', () => xhr.abort(), { once: true })
    }
    xhr.send(file)
  })
}
