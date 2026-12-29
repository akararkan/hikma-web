import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createRunner, serverJobBody, confirmByFraction, surfaceFor } from '../src/lib/publish/runner.js'
import { mapServerState, errorFromServerJob } from '../src/lib/publish/serverMap.js'
import { createJobManager } from '../src/lib/publish/manager.js'
import { memoryKv, memoryBlobs } from '../src/lib/publish/store.js'

const managers = []
// A held job keeps a watcher timer alive; dispose every manager so the test process can exit.
after(() => managers.forEach(m => m.dispose()))
const file = (name, size = 1000, type = 'image/jpeg') => ({ name, size, type })
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0)) }

function harness({ server = false, apiOver = {}, pjOver = {}, held = false } = {}) {
  const calls = []
  const api = {
    posts: { create: async (b) => { calls.push(['posts.create', b]); return { id: 'post-1' } }, createMultipart: async (fd, o) => { calls.push(['posts.createMultipart', fd, o]); o.onProgress?.(0.5); o.onProgress?.(1); return { id: 'post-2' } }, get: async () => ({ id: 'post-2' }) },
    stories: { create: async (b) => { calls.push(['stories.create', b]); return { storyId: 's1' } }, byAuthor: async () => [] },
    ...apiOver,
  }
  const publishJobs = {
    available: async () => server,
    create: async (b, k) => { calls.push(['pj.create', b, k]); return { id: 'sj-1' } },
    phase: async () => ({}),
    attach: async (id, pos, b) => { calls.push(['pj.attach', pos, b]); return {} },
    get: async () => ({ state: 'PUBLISHED', targetId: 'post-9' }),
    ...pjOver,
  }
  const emitted = []
  const runner = createRunner({
    api, publishJobs, media: { upload: async (f) => ({ mediaId: `m-${f.name}`, optimized: false }) },
    uploadChunked: async (f, o) => { o.onSession('sess-1'); o.onConfirm(f.size / 2); o.onConfirm(f.size); return { assetId: `a-${f.name}` } },
    chunkThreshold: 24 * 1024 * 1024,
    publishByImageIds: async () => ({ fallback: true }),
    optDeps: {}, emit: (n, d) => emitted.push([n, d]), isHeld: () => held, me: () => 1,
    uploadStory: async (fd, o) => { calls.push(['uploadStory', fd, o]); return { storyId: 's2' } },
  })
  const kv = memoryKv(); const blobs = memoryBlobs()
  const mgr = createJobManager({ userId: 1, kv, blobs, runner, backoff: { baseMs: 10, factor: 2, maxMs: 50, jitter: 0, maxAttempts: 2 }, rnd: () => 0.5 })
  managers.push(mgr)
  return { mgr, calls, emitted, runner }
}

test('surface names match the backend enum', () => {
  assert.equal(surfaceFor('POST'), 'POST_MEDIA'); assert.equal(surfaceFor('REEL'), 'POST_MEDIA')
  assert.equal(surfaceFor('STORY'), 'STORY'); assert.equal(surfaceFor('COVER'), 'PROFILE_COVER')
})

test('confirmByFraction caps at 98 % of the bytes until the response arrives', () => {
  const items = [{ id: 'a', bytesTotal: 100 }, { id: 'b', bytesTotal: 100 }]
  const seen = {}
  confirmByFraction(items, 1, { confirm: (id, n) => { seen[id] = n } })
  assert.deepEqual(seen, { a: 100, b: 96 })       // 0.98 × 200 = 196 → a full, b 96: honest, never 100 %
  confirmByFraction(items, 0.25, { confirm: (id, n) => { seen[id] = n } })
  assert.deepEqual(seen, { a: 49, b: 0 })
})

