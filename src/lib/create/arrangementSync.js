/* =========================================================
   Save a published post's arrangement — the web's copy of what the mobile composer does after it creates a post
   (nibras-mobile ComposeScreen: `api.posts.editLayout(created.id, { mode, frameMode, arrangement, items })`).

   The publish-job API only takes `layout.mode` + `layout.frameMode`, and the legacy create endpoints take no layout at
   all, so the Columns / Rows choice is sent with PATCH /api/v1/posts/{id}/layout once the job has a post id. Best
   effort, once per job: the post is already published, so a failure only means the feed draws the server's default
   arrangement. Dependencies are injected (tests/createArrangement.test.js).
   ========================================================= */
import { layoutPatchBody } from './arrangement.js'

const DONE_KEY = (userId) => `ika:create:arranged:v1:${userId || 'anon'}`
const KEEP = 60
const READY = new Set(['PUBLISHED', 'MODERATION_PENDING'])

function readDone(kv, key) {
  try { const v = JSON.parse(kv?.getItem(key) || '[]'); return Array.isArray(v) ? v.map(String) : [] } catch { return [] }
}

/**
 * @param manager  the JobManager (`subscribe`, `list`)
 * @param patch    (postId, body) → Promise<raw post | void>
 * @param onSaved  (rawPost, job) — called after a successful save
 * @returns stop()
 */
export function startArrangementSync({ manager, patch, kv = null, userId = null, onSaved = () => {} }) {
  const key = DONE_KEY(userId)
  const done = new Set(readDone(kv, key))
  const busy = new Set()
  const mark = (id) => {
    done.add(id)
    try { kv?.setItem(key, JSON.stringify([...done].slice(-KEEP))) } catch { /* best effort */ }
  }
  const scan = () => {
    for (const job of manager.list()) {
      if (job.kind !== 'POST' || !READY.has(job.state) || job.targetId == null) continue
      if (done.has(job.id) || busy.has(job.id)) continue
      const body = layoutPatchBody(job.payload, { viaServerJob: !!job.serverId })
      if (!body) { mark(job.id); continue }
      busy.add(job.id)
      Promise.resolve()
        .then(() => patch(String(job.targetId), body))
        .then((post) => { if (post) onSaved(post, job) })
        .catch(() => { /* the post keeps the server's default arrangement */ })
        .finally(() => { busy.delete(job.id); mark(job.id) })
    }
  }
  const stop = manager.subscribe(scan)
  scan()
  return stop
}
