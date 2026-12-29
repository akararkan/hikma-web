/* =========================================================
   Trim to fit — keep the first part of a video that is over the 30 MiB limit (Create-flow brief §5.6, §8.10).

   HONESTY FIRST. A browser cannot cut a video without re-encoding it: this plays the clip through a MediaRecorder, so
     · it runs in REAL TIME (keeping 40 s takes about 40 s), and the page must stay open;
     · it is a RE-ENCODE (a high bitrate is used, but it is not lossless — the server then makes its own quality-gated
       encode from it);
     · the browser chooses the container (MP4 in Safari and recent Chromium, WebM in Firefox / older Chromium).
   So it is offered ONLY when (a) the browser can capture a <video> and record it, and (b) after the cut the result passes
   a self-check IN THE USER'S OWN BROWSER: it loads, it has a finite duration close to what was kept, and it fits the
   limit. When either gate fails the caller shows the old guidance (trim in your device editor) — nothing half-working is
   ever handed to the upload.

   The pure parts (planning, mime choice, the self-check verdict) are unit-tested; trimVideo() is the only DOM work.
   ========================================================= */

/** MIME types to try, best first (MP4 keeps audio/video that every player and the server's ffprobe read). */
export const TRIM_MIMES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
]

/** Which mime to record with, or null. `isTypeSupported` is injectable for tests. */
export function pickTrimMime(isTypeSupported = (t) => (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(t))) {
  for (const m of TRIM_MIMES) { try { if (isTypeSupported(m)) return m } catch { /* try next */ } }
  return null
}

/** Can this browser even attempt a trim? `{ ok, mime, reason }`. */
export function trimSupport(env = {}) {
  const hasRecorder = env.MediaRecorder !== undefined ? !!env.MediaRecorder : typeof MediaRecorder !== 'undefined'
  const hasCapture = env.captureStream !== undefined ? !!env.captureStream
    : typeof HTMLMediaElement !== 'undefined' && (!!HTMLMediaElement.prototype.captureStream || !!HTMLMediaElement.prototype.mozCaptureStream)
  const hasAudioCtx = env.audioContext !== undefined ? !!env.audioContext : typeof AudioContext !== 'undefined' || typeof webkitAudioContext !== 'undefined'
  if (!hasRecorder) return { ok: false, reason: 'NO_RECORDER' }
  if (!hasCapture) return { ok: false, reason: 'NO_CAPTURE' }
  if (!hasAudioCtx) return { ok: false, reason: 'NO_AUDIO_CONTEXT' }
  const mime = pickTrimMime(env.isTypeSupported)
  return mime ? { ok: true, mime } : { ok: false, reason: 'NO_MIME' }
}

/**
 * How much of the clip fits. Estimated size = (video + audio bitrate) × seconds; aim for 90 % of the limit because a
 * MediaRecorder's rate control is loose. `bitrateBps` is the video rate to record at (default: the source's average
 * rate, clamped to a sane band, so the cut has about the quality of the original).
 */
export function planTrim({ durationMs, bytes, maxBytes, audioBps = 128_000, minVideoBps = 1_500_000, maxVideoBps = 8_000_000, headroom = 0.9 } = {}) {
  if (!durationMs || !bytes || !maxBytes || durationMs <= 0) return { ok: false, reason: 'UNKNOWN_LENGTH' }
  const sourceBps = (bytes * 8) / (durationMs / 1000)
  const videoBps = Math.round(Math.min(maxVideoBps, Math.max(minVideoBps, sourceBps - audioBps)))
  const totalBps = videoBps + audioBps
  const keepMs = Math.floor(((maxBytes * headroom * 8) / totalBps) * 1000)
  if (keepMs < 3000) return { ok: false, reason: 'TOO_SHORT', keepMs }
  return { ok: true, keepMs: Math.min(durationMs, keepMs), videoBps, audioBps, estimatedBytes: Math.round((totalBps * Math.min(durationMs, keepMs)) / 8000) }
}

/** The self-check verdict on the recorded result (pure: the DOM fills in the measured numbers). */
export function judgeTrim({ size, maxBytes, durationSec, keptMs, tolerance = 0.2 }) {
  if (!size) return { ok: false, reason: 'EMPTY' }
  if (size > maxBytes) return { ok: false, reason: 'TOO_BIG' }
  if (!Number.isFinite(durationSec) || durationSec <= 0) return { ok: false, reason: 'NO_DURATION' }
  const keep = keptMs / 1000
  if (Math.abs(durationSec - keep) > Math.max(1.5, keep * tolerance)) return { ok: false, reason: 'WRONG_LENGTH' }
  return { ok: true }
}

