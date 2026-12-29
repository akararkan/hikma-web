/* =========================================================
   The app-wide publisher: ONE JobManager + ONE DraftStore per signed-in account, wired to the real API.

   `publisherFor(userId)` is idempotent (same user → same instance), loads the persisted queue (so a reload resumes), and
   listens to the browser's online/offline events. `releasePublisher()` is for sign-out: queues and drafts are kept per
   account on this device, never uploaded under a different user (edge cases §8.17–8.18).
   ========================================================= */
import { createJobManager } from './manager.js'
import { createRunner } from './runner.js'
import { safeLocalKv, idbBlobs } from './store.js'
import { createDraftStore } from '../create/draftStore.js'
import { createAnalytics } from '../create/analytics.js'
import { api } from '../../api/index.js'
import { http } from '../../api/http.js'
import { publishJobs } from '../../api/publishJobs.js'
import { openJobStream } from './jobStream.js'
import { API_BASE, session } from '../../api/config.js'
import { mockEnabled } from '../../mock/flag.js'
import { CHUNK_THRESHOLD, uploadChunked } from '../../api/uploads.js'
import { media as mediaApi } from '../../api/media.js'
import { publishByImageIds } from '../optimizedPublish.js'
import { isHeld } from '../moderation.js'
import { canNotify, notify } from '../desktopNotify.js'
import { uiLang } from '../uiLang.js'
import { createText } from '../createStrings.js'
import { kindName, stateText } from './jobText.js'

let current = null
const kv = safeLocalKv()
let blobs = null
const getBlobs = () => (blobs ||= idbBlobs())

const emit = (name, detail) => { try { window.dispatchEvent(new CustomEvent(name, { detail })) } catch { /* no window */ } }

const OPT_DEPS = {
  capabilities: () => mediaApi.capabilities(),
  upload: (file, opts) => mediaApi.upload(file, opts),
  imageStatus: id => mediaApi.imageStatus(id),
}

export const analytics = createAnalytics({
  send: (events) => publishJobs.analytics(events),
  available: () => publishJobs.available(),
})

if (typeof window !== 'undefined') {
  window.addEventListener('ika:sheet-event', (e) => { const { type, ...props } = e.detail || {}; if (type) analytics.track(type, props) })
}

function build(userId) {
  const runner = createRunner({
    api, publishJobs, media: mediaApi, uploadChunked, chunkThreshold: CHUNK_THRESHOLD, publishByImageIds, optDeps: OPT_DEPS,
    openStream: (id, o) => openJobStream(id, { apiBase: API_BASE, getToken: () => session.getToken(), disabled: mockEnabled(), ...o }),
    emit, isHeld, me: () => userId,
    uploadStory: (fd, opts) => http.uploadX('/api/v1/stories', fd, opts),
  })
  const manager = createJobManager({
    userId, kv, blobs: getBlobs(), runner,
    isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
    onEvent: (name, props) => analytics.track(name, props),
    serverSync: {
      cancel: (job) => { if (job.serverId) publishJobs.cancel(job.serverId).catch(() => {}) },
    },
  })
  const drafts = createDraftStore({
    kv, blobs: getBlobs(), userId,
    remote: {
      put: async (id, kind, rec) => { if (await publishJobs.available()) return publishJobs.putDraft(id, kind, rec) },
      del: async (id) => { if (await publishJobs.available()) return publishJobs.deleteDraft(id) },
    },
  })
  // Finished while the tab is in the background → one OS notification (only when the user already granted permission).
  const seen = new Map()
  const stopNotify = manager.subscribe(() => {
    for (const j of manager.list()) {
      const prev = seen.get(j.id); seen.set(j.id, j.state)
      if (!prev || prev === j.state) continue
      if (!['PUBLISHED', 'FAILED_FINAL', 'REJECTED'].includes(j.state)) continue
      if (typeof document === 'undefined' || document.visibilityState === 'visible' || !canNotify()) continue
      const t = (k, v) => createText(k, uiLang(), v)
      notify({ title: kindName(t, j), body: stateText(t, j), tag: 'publish-' + j.id, deepLink: j.state === 'PUBLISHED' ? '/' : '/create/uploads' })
    }
  })
  const onOnline = () => manager.setOnline(true)
  const onOffline = () => manager.setOnline(false)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  manager.load()
  return {
    userId, manager, drafts,
    dispose() { stopNotify(); window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); manager.dispose() },
  }
}

export function publisherFor(userId) {
  if (!userId) return null
  if (current?.userId === userId) return current
  current?.dispose()
  current = build(userId)
  return current
}

export const currentPublisher = () => current

/** Sign-out: stop working on this account's queue (it stays on disk for the next time this account signs in here). */
export function releasePublisher() { current?.dispose(); current = null }