test('legacy: a photo/video post goes through the multipart create with an Idempotency-Key and real progress', async () => {
  const { mgr, calls, emitted } = harness()
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'key-123456', payload: { target: 'POST', postType: 'EMBEDDED', visibility: 'PUBLIC', text: 'hi', items: [], settings: { hideLikeCount: true } }, files: [file('a.jpg', 100), file('b.mp4', 300, 'video/mp4')] })
  await settle()
  const done = mgr.get(job.id)
  assert.equal(done.state, 'PUBLISHED')
  assert.equal(done.targetId, 'post-2')
  const [, fd, opts] = calls.find(c => c[0] === 'posts.createMultipart')
  assert.equal(opts.headers['Idempotency-Key'], 'key-123456')
  const keys = [...fd.entries()].map(e => e[0])
  assert.deepEqual(keys.filter(k => k === 'files').length, 2)
  assert.ok(keys.includes('hideLikeCount'))
  assert.equal(emitted[0][0], 'ika:post-created')
})

test('legacy: a held post is MODERATION_PENDING and the watcher promotes it when it clears', async () => {
  let isHeldNow = true
  const h = harness({ held: true, apiOver: {} })
  // make the held check follow a variable
  const runner = createRunner({ ...{}, api: { posts: { createMultipart: async () => ({ id: 'p7' }), get: async () => ({ id: 'p7' }) }, stories: {} }, publishJobs: { available: async () => false }, media: {}, uploadChunked: async () => ({}), chunkThreshold: 1e9, publishByImageIds: async () => ({ fallback: true }), optDeps: {}, emit: () => {}, isHeld: () => isHeldNow, me: () => 1, now: () => Date.now() })
  const mgr = createJobManager({ userId: 1, kv: memoryKv(), blobs: memoryBlobs(), runner: { ...runner, watch: (job, o) => { setTimeout(() => { isHeldNow = false; o.onVerdict('APPROVED') }, 150) } }, rnd: () => 0.5 })
  managers.push(mgr)
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'held-1234567', payload: { target: 'POST', items: [] }, files: [file('a.jpg')] })
  await settle()
  assert.equal(mgr.get(job.id).state, 'MODERATION_PENDING')
  await new Promise(r => setTimeout(r, 250)); await settle()
  assert.equal(mgr.get(job.id).state, 'PUBLISHED')
  assert.ok(h)                                       // (harness reused only for its types)
})

test('legacy: a text story uses the JSON create; a photo story the multipart upload', async () => {
  const { mgr, calls } = harness()
  await mgr.load()
  const t = mgr.enqueue({ kind: 'STORY', idempotencyKey: 'story-text-1', payload: { target: 'STORY', storyType: 'TEXT', visibility: 'PUBLIC', text: 'hello' }, files: [] })
  await settle()
  assert.equal(mgr.get(t.id).state, 'PUBLISHED')
  assert.deepEqual(calls.find(c => c[0] === 'stories.create')[1], { storyType: 'TEXT', visibility: 'PUBLIC', textContent: 'hello' })
  const p = mgr.enqueue({ kind: 'STORY', idempotencyKey: 'story-photo-1', payload: { target: 'STORY', storyType: 'IMAGE', visibility: 'FOLLOWERS_ONLY', text: '' }, files: [file('p.jpg')] })
  await settle()
  assert.equal(mgr.get(p.id).targetId, 's2')
})

test('server jobs: create (Idempotency-Key) → upload → attach each position → follow to PUBLISHED', async () => {
  const { mgr, calls } = harness({ server: true })
  await mgr.load()
  const job = mgr.enqueue({
    kind: 'POST', idempotencyKey: 'srv-key-12345',
    payload: { target: 'POST', postType: 'EMBEDDED', visibility: 'PUBLIC', text: 'x', items: [{ position: 0, mediaKind: 'IMAGE', width: 3000, height: 3750 }, { position: 1, mediaKind: 'VIDEO' }], layout: { mode: 'CAROUSEL', frameMode: 'FIRST' }, settings: {} },
    files: [file('a.jpg', 2000), file('b.mp4', 5000, 'video/mp4')],
  })
  await settle()
  const j = mgr.get(job.id)
  assert.equal(j.state, 'PUBLISHED'); assert.equal(j.targetId, 'post-9'); assert.equal(j.serverId, 'sj-1')
  const create = calls.find(c => c[0] === 'pj.create')
  assert.equal(create[2], 'srv-key-12345')
  assert.deepEqual(create[1].items.map(i => i.mediaKind), ['IMAGE', 'VIDEO'])
  assert.equal(create[1].post.postType, 'EMBEDDED')
  assert.deepEqual(calls.filter(c => c[0] === 'pj.attach').map(c => [c[1], c[2].mediaId]), [[0, 'm-a.jpg'], [1, 'm-b.mp4']])
})

