/* =========================================================
   JobManager — the client PublishJob queue (Create-flow brief §5). No React, no DOM, everything injected → unit-tested
   (tests/publishManager.test.js) with a fake runner, fake clock and in-memory storage.

   One source of truth for "what the user is adding": a persistent local queue (metadata in kv, bytes in a blob store),
   optionally mirrored on the server (lib/publish/serverSync.js). It never blocks: `enqueue()` returns at once and the
   work runs here. It never lies: percentages come from CONFIRMED bytes (progress.js), a failed phase never shrinks the
   bar, and nothing is "published" before the runner says so (a held post becomes MODERATION_PENDING, not PUBLISHED).

   Runner contract:  async run(job, ctx) → { targetId?, held?, created? }   (throws on failure)
     ctx.signal            AbortSignal (cancel / pause / offline all abort through it)
     ctx.files             Map itemId → File|Blob (restored from the blob store after a reload)
     ctx.setState(state)   PREPARING | COMPRESSING | UPLOADING | PROCESSING
     ctx.progress(fraction, itemId?)   0..1 of the CURRENT phase
     ctx.confirm(itemId, bytes)        bytes the server has ACKNOWLEDGED for that item (monotonic)
     ctx.saveItem(itemId, patch)       persist per-item facts (uploadId, hash, blobKey …) for a later resume
   Optional runner.watch(job, { signal, onVerdict }) follows a held item until it is approved or refused.
   ========================================================= */
import { canTransition, isActive, isTerminal } from './states.js'
import { overallPercent, jobMediaKind, shouldAnnounce, uploadFraction } from './progress.js'
import { createEta, formatEta } from './eta.js'
import { backoffMs, shouldGiveUp, BACKOFF } from './backoff.js'
import { classifyError } from './errors.js'
import { jobsKey, readList, writeList } from './store.js'

const PERSIST_EVERY_MS = 500
const EMIT_EVERY_MS = 100
/** A finished job stays in the list this long (then it is pruned on the next load). */
export const KEEP_FINISHED_MS = 24 * 3600 * 1000

const RUNNING = new Set(['PREPARING', 'COMPRESSING', 'UPLOADING', 'PROCESSING'])
/** Where a paused / reloaded job picks up. PROCESSING is server-side work, so the client re-enters at UPLOADING (every
 *  byte is already confirmed, the runner skips straight to the create call). */
const resumeTarget = (job) => (job.resumeState === 'PROCESSING' ? 'UPLOADING' : RUNNING.has(job.resumeState) ? job.resumeState : 'PREPARING')