const err = (code, message) => Object.assign(new Error(message || code), { code })

/** MediaRecorder output (esp. WebM) often reports Infinity until the end is sought to; this forces the real value. */
export function readDuration(blob) {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    const url = URL.createObjectURL(blob)
    const done = (d) => { v.onloadedmetadata = v.onerror = v.ontimeupdate = null; v.removeAttribute('src'); v.load?.(); URL.revokeObjectURL(url); resolve(d) }
    v.preload = 'metadata'
    v.muted = true
    v.onerror = () => done(NaN)
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration) && v.duration > 0) { done(v.duration); return }
      v.ontimeupdate = () => { if (Number.isFinite(v.duration) && v.duration > 0) done(v.duration) }
      v.currentTime = 1e9                         // seek past the end → the browser learns the real duration
    }
    v.src = url
    setTimeout(() => done(NaN), 15000)
  })
}

/**
 * Record `keepMs` of `file` starting at `startMs`. Resolves with `{ file, durationMs, mime }` (a new File) or rejects with
 * `.code` in NO_SUPPORT | TOO_SHORT | RECORDER | EMPTY | TOO_BIG | NO_DURATION | WRONG_LENGTH | ABORTED.
 */
export async function trimVideo(file, { maxBytes, startMs = 0, keepMs, videoBps, audioBps = 128_000, onProgress, signal } = {}) {
  const support = trimSupport()
  if (!support.ok) throw err('NO_SUPPORT', support.reason)
  if (!keepMs || keepMs < 1000) throw err('TOO_SHORT')
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  const Ctx = window.AudioContext || window.webkitAudioContext
  let actx = null
  let recorder = null
  const cleanup = () => {
    try { recorder?.state !== 'inactive' && recorder?.stop() } catch { /* already stopped */ }
    try { video.pause() } catch { /* noop */ }
    video.removeAttribute('src'); video.load?.(); URL.revokeObjectURL(url)
    try { actx?.close() } catch { /* noop */ }
  }
  try {
    await new Promise((res, rej) => { video.onloadedmetadata = res; video.onerror = () => rej(err('RECORDER', 'cannot read the video')) })
    if (signal?.aborted) throw err('ABORTED')
    const endMs = Math.min(startMs + keepMs, Math.floor(video.duration * 1000))
    const realKeep = endMs - startMs
    video.currentTime = startMs / 1000
    await new Promise((res) => { video.onseeked = res })

    /* Video from captureStream(); audio through the Web Audio graph (NOT connected to the speakers), so the person
       hears nothing while it records and the audio track is reliable across browsers. */
    const cap = video.captureStream ? video.captureStream() : video.mozCaptureStream()
    const tracks = [...cap.getVideoTracks()]
    actx = new Ctx()
    const src = actx.createMediaElementSource(video)
    const dest = actx.createMediaStreamDestination()
    src.connect(dest)
    tracks.push(...dest.stream.getAudioTracks())
    const stream = new MediaStream(tracks)

    const chunks = []
    recorder = new MediaRecorder(stream, { mimeType: support.mime, videoBitsPerSecond: videoBps || 4_000_000, audioBitsPerSecond: audioBps })
    recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data) }
    const stopped = new Promise((res, rej) => { recorder.onstop = res; recorder.onerror = (e) => rej(err('RECORDER', e?.error?.message)) })
    recorder.start(1000)
    await actx.resume?.()
    await video.play()

    await new Promise((resolve, reject) => {
      const tick = setInterval(() => {
        if (signal?.aborted) { clearInterval(tick); reject(err('ABORTED')); return }
        const t = video.currentTime * 1000
        onProgress?.(Math.max(0, Math.min(1, (t - startMs) / realKeep)))
        if (t >= endMs || video.ended) { clearInterval(tick); resolve() }
      }, 200)
    })
    video.pause()
    recorder.stop()
    await stopped
    const blob = new Blob(chunks, { type: support.mime.split(';')[0] })
    const durationSec = await readDuration(blob)
    const verdict = judgeTrim({ size: blob.size, maxBytes, durationSec, keptMs: realKeep })
    if (!verdict.ok) throw err(verdict.reason)
    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm'
    const base = (file.name || 'video').replace(/\.[^.]+$/, '')
    onProgress?.(1)
    return { file: new File([blob], `${base}-trimmed.${ext}`, { type: blob.type }), durationMs: Math.round(durationSec * 1000), mime: blob.type }
  } finally { cleanup() }
}
