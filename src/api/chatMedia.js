/* =========================================================
   Chat media, location and preferences — client for
   /api/v1/chat/* (backend docs/chat/CHAT_MEDIA_LOCATION.md).

   Upload flow (§4.1): declare → chunked PUT (resumable) → complete → wait for READY → send the message with
   `media: [{ attachmentId }]`. A receiver never sees a file before READY; the server takes every detail of a
   referenced attachment from its own record.

   Everything here throws the project's ApiError (`.code`, `.status`, `.details`). A switched-off feature answers
   404 CHAT_FEATURE_DISABLED — `isFeatureOff(e)` lets callers fall back to the legacy multipart path.
   ========================================================= */
import { http } from './http.js'
import { attachmentKindOf, isFinalState, pollDelayMs } from '../lib/chatMedia.js'

const CHUNK_RETRIES = 4

/** AttachmentView → the shape the UI uses (ids stay strings, waveform stays base64 — decode where it is drawn). */
export function attachmentFrom(v) {
  if (!v) return null
  return {
    id: v.id, conversationId: v.conversationId, kind: v.kind, state: v.state,
    fileName: v.fileName || '', mime: v.mime || '', bytes: v.sizeBytes ?? 0,
    durationMs: v.durationMs ?? null, waveform: v.waveform || null, noSound: !!v.noSound,
    width: v.width ?? null, height: v.height ?? null, blurhash: v.blurhash || null,
    failCode: v.failCode || null, downloadOnly: !!v.downloadOnly,
    createdAt: v.createdAt || null, readyAt: v.readyAt || null,
  }
}

/** LiveLocationView → UI shape. `position` is null once the share ended. */
export function liveFrom(v) {
  if (!v) return null
  const pos = v.position
  return {
    sessionId: v.sessionId, messageId: v.messageId != null ? String(v.messageId) : null,
    conversationId: v.conversationId, userId: v.userId, state: v.state || 'ACTIVE',
    active: (v.state || 'ACTIVE') === 'ACTIVE',
    startedAt: v.startedAt || null, endsAt: v.endsAt || null, approximate: !!v.approximate,
    position: pos ? {
      latitude: pos.latitude, longitude: pos.longitude, accuracyMeters: pos.accuracyMeters ?? null,
      updatedAt: pos.updatedAt || null, freshness: pos.freshness || 'FRESH',
    } : null,
  }
}

/** Chat preference document → UI shape (`autodownload` always has every type × network). */
export function prefsFrom(v) {
  const ad = v?.autodownload || {}
  const cell = (t, d) => ({ wifi: ad?.[t]?.wifi ?? d.wifi, mobile: ad?.[t]?.mobile ?? d.mobile })
  return {
    readReceiptsEnabled: v?.readReceiptsEnabled !== false,
    lastSeenVisible: v?.lastSeenVisible !== false,
    typingIndicatorsEnabled: v?.typingIndicatorsEnabled !== false,
    whoCanAddMe: v?.whoCanAddMe || 'FRIENDS',
    blurUnknownMedia: v?.blurUnknownMedia !== false,
    linkPreviews: v?.linkPreviews !== false,
    voiceSpeed: Number(v?.voiceSpeed) || 1,
    autodownload: {
      photos: cell('photos', { wifi: true, mobile: true }),
      voice: cell('voice', { wifi: true, mobile: true }),
      video: cell('video', { wifi: true, mobile: false }),
      document: cell('document', { wifi: true, mobile: false }),
    },
  }
}

export const isFeatureOff = (e) => e?.status === 404 && (e?.code === 'CHAT_FEATURE_DISABLED' || e?.details?.feature)

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms)
  signal?.addEventListener?.('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')) }, { once: true })
})

/* attachment id → resolver, so an `attachment.ready` / `attachment.updated` event wakes the waiter before the next poll. */
const waiters = new Map()

