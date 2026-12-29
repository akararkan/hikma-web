/* =========================================================
   Publish runners (Create-flow brief §5, backend docs/create/CREATE_FLOW.md) — the part that actually talks to the API.

   Two strategies behind one contract (see manager.js):
     · SERVER JOBS  — when the server has /api/v1/publish-jobs: create the job (Idempotency-Key), upload each item with the
                      existing upload flows (presigned / chunked), attach it to its position, then follow the job's own
                      state (PROCESSING → MODERATION_PENDING → PUBLISHED) which the server derives from the real pipelines.
     · LEGACY       — every other server: the existing create endpoints (multipart post/story, by-id photos), exactly what
                      the old composer did, with real progress and cancel.

   Dependencies are injected so both paths are unit-tested with fakes (tests/publishRunner.test.js).
   Progress honesty: a multipart POST can only confirm its bytes when the response arrives, so the bar is capped at 98 %
   of the bytes until then; chunked uploads confirm whole acknowledged chunks.
   ========================================================= */
import { mapServerState, errorFromServerJob } from './serverMap.js'
import { STREAM_END, STREAM_WAIT_MS } from './jobStream.js'

const UPLOAD_CAP = 0.98
export const WATCH_SCHEDULE_S = [3, 6, 12, 20, 30]
export const WATCH_MAX_MS = 10 * 60 * 1000
export const FOLLOW_POLL_MS = 2500
export const FOLLOW_MAX_MS = 5 * 60 * 1000

const abortError = () => Object.assign(new Error('Aborted'), { name: 'AbortError' })
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) { reject(abortError()); return }
  const t = setTimeout(resolve, ms)
  signal?.addEventListener?.('abort', () => { clearTimeout(t); reject(abortError()) }, { once: true })
})

/** Assign `fraction` of the total bytes (capped at 98 %) to the items in upload order. */
export function confirmByFraction(items, fraction, ctx, cap = UPLOAD_CAP) {
  const total = items.reduce((a, i) => a + (i.bytesTotal || 0), 0)
  let left = Math.floor(Math.max(0, Math.min(1, fraction)) * cap * total)
  for (const it of items) {
    const give = Math.min(it.bytesTotal || 0, left)
    ctx.confirm(it.id, give)
    left -= give
  }
}

const isImageItem = (it) => it.mediaKind === 'IMAGE'
export const surfaceFor = (kind) => (kind === 'STORY' ? 'STORY' : kind === 'AVATAR' ? 'AVATAR' : kind === 'COVER' ? 'PROFILE_COVER' : 'POST_MEDIA')

/** The body for POST /api/v1/publish-jobs from a persisted job payload. */
export function serverJobBody(job) {
  const p = job.payload || {}
  const items = (p.items || []).map(i => ({
    mediaKind: i.mediaKind, bytesTotal: job.items[i.position]?.bytesTotal ?? 0, width: i.width ?? null, height: i.height ?? null,
    ...(i.durationMs ? { durationMs: i.durationMs } : {}), contentHash: job.items[i.position]?.hash || null,
    fitMode: i.fitMode || 'FIT', focal: i.focal || { x: 0.5, y: 0.5 }, altText: i.altText || null,
  }))
  const body = { kind: job.kind, items, autoStart: true, draftId: p.draftId || null }
  if (p.layout?.mode || p.layout?.frameMode) body.layout = { ...(p.layout.mode ? { mode: p.layout.mode } : {}), frameMode: p.layout.frameMode || 'FIRST' }
  if (job.kind === 'POST' || job.kind === 'REEL') {
    body.post = {
      postType: p.postType || (job.kind === 'REEL' ? 'REEL' : items.length ? 'EMBEDDED' : 'TEXT'), visibility: p.visibility || 'PUBLIC', text: p.text || '',
      ...(p.soundId ? { soundId: p.soundId } : {}),
      allowDownload: !!p.settings?.allowDownload, commentsOff: !!p.settings?.commentsOff, hideLikeCount: !!p.settings?.hideLikeCount,
    }
  } else if (job.kind === 'STORY') {
    body.story = { storyType: p.storyType || (items.length ? (items[0].mediaKind === 'VIDEO' ? 'VIDEO' : 'IMAGE') : 'TEXT'), visibility: p.visibility || 'PUBLIC', textContent: p.storyType === 'TEXT' ? (p.text || '') : (p.text || null), lifetimeHours: p.lifetimeHours || 24, fitMode: p.items?.[0]?.fitMode || 'FIT' }
  }
  return body
}