export function createJobManager({
  userId,
  kv,
  blobs,
  runner,
  now = () => Date.now(),
  timers = { set: (f, ms) => setTimeout(f, ms), clear: (t) => clearTimeout(t) },
  isOnline = () => true,
  uuid = () => (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`),
  rnd = Math.random,
  backoff = BACKOFF,
  onEvent = () => {},
  serverSync = null,
}) {
  const jobs = new Map()          // id → job record (the source of truth in memory)
  const files = new Map()         // jobId → Map(itemId → File) held in memory for the running session
  const controllers = new Map()   // jobId → { ctrl, reason }
  const etas = new Map()          // jobId → eta
  const retryTimers = new Map()   // jobId → timer
  const listeners = new Set()
  const announced = new Map()     // jobId → { state, percent } last announced snapshot
  const log = { illegal: [] }
  let running = null              // job id being worked on (concurrency 1)
  let pumping = false
  let snapshot = []
  let emitTimer = null
  let persistTimer = null
  let lastPersist = 0
  let online = isOnline()
  let loaded = false

  const key = jobsKey(userId)

  /* ------------------------------------------------------------------ persistence */
  const serializable = (j) => ({ ...j })
  const persistNow = () => {
    lastPersist = now()
    if (persistTimer) { timers.clear(persistTimer); persistTimer = null }
    writeList(kv, key, [...jobs.values()].map(serializable))
  }
  const persistSoon = () => {
    if (now() - lastPersist >= PERSIST_EVERY_MS) { persistNow(); return }
    if (!persistTimer) persistTimer = timers.set(() => { persistTimer = null; persistNow() }, PERSIST_EVERY_MS)
  }

  /* ------------------------------------------------------------------ change notification */
  const rebuild = () => {
    snapshot = [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt).map(j => ({ ...j, items: j.items.map(i => ({ ...i })) }))
  }
  const emitNow = () => {
    if (emitTimer) { timers.clear(emitTimer); emitTimer = null }
    rebuild()
    for (const fn of [...listeners]) { try { fn(snapshot) } catch { /* a bad listener must not stop the queue */ } }
  }
  const emitSoon = () => {
    if (emitTimer) return
    emitTimer = timers.set(() => { emitTimer = null; emitNow() }, EMIT_EVERY_MS)
  }

  /* ------------------------------------------------------------------ transitions */
  function transition(job, to, patch = {}) {
    if (job.state === to) { Object.assign(job, patch, { updatedAt: now() }); return true }
    if (!canTransition(job.state, to)) {
      log.illegal.push({ id: job.id, from: job.state, to, at: now() })
      if (typeof console !== 'undefined' && globalThis.__IKA_DEV__) console.warn(`[publish] illegal transition ${job.state} → ${to}`)
      return false
    }
    const from = job.state
    job.state = to
    Object.assign(job, patch, { updatedAt: now() })
    if (RUNNING.has(to)) job.resumeState = to
    if (isTerminal(to) || to === 'FAILED_FINAL') job.finishedAt = now()
    onEvent('publish_job_state', { from, state: to, durationMs: job.startedAt ? now() - job.startedAt : 0 })
    if (to === 'FAILED_RETRYABLE' || to === 'FAILED_FINAL' || to === 'REJECTED') onEvent('publish_job_failed', { code: job.failCode })
    persistNow()
    emitNow()
    return true
  }

  const updatePercent = (job, phaseFraction) => {
    job.phaseFraction = phaseFraction ?? job.phaseFraction ?? 0
    job.percent = overallPercent({ state: job.state, items: job.items, phaseFraction: job.phaseFraction, prev: job.percent || 0 })
    job.updatedAt = now()
    persistSoon()
    emitSoon()
  }

  /* ------------------------------------------------------------------ the work */
  async function filesFor(job) {
    let map = files.get(job.id)
    if (!map) { map = new Map(); files.set(job.id, map) }
    for (const it of job.items) {
      if (map.has(it.id)) continue
      if (it.blobKey && blobs) {
        const b = await blobs.get(it.blobKey)
        if (b) { map.set(it.id, b); continue }
      }
      it.missing = true     // the bytes are gone (storage cleared): the job cannot upload this item
    }
    return map
  }

  /** PREPARING step 1: copy the bytes into the blob store so a closed tab or a reload resumes with the same files. */
  async function persistFiles(job) {
    if (!blobs) return
    const map = files.get(job.id)
    for (const it of job.items) {
      if (it.blobKey || !map?.has(it.id)) continue
      const bk = `${job.id}:${it.id}`
      try { await blobs.put(bk, map.get(it.id)); it.blobKey = bk } catch { /* storage full: this session still uploads from memory */ }
    }
    persistNow()
  }

  async function runJob(job) {
    const ctrl = new AbortController()
    controllers.set(job.id, { ctrl, reason: null })
    if (!job.startedAt) job.startedAt = now()
    if (!etas.has(job.id)) etas.set(job.id, createEta({ now }))
    const eta = etas.get(job.id)
    await persistFiles(job)
    const fileMap = await filesFor(job)
    if (job.items.some(i => i.missing)) {
      controllers.delete(job.id)
      job.failCode = 'FILES_MISSING'
      job.messageKey = 'jobErrGeneric'
      transition(job, 'FAILED_FINAL')
      return
    }
    const ctx = {
      signal: ctrl.signal,
      files: fileMap,
      setState: (state) => {
        if (job.state !== state) transition(job, state, { phaseFraction: 0 })
        updatePercent(job, 0)
      },
      progress: (fraction) => updatePercent(job, fraction),
      confirm: (itemId, bytes) => {
        const it = job.items.find(i => i.id === itemId)
        if (!it) return
        it.bytesConfirmed = Math.max(it.bytesConfirmed || 0, Math.min(it.bytesTotal || bytes, bytes))   // monotonic
        const total = job.items.reduce((a, i) => a + (i.bytesTotal || 0), 0)
        const done = job.items.reduce((a, i) => a + (i.bytesConfirmed || 0), 0)
        job.etaSeconds = eta.update(done, total)
        updatePercent(job, uploadFraction(job.items))
      },
      saveItem: (itemId, patch) => {
        const it = job.items.find(i => i.id === itemId)
        if (it) { Object.assign(it, patch); persistSoon() }
      },
      attempt: job.attempt,
      /** Why the current abort happened: 'cancel' | 'user' | 'offline' | 'dispose' | null. */
      abortReason: () => controllers.get(job.id)?.reason || null,
      /** Patch the job record itself (e.g. the server job id) and persist it. */
      patchJob: (patch) => { Object.assign(job, patch); persistSoon() },
    }
    try {
      if (!RUNNING.has(job.state)) transition(job, resumeTarget(job))
      const result = await runner.run(job, ctx)
      controllers.delete(job.id)
      job.targetId = result?.targetId ?? job.targetId ?? null
      // Finishing from an early phase (a runner that never reported UPLOADING) still walks the legal path.
      if (job.state === 'PREPARING' || job.state === 'COMPRESSING') transition(job, 'UPLOADING')
      job.items.forEach(i => { i.bytesConfirmed = i.bytesTotal || i.bytesConfirmed })
      if (result?.held) {
        job.held = true
        transition(job, 'MODERATION_PENDING', { phaseFraction: 1 })
        updatePercent(job, 1)
        watchHeld(job)
      } else {
        finishPublished(job)
      }
    } catch (e) {
      const c = controllers.get(job.id)
      controllers.delete(job.id)
      handleFailure(job, e, c?.reason)
    }
  }

  function finishPublished(job) {
    job.percent = 100
    job.etaSeconds = null
    transition(job, 'PUBLISHED', { phaseFraction: 1 })
    cleanupBlobs(job)
  }

  function watchHeld(job) {
    if (!runner.watch) return
    const ctrl = new AbortController()
    controllers.set(job.id, { ctrl, reason: null })
    Promise.resolve(runner.watch(job, {
      signal: ctrl.signal,
      onVerdict: (v) => {
        controllers.delete(job.id)
        if (v === 'APPROVED') finishPublished(job)
        else if (v === 'REJECTED') { job.failCode = job.failCode || 'CONTENT_REJECTED'; job.messageKey = 'jobErrRejected'; transition(job, 'REJECTED'); cleanupBlobs(job) }
      },
    })).catch(() => { controllers.delete(job.id) })
  }

  function handleFailure(job, e, reason) {
    // A deliberate stop (user pause / cancel / going offline) arrives as an abort — its reason decides the state.
    if (e?.name === 'AbortError' || reason) {
      if (reason === 'cancel') { transition(job, 'CANCELLED'); cleanupBlobs(job); return }
      if (reason === 'user') { transition(job, 'PAUSED', { pausedReason: 'USER' }); return }
      if (reason === 'offline') { transition(job, 'PAUSED', { pausedReason: 'NETWORK' }); return }
      if (reason === 'dispose') return
    }
    const c = classifyError(e, { online })
    job.failCode = c.code
    job.messageKey = c.messageKey
    job.errorText = e?.message || null
    if (c.state === 'REJECTED') { transition(job, 'REJECTED'); cleanupBlobs(job); return }
    if (c.state === 'CANCELLED') { transition(job, 'CANCELLED'); return }
    if (c.state === 'PAUSED') { transition(job, 'PAUSED', { pausedReason: c.waitNetwork ? 'NETWORK' : c.authNeeded ? 'AUTH' : 'OTHER' }); return }
    if (c.state === 'FAILED_FINAL') { transition(job, 'FAILED_FINAL'); return }
    // Retryable: back off automatically up to the attempt cap, then hand the choice to the user.
    if (!shouldGiveUp(job.attempt, backoff)) {
      const wait = c.retryAfterSeconds ? c.retryAfterSeconds * 1000 : backoffMs(job.attempt, backoff, rnd)
      job.attempt += 1
      job.retryAt = now() + wait
      persistNow(); emitNow()
      const t = timers.set(() => { retryTimers.delete(job.id); job.retryAt = null; if (jobs.has(job.id) && !isTerminal(job.state)) { pumpSoon() } }, wait)
      retryTimers.set(job.id, t)
      // Stay visibly "working": the label is the phase it was in; the bar does not move.
      running = null
      queueMicrotask(pump)
      return
    }
    transition(job, 'FAILED_RETRYABLE')
  }

  async function cleanupBlobs(job) {
    files.delete(job.id)
    etas.delete(job.id)
    if (!blobs) return
    for (const it of job.items) { if (it.blobKey) { try { await blobs.delete(it.blobKey) } catch { /* ignore */ } } }
  }

  /* ------------------------------------------------------------------ scheduling */
  const pumpSoon = () => queueMicrotask(pump)
  async function pump() {
    if (pumping) return
    pumping = true
    try {
      while (running == null) {
        if (!online) break
        const next = [...jobs.values()]
          .filter(j => RUNNING.has(j.state) && !retryTimers.has(j.id) && !controllers.has(j.id))
          .sort((a, b) => a.createdAt - b.createdAt)[0]
        if (!next) break
        running = next.id
        try { await runJob(next) } finally { if (running === next.id) running = null }
      }
    } finally { pumping = false }
  }

  /* ------------------------------------------------------------------ public API */
  const api = {
    /** Load persisted jobs and resume whatever was in flight (after a reload / app kill). */
    async load() {
      if (loaded) return
      loaded = true
      const saved = readList(kv, key)
      for (const j of saved) {
        if (j.finishedAt && now() - j.finishedAt > KEEP_FINISHED_MS) continue
        jobs.set(j.id, j)
      }
      for (const j of jobs.values()) {
        if (RUNNING.has(j.state)) {
          // The tab died mid-flight: it resumes from what the server had acknowledged.
          j.resumeState = j.state
          j.state = 'PAUSED'
          j.pausedReason = 'RELOAD'
          transition(j, resumeTarget(j), { pausedReason: null })
        } else if (j.state === 'PAUSED' && j.pausedReason === 'NETWORK' && online) {
          transition(j, resumeTarget(j), { pausedReason: null })
        } else if (j.state === 'MODERATION_PENDING') {
          watchHeld(j)
        }
      }
      emitNow()
      pumpSoon()
    },

    /**
     * Queue something to publish. Returns the job at once (the user is back in the app immediately).
     * Duplicate protection: the same idempotency key returns the existing job instead of a second one.
     */
    enqueue({ kind, idempotencyKey, payload = {}, files: fileList = [], mediaKinds = [] }) {
      const dupKey = idempotencyKey || uuid()
      for (const j of jobs.values()) {
        if (j.idempotencyKey === dupKey && j.state !== 'CANCELLED') return j
      }
      const id = uuid()
      const fm = new Map()
      const items = fileList.map((f, i) => {
        const itemId = uuid()
        fm.set(itemId, f)
        const mk = mediaKinds[i] || (String(f.type || '').startsWith('video') ? 'VIDEO' : 'IMAGE')
        return { id: itemId, position: i, name: f.name || `item-${i + 1}`, type: f.type || '', mediaKind: mk, bytesTotal: f.size || 0, bytesConfirmed: 0, hash: null, blobKey: null, state: 'PENDING' }
      })
      files.set(id, fm)
      const job = {
        id, userId, kind, state: 'PREPARING', idempotencyKey: dupKey, createdAt: now(), updatedAt: now(), startedAt: null, finishedAt: null,
        percent: 0, phaseFraction: 0, attempt: 0, retryAt: null, failCode: null, messageKey: null, pausedReason: null, resumeState: 'PREPARING',
        targetId: null, held: false, etaSeconds: null, payload, items, mediaKind: jobMediaKind(items),
      }
      jobs.set(id, job)
      persistNow()
      emitNow()
      onEvent('publish_job_created', { kind, items: items.length })
      serverSync?.created?.(job)
      pumpSoon()
      return job
    },

    cancel(id) {
      const job = jobs.get(id)
      if (!job || isTerminal(job.state) || job.state === 'MODERATION_PENDING' || job.state === 'FAILED_FINAL') return false   // already created server-side: cannot be undone here
      const c = controllers.get(id)
      if (retryTimers.has(id)) { timers.clear(retryTimers.get(id)); retryTimers.delete(id) }
      serverSync?.cancel?.(job)
      if (c) { c.reason = 'cancel'; c.ctrl.abort(); return true }
      const ok = transition(job, 'CANCELLED')
      cleanupBlobs(job)
      if (running === id) running = null
      return ok
    },

    pause(id) {
      const job = jobs.get(id)
      if (!job || job.state !== 'UPLOADING') return false
      const c = controllers.get(id)
      if (!c) return false
      c.reason = 'user'; c.ctrl.abort()
      return true
    },

    resume(id) {
      const job = jobs.get(id)
      if (!job || job.state !== 'PAUSED') return false
      job.pausedReason = null
      if (!transition(job, resumeTarget(job))) return false
      pumpSoon()
      return true
    },

    /** The user's own retry: resets the automatic-attempt counter. */
    retry(id) {
      const job = jobs.get(id)
      if (!job || !['FAILED_RETRYABLE', 'FAILED_FINAL'].includes(job.state)) return false
      job.attempt = 0; job.failCode = null; job.messageKey = null
      const to = job.state === 'FAILED_FINAL' ? 'DRAFT' : resumeTarget(job)
      if (to === 'DRAFT') return transition(job, 'DRAFT')
      if (!transition(job, to)) return false
      pumpSoon()
      return true
    },

    remove(id) {
      const job = jobs.get(id)
      if (!job) return false
      if (isActive(job.state) && job.state !== 'PAUSED' && job.state !== 'FAILED_RETRYABLE') return false
      jobs.delete(id)
      cleanupBlobs(job)
      persistNow(); emitNow()
      return true
    },

    clearFinished() {
      for (const j of [...jobs.values()]) if (isTerminal(j.state) || j.state === 'FAILED_FINAL') { jobs.delete(j.id); cleanupBlobs(j) }
      persistNow(); emitNow()
    },

    /** Network came back / went away (navigator.onLine events). */
    setOnline(next) {
      if (next === online) return
      online = next
      if (!online) {
        for (const [id, c] of controllers) { const j = jobs.get(id); if (j && RUNNING.has(j.state)) { c.reason = 'offline'; c.ctrl.abort() } }
        for (const j of jobs.values()) if (j.state === 'FAILED_RETRYABLE' || (RUNNING.has(j.state) && !controllers.has(j.id))) { /* waits in place; pump() stops while offline */ }
      } else {
        for (const j of jobs.values()) {
          if (j.state === 'PAUSED' && j.pausedReason === 'NETWORK') {
            transition(j, resumeTarget(j), { pausedReason: null })
          }
        }
        pumpSoon()
      }
      emitNow()
    },

    /** The File for an item (memory first, then the blob store) — used for thumbnails after a reload. */
    async fileFor(jobId, itemId) {
      const mem = files.get(jobId)?.get(itemId)
      if (mem) return mem
      const it = jobs.get(jobId)?.items.find(i => i.id === itemId)
      return it?.blobKey && blobs ? blobs.get(it.blobKey) : null
    },

    /* ---- reading ---- */
    list: () => snapshot,
    get: (id) => snapshot.find(j => j.id === id) || null,
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    pending: () => [...jobs.values()].filter(j => isActive(j.state) && j.state !== 'MODERATION_PENDING'),
    hasPending: () => [...jobs.values()].some(j => RUNNING.has(j.state) || (j.state === 'PAUSED') || j.state === 'FAILED_RETRYABLE'),
    cancelAll() { for (const j of [...jobs.values()]) if (!isTerminal(j.state) && j.state !== 'FAILED_FINAL') api.cancel(j.id) },
    illegalTransitions: () => log.illegal.slice(),
    /** Test/inspection helpers. */
    _isRunning: () => running,
    /** Whether the announcer should speak for this job now (every 10 % and on state change). */
    shouldAnnounce(job) {
      const next = { state: job.state, percent: job.percent }
      const prev = announced.get(job.id)
      const yes = shouldAnnounce(prev, next)
      if (yes) announced.set(job.id, next)
      return yes
    },
    etaFor: (job) => formatEta(job.etaSeconds),
    dispose() {
      for (const [, c] of controllers) { c.reason = 'dispose'; c.ctrl.abort() }
      for (const t of retryTimers.values()) timers.clear(t)
      retryTimers.clear(); listeners.clear()
      if (emitTimer) timers.clear(emitTimer)
      if (persistTimer) timers.clear(persistTimer)
    },
  }
  return api
}