export const chatMedia = {
  /* ---------- primitives ---------- */
  declare(body, opts)  { return http.post('/api/v1/chat/uploads', body, opts) },
  complete(id, opts)   { return http.post(`/api/v1/chat/uploads/${id}/complete`, undefined, opts) },
  retry(id)            { return http.post(`/api/v1/chat/uploads/${id}/retry`) },
  /** Cancel / discard before it is sent (204; also cancels the chunk session). */
  cancel(id)           { return http.del(`/api/v1/chat/uploads/${id}`) },
  async get(id)        { return attachmentFrom(await http.get(`/api/v1/chat/attachments/${id}`)) },
  /** Short-lived signed download URL → { url, expiresAt, downloadOnly, fileName, mime }. 404/410 per the error table. */
  url(id)              { return http.get(`/api/v1/chat/attachments/${id}/url`) },
  /** Fresh URL for a message's media ref, by storage key (use on a 403 from a signed media URL). */
  urlForKey(conversationId, key) {
    return http.get(`/api/v1/chat/conversations/${conversationId}/attachments/url`, { key })
  },
  /** A listener finished playing a voice message (204 always; the sender hears `voice.heard` only if both allow it). */
  heard(id)            { return http.post(`/api/v1/chat/attachments/${id}/heard`).catch(() => {}) },
  /** View-once (backend §15.2): the recipient opens it ONCE → { url (lives 60 s), expiresAt, kind, mime, durationMs,
   *  waveform, width, height }. 410 VIEW_ONCE_ALREADY_OPENED / VIEW_ONCE_EXPIRED, 403 VIEW_ONCE_SENDER, 404 when no
   *  longer a member. Never cache the URL or offer to save it. */
  viewOnceOpen(id)     { return http.post(`/api/v1/chat/attachments/${id}/view-once/open`, {}) },

  /** Feed an `attachment.ready` / `attachment.updated` event in; wakes whoever is waiting on that id. */
  onAttachmentEvent(view) {
    const a = attachmentFrom(view)
    if (a && waiters.has(a.id)) waiters.get(a.id)(a)
  },

  /* ---------- the whole upload ---------- */
  /**
   * Upload ONE file through the resumable pipeline and wait until it is READY.
   * @param {File|Blob} file
   * @param {{conversationId:string, kind?:string, voice?:boolean, durationMs?:number, signal?:AbortSignal,
   *          onProgress?:(f:number)=>void, onState?:(s:string)=>void}} o
   * @returns {Promise<ReturnType<typeof attachmentFrom>>} the READY attachment (throws on FAILED / BLOCKED / abort)
   */
  async upload(file, { conversationId, kind, voice = false, durationMs, signal, onProgress, onState } = {}) {
    const k = kind || attachmentKindOf(file, { voice })
    const d = await chatMedia.declare({
      conversationId, kind: k, fileName: file.name || 'file', mime: file.type || null,
      sizeBytes: file.size, durationMs: durationMs ?? null,
    }, { signal })
    const attachmentId = d.attachmentId
    onState?.('UPLOADING')
    try {
      await chatMedia.putChunks(file, d, { signal, onProgress })
      onState?.('PROCESSING')
      let view = attachmentFrom(await chatMedia.complete(attachmentId, { signal }))
      if (!isFinalState(view.state)) view = await chatMedia.waitFinal(attachmentId, { signal, onState })
      if (view.state !== 'READY') {
        const err = new Error(view.failCode || view.state)
        err.code = view.failCode || view.state
        err.state = view.state
        err.attachmentId = attachmentId
        throw err
      }
      onState?.('READY')
      return view
    } catch (e) {
      // A cancel (or any failure before the message was sent) must not leave a half-upload behind.
      if (e?.name === 'AbortError') chatMedia.cancel(attachmentId).catch(() => {})
      if (e && !e.attachmentId) e.attachmentId = attachmentId
      throw e
    }
  },

  /** PUT every chunk, resuming from what the server already has after a network drop. */
  async putChunks(file, decl, { signal, onProgress } = {}) {
    const { sessionId, chunkBytes, totalChunks } = decl
    let done = new Set()
    for (let attempt = 0; ; attempt++) {
      try {
        for (let i = 0; i < totalChunks; i++) {
          if (done.has(i)) continue
          const start = i * chunkBytes
          const blob = file.slice(start, Math.min(start + chunkBytes, file.size))
          await http.putRaw(`/api/v1/uploads/sessions/${sessionId}/chunks/${i}`, blob, {
            signal, onProgress: (p) => onProgress?.((start + p * blob.size) / file.size),
          })
          done.add(i)
          onProgress?.(Math.min(1, (start + blob.size) / file.size))
        }
        return
      } catch (e) {
        // A deliberate cancel, or a verdict from the server (413, 403 …), is final; a dropped connection resumes.
        if (e?.name === 'AbortError' || e?.status || attempt >= CHUNK_RETRIES) throw e
        await sleep(Math.min(8000, 800 * 2 ** attempt), signal)
        const status = await http.get(`/api/v1/uploads/sessions/${sessionId}`, undefined, { signal }).catch(() => null)
        done = new Set(status?.receivedChunks || [])
      }
    }
  },

  /** Wait for READY / FAILED / BLOCKED — woken by the stream event, backed by a poll. */
  async waitFinal(id, { signal, onState, maxMs = 5 * 60_000 } = {}) {
    const started = Date.now()
    let woken = null
    const gate = new Promise(res => { waiters.set(id, (a) => { woken = a; res() }) })
    try {
      for (let i = 0; Date.now() - started < maxMs; i++) {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
        if (woken && isFinalState(woken.state)) return woken
        const v = await chatMedia.get(id)
        onState?.(v.state)
        if (isFinalState(v.state)) return v
        await Promise.race([sleep(pollDelayMs(i), signal), gate.then(() => {})])
        if (woken && isFinalState(woken.state)) return woken
      }
      const err = new Error('PROCESSING_TIMEOUT')
      err.code = 'PROCESSING_TIMEOUT'
      throw err
    } finally { waiters.delete(id) }
  },

  /**
   * Upload several files for ONE message: at most two at a time, aggregate progress, and if any one fails the ones
   * already uploaded are cancelled so no orphan is left behind. Resolves to the READY attachments in the SAME order.
   */
  async uploadAll(files, { conversationId, voice = false, durationMs, signal, onProgress, onItem } = {}) {
    const list = Array.from(files)
    const total = list.reduce((s, f) => s + (f.size || 0), 0) || 1
    const sent = list.map(() => 0)
    const out = new Array(list.length)
    let next = 0
    const created = []
    const run = async () => {
      while (next < list.length) {
        const i = next++
        try {
          out[i] = await chatMedia.upload(list[i], {
            conversationId, voice, durationMs, signal,
            onProgress: (p) => { sent[i] = p * (list[i].size || 0); onProgress?.(sent.reduce((a, b) => a + b, 0) / total) },
            onState: (s) => onItem?.(i, s),
          })
          created.push(out[i].id)
        } catch (e) {
          if (e?.attachmentId) created.push(e.attachmentId)
          throw e
        }
      }
    }
    try {
      await Promise.all([run(), run()].slice(0, Math.min(2, list.length)))
    } catch (e) {
      await Promise.allSettled(created.map(id => chatMedia.cancel(id)))
      throw e
    }
    return out
  },

  /* ---------- messages that are not uploads ---------- */
  /** Send a static pin. { clientNonce, latitude, longitude, accuracyMeters?, approximate?, mocked?, name?, address?, caption? } */
  sendLocation(conversationId, body) { return http.post(`/api/v1/chat/conversations/${conversationId}/locations`, body) },

  /* ---------- live location ---------- */
  live: {
    async start(conversationId, body)   { return liveFrom(await http.post(`/api/v1/chat/conversations/${conversationId}/live-locations`, body)) },
    /** → { accepted, reason?, retryAfterSeconds?, endsAt, poorAccuracy? } (a dropped jump is accepted:false, not an error) */
    update(sessionId, body)             { return http.put(`/api/v1/chat/live-locations/${sessionId}`, body) },
    async extend(sessionId, seconds)    { return liveFrom(await http.post(`/api/v1/chat/live-locations/${sessionId}/extend`, { durationSeconds: seconds })) },
    stop(sessionId)                     { return http.del(`/api/v1/chat/live-locations/${sessionId}`) },
    stopAll()                           { return http.post('/api/v1/chat/live-locations/stop-all') },
    permissionLost()                    { return http.post('/api/v1/chat/live-locations/permission-lost') },
    async active()                      { return ((await http.get('/api/v1/chat/live-locations/active')) || []).map(liveFrom) },
    /** The viewer calls this when the map opens and again every ~30 s while it stays open (registers them as a watcher). */
    async get(sessionId)                { return liveFrom(await http.get(`/api/v1/chat/live-locations/${sessionId}`)) },
  },

  /* ---------- link previews ---------- */
  /** → { url, title, description, imageUrl, siteName } | null (204 = nothing to show). */
  async linkPreview(conversationId, url, opts) {
    try { return (await http.post('/api/v1/chat/link-preview', { conversationId, url }, opts)) || null }
    catch (e) { if (e?.status === 204 || e?.status === 429 || e?.status === 404) return null; throw e }
  },

  /* ---------- preferences ---------- */
  prefs: {
    async get()       { return prefsFrom(await http.get('/api/v1/chat/settings')) },
    async update(p)   { return prefsFrom(await http.put('/api/v1/chat/settings', p || {})) },
  },
}

export default chatMedia