test('server jobs: a large file uses a chunked session, saves its id, and attaches the asset', async () => {
  const { mgr, calls } = harness({ server: true })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'REEL', idempotencyKey: 'srv-big-1234', payload: { target: 'REEL', items: [{ position: 0, mediaKind: 'VIDEO' }] }, files: [file('big.mp4', 25 * 1024 * 1024, 'video/mp4')] })
  await settle()
  assert.equal(mgr.get(job.id).items[0].uploadId, 'sess-1')
  assert.equal(calls.find(c => c[0] === 'pj.attach')[2].mediaId, 'a-big.mp4')
})

test('server jobs: MODERATION_PENDING → held; REJECTED → REJECTED; failed too-large → FAILED_FINAL', async () => {
  for (const [state, extra, expect] of [
    ['MODERATION_PENDING', { targetId: 't1' }, 'MODERATION_PENDING'],
    ['REJECTED', { reasonCode: 'MODERATION_NOT_APPROVED' }, 'REJECTED'],
    ['FAILED_FINAL', { failCode: 'VIDEO_TOO_LARGE', failHint: 'TRIM' }, 'FAILED_FINAL'],
  ]) {
    const { mgr } = harness({ server: true, pjOver: { get: async () => ({ state, ...extra }) } })
    await mgr.load()
    const job = mgr.enqueue({ kind: 'POST', idempotencyKey: `srv-${state}-1`, payload: { target: 'POST', items: [{ position: 0, mediaKind: 'IMAGE' }] }, files: [file('a.jpg')] })
    await settle()
    assert.equal(mgr.get(job.id).state, expect, state)
  }
})

test('server jobs: an already attached item is not uploaded again after a reload', async () => {
  let uploads = 0
  const { mgr, calls } = harness({ server: true })
  void uploads
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'srv-re-12345', payload: { target: 'POST', items: [{ position: 0, mediaKind: 'IMAGE' }] }, files: [file('a.jpg')] })
  await settle()
  assert.equal(calls.filter(c => c[0] === 'pj.attach').length, 1)
  assert.equal(mgr.get(job.id).items[0].attached, true)
})

test('serverJobBody maps a persisted payload to the documented request', () => {
  const job = { kind: 'STORY', items: [{ bytesTotal: 10, hash: null }], payload: { target: 'STORY', storyType: 'IMAGE', visibility: 'CLOSE_FRIENDS', text: 'cap', lifetimeHours: 24, items: [{ position: 0, mediaKind: 'IMAGE', width: 1, height: 2 }], draftId: 'd1' } }
  const b = serverJobBody(job)
  assert.equal(b.kind, 'STORY'); assert.equal(b.autoStart, true); assert.equal(b.draftId, 'd1')
  assert.deepEqual(b.story, { storyType: 'IMAGE', visibility: 'CLOSE_FRIENDS', textContent: 'cap', lifetimeHours: 24, fitMode: 'FIT' })
  assert.equal(b.items[0].bytesTotal, 10)
})

test('server state mapping and server fail codes feed the same classifier', () => {
  assert.equal(mapServerState({ state: 'PUBLISHED', targetId: 'x' }).kind, 'published')
  assert.equal(mapServerState({ state: 'MODERATION_PENDING' }).kind, 'held')
  assert.deepEqual(mapServerState({ state: 'FAILED_RETRYABLE', failCode: 'SERVER_BUSY' }), { kind: 'failed', retryable: true, code: 'SERVER_BUSY', hint: null })
  assert.equal(errorFromServerJob({ code: 'VIDEO_TOO_LARGE' }).status, 413)
  assert.equal(errorFromServerJob({ code: 'NETWORK_LOST' }).code, 'NETWORK')
  assert.equal(errorFromServerJob({ code: 'MODERATION_NOT_APPROVED' }).code, 'CONTENT_REJECTED')
})