export function createRunner(deps) {
  const { api, publishJobs, media, uploadChunked, chunkThreshold, publishByImageIds, optDeps, openStream = null, emit = () => {}, isHeld = () => false, me = () => null, now = () => Date.now() } = deps

  /* ---------------------------------------------------------------- legacy path */
  async function runLegacy(job, ctx) {
    const p = job.payload || {}
    const files = job.items.map(it => ctx.files.get(it.id))
    ctx.setState('UPLOADING')
    const onProgress = (f) => confirmByFraction(job.items, f, ctx)
    const headers = { 'Idempotency-Key': job.idempotencyKey }
    let created

    if (p.target === 'STORY') {
      if (!files.length) {
        created = await api.stories.create({ storyType: 'TEXT', visibility: p.visibility, textContent: p.text })
      } else {
        const byId = isImageItem(job.items[0]) && !files[0]?.type?.includes('gif')
          ? await publishByImageIds([files[0]], ids => api.stories.create({ storyType: 'IMAGE', visibility: p.visibility, textContent: p.text || null, mediaId: ids[0] }), optDeps, { onProgress, signal: ctx.signal })
          : { fallback: true }
        if (byId.fallback) {
          const fd = new FormData()
          fd.append('storyType', p.storyType === 'VIDEO' ? 'VIDEO' : 'IMAGE')
          fd.append('visibility', p.visibility || 'PUBLIC')
          if (p.text) fd.append('textContent', p.text)
          fd.append('media', files[0])
          created = await deps.uploadStory(fd, { onProgress, signal: ctx.signal, headers })
        } else created = byId.created
      }
      // A poll sticker rides on the story once it exists — best effort, like the old composer (a failed sticker never sinks the story).
      const storyId = created?.storyId ?? created?.id ?? null
      if (p.poll && storyId && api.stories.attachPoll) await api.stories.attachPoll(storyId, p.poll).catch(() => {})
      emit('ika:story-created', created)
      return { targetId: created?.storyId ?? created?.id ?? null, held: isHeld(created), created }
    }

    // POST / REEL
    const photosOnly = p.target === 'POST' && files.length > 0 && files.every((f, i) => isImageItem(job.items[i]))
    const byId = photosOnly
      ? await publishByImageIds(files, ids => api.posts.create({
          postType: 'EMBEDDED', visibility: p.visibility, textContent: p.text || null, mediaIds: ids, mediaUrls: [], mediaTypes: [],
        }), optDeps, { onProgress, signal: ctx.signal })
      : { fallback: true }
    if (byId.fallback) {
      const fd = new FormData()
      fd.append('postType', p.postType || (p.target === 'REEL' ? 'REEL' : 'EMBEDDED'))
      fd.append('visibility', p.visibility || 'PUBLIC')
      if (p.text) fd.append('textContent', p.text)
      if (p.soundId) fd.append('soundId', p.soundId)
      if (p.settings?.commentsOff) fd.append('commentsOff', 'true')
      if (p.settings?.hideLikeCount) fd.append('hideLikeCount', 'true')
      if (p.settings?.allowDownload) fd.append('allowDownload', 'true')
      files.forEach(f => fd.append('files', f))
      created = await api.posts.createMultipart(fd, { onProgress, signal: ctx.signal, headers })
    } else created = byId.created
    emit('ika:post-created', created)
    return { targetId: created?.id ?? null, held: isHeld(created), created }
  }

  /* ---------------------------------------------------------------- server-job path */
  async function uploadItem(job, it, ctx) {
    const file = ctx.files.get(it.id)
    const big = file.size >= chunkThreshold
    if (big) {
      const r = await uploadChunked(file, {
        surface: surfaceFor(job.kind), signal: ctx.signal, session: it.uploadId || null,
        onSession: (id) => ctx.saveItem(it.id, { uploadId: id }),
        onConfirm: (bytes) => ctx.confirm(it.id, bytes),
        keepSession: () => ctx.abortReason() !== 'cancel',
      })
      return { mediaId: r.assetId }
    }
    const r = await media.upload(file, { type: it.mediaKind === 'VIDEO' ? 'VIDEO' : 'IMAGE', signal: ctx.signal, onProgress: (f) => ctx.confirm(it.id, Math.floor(f * UPLOAD_CAP * (it.bytesTotal || file.size))) })
    return r?.optimized ? { imageId: r.mediaId } : { mediaId: r.mediaId }
  }

  async function followServerJob(job, ctx) {
    const started = now()
    /* Live updates over SSE while the stream is healthy; the poll below is the complete fallback (no EventSource, mock
       mode, a stream that went down). One authoritative GET always opens the loop and backs every quiet stretch. */
    const stream = openStream ? openStream(job.serverId, { signal: ctx.signal }) : null
    try {
      let sj = await publishJobs.get(job.serverId, { signal: ctx.signal })
      for (;;) {
        const m = mapServerState(sj)
        if (m.kind === 'processing' && job.state !== 'PROCESSING') ctx.setState('PROCESSING')
        if (m.kind === 'published') return { targetId: m.targetId, held: false }
        if (m.kind === 'held') return { targetId: m.targetId, held: true }
        if (m.kind === 'rejected') throw errorFromServerJob({ code: 'MODERATION_NOT_APPROVED' })
        if (m.kind === 'failed') throw errorFromServerJob(m)
        if (m.kind === 'cancelled') throw abortError()
        if (now() - started > FOLLOW_MAX_MS) return { targetId: sj.targetId || null, held: true }   // still working server-side: keep watching as "under review"
        if (stream && stream.healthy()) {
          const next = await stream.nextJob(STREAM_WAIT_MS, ctx.signal)
          if (ctx.signal?.aborted) throw abortError()
          sj = next && next !== STREAM_END ? next : await publishJobs.get(job.serverId, { signal: ctx.signal })
        } else {
          await sleep(FOLLOW_POLL_MS, ctx.signal)
          sj = await publishJobs.get(job.serverId, { signal: ctx.signal })
        }
      }
    } finally { stream?.close() }
  }

  async function runServer(job, ctx) {
    const p = job.payload || {}
    if (!job.serverId) {
      const created = await publishJobs.create(serverJobBody(job), job.idempotencyKey, { signal: ctx.signal })
      ctx.patchJob({ serverId: created.id })
      job.serverId = created.id
    }
    ctx.setState('UPLOADING')
    await publishJobs.phase(job.serverId, { phase: 'UPLOADING', progressPct: 0 }).catch(() => {})
    for (const it of job.items) {
      if (it.attached) { ctx.confirm(it.id, it.bytesTotal); continue }
      try {
        const slot = await uploadItem(job, it, ctx)
        await publishJobs.attach(job.serverId, it.position, { ...slot, bytesTotal: it.bytesTotal || null, contentHash: it.hash || null, width: p.items?.[it.position]?.width ?? null, height: p.items?.[it.position]?.height ?? null })
        ctx.saveItem(it.id, { attached: true, mediaId: slot.mediaId || slot.imageId || null })
        ctx.confirm(it.id, it.bytesTotal)
      } catch (e) {
        if (e?.code === 'VIDEO_TOO_LARGE' || e?.status === 413) publishJobs.phase(job.serverId, { failCode: 'VIDEO_TOO_LARGE', itemPosition: it.position }).catch(() => {})
        throw e
      }
    }
    return followServerJob(job, ctx)
  }

  return {
    async run(job, ctx) {
      const useServer = await publishJobs.available()
      return useServer ? runServer(job, ctx) : runLegacy(job, ctx)
    },

    /** Follow a held item until it is approved or refused (silent hold, so this polls on a back-off). */
    async watch(job, { signal, onVerdict }) {
      const started = now()
      let i = 0
      try {
        for (;;) {
          await sleep(WATCH_SCHEDULE_S[Math.min(i, WATCH_SCHEDULE_S.length - 1)] * 1000, signal)
          i += 1
          if (now() - started > WATCH_MAX_MS) return
          const verdict = await checkVerdict(job).catch(() => null)
          if (verdict) { onVerdict(verdict); return }
        }
      } catch (e) { if (e?.name !== 'AbortError') throw e }
    },
  }

  async function checkVerdict(job) {
    if (job.serverId && (await publishJobs.available())) {
      const m = mapServerState(await publishJobs.get(job.serverId))
      if (m.kind === 'published') return 'APPROVED'
      if (m.kind === 'rejected') return 'REJECTED'
      return null
    }
    if (!job.targetId) return null
    if (job.kind === 'STORY') {
      const id = me()
      if (!id) return null
      const rows = await api.stories.byAuthor(id)
      const row = (rows || []).find(r => String(r.storyId ?? r.id) === String(job.targetId))
      if (!row) return 'REJECTED'
      return isHeld(row) ? null : 'APPROVED'
    }
    try {
      const post = await api.posts.get(job.targetId)
      return isHeld(post) ? null : 'APPROVED'
    } catch (e) {
      return e?.status === 404 ? 'REJECTED' : null
    }
  }
}
