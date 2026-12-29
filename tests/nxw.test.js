import test from 'node:test'
import assert from 'node:assert/strict'
import { openJobStream, STREAM_END } from '../src/lib/publish/jobStream.js'
import { createRunner } from '../src/lib/publish/runner.js'
import { progressiveUrl, reelPreloadFor, fetchVideoFile } from '../src/lib/create/shareAsReel.js'
import { tileMediaOf } from '../src/lib/profileView.js'
import { pickTrimMime, trimSupport, planTrim, judgeTrim, TRIM_MIMES } from '../src/lib/trimVideo.js'

/* ---------------------------------------------------------------- SSE job stream */
class FakeES {
  constructor(url) { this.url = url; this.l = {}; this.readyState = 1; FakeES.last = this }
  addEventListener(n, f) { (this.l[n] ||= []).push(f) }
  emit(n, data) { for (const f of this.l[n] || []) f({ data: JSON.stringify(data) }) }
  fail(state = 0) { this.readyState = state; this.onerror?.({}) }
  close() { this.closed = true; this.readyState = 2 }
}

test('jobStream: builds the tokenised URL, returns null without EventSource or when disabled', () => {
  assert.equal(openJobStream('j1', { EventSourceImpl: null }), null)
  assert.equal(openJobStream('j1', { EventSourceImpl: FakeES, disabled: true }), null)
  const s = openJobStream('j 1', { apiBase: 'https://api.test', getToken: () => 'tok/1', EventSourceImpl: FakeES })
  assert.equal(FakeES.last.url, 'https://api.test/api/v1/publish-jobs/j%201/events?token=tok%2F1')
  s.close()
})

test('jobStream: nextJob resolves with the newest job, then STREAM_END after `end`', async () => {
  const s = openJobStream('j', { EventSourceImpl: FakeES })
  const es = FakeES.last
  const p = s.nextJob(1000)
  es.emit('job', { state: 'PROCESSING' })
  assert.deepEqual(await p, { state: 'PROCESSING' })
  es.emit('job', { state: 'PROCESSING', progressPct: 10 }); es.emit('job', { state: 'PROCESSING', progressPct: 20 })
  assert.equal((await s.nextJob(1000)).progressPct, 20)           // only the latest is kept
  es.emit('end', { state: 'PUBLISHED' })
  assert.equal(await s.nextJob(1000), STREAM_END)
  s.close(); assert.equal(es.closed, true)
})

test('jobStream: times out with null, and goes DOWN on a closed socket or repeated errors', async () => {
  const s = openJobStream('j', { EventSourceImpl: FakeES })
  assert.equal(await s.nextJob(20), null)
  assert.equal(s.healthy(), true)
  FakeES.last.fail(1); FakeES.last.fail(1)
  assert.equal(s.healthy(), true)
  FakeES.last.fail(1)                                              // third error with nothing received → down
  assert.equal(s.healthy(), false)
  const s2 = openJobStream('j', { EventSourceImpl: FakeES })
  FakeES.last.fail(2)                                              // CLOSED: the browser will not reconnect
  assert.equal(s2.healthy(), false)
  assert.equal(await s2.nextJob(1000), null)
})

test('jobStream: a heartbeat resets the error count; abort wakes the waiter', async () => {
  const s = openJobStream('j', { EventSourceImpl: FakeES })
  FakeES.last.fail(1); FakeES.last.fail(1); FakeES.last.emit('heartbeat', {}); FakeES.last.fail(1); FakeES.last.fail(1)
  assert.equal(s.healthy(), true)
  const ac = new AbortController()
  const p = s.nextJob(5000, ac.signal)
  ac.abort()
  assert.equal(await p, null)
})

/* ---------------------------------------------------------------- the runner follows the stream instead of polling */
function followHarness({ stream, gets }) {
  let n = 0
  const publishJobs = {
    available: async () => true,
    create: async () => ({ id: 'sj-1' }), phase: async () => ({}), attach: async () => ({}),
    get: async () => { n += 1; return gets[Math.min(n - 1, gets.length - 1)] },
  }
  const runner = createRunner({
    api: {}, publishJobs, media: {}, uploadChunked: async () => ({}), chunkThreshold: 1e9, publishByImageIds: async () => ({ fallback: true }),
    optDeps: {}, openStream: stream, emit: () => {}, isHeld: () => false, me: () => 1,
  })
  const job = { kind: 'POST', idempotencyKey: 'k-12345678', state: 'UPLOADING', items: [], payload: { target: 'POST', postType: 'EMBEDDED', visibility: 'PUBLIC', text: 'x', items: [], layout: { mode: 'CAROUSEL', frameMode: 'FIRST' }, settings: {} } }
  const ctx = { signal: new AbortController().signal, files: new Map(), setState: () => {}, patchJob: () => {}, saveItem: () => {}, confirm: () => {}, abortReason: () => null }
  return { run: () => runner.run(job, ctx), count: () => n }
}

test('runner: with a healthy stream the job is followed by events — one GET, no polling', async () => {
  const feed = [{ state: 'PROCESSING' }, { state: 'PUBLISHED', targetId: 'post-7' }]
  const closed = []
  const stream = () => ({ healthy: () => true, nextJob: async () => feed.shift() || null, close: () => closed.push(1) })
  const h = followHarness({ stream, gets: [{ state: 'PROCESSING' }] })
  const out = await h.run()
  assert.equal(out.targetId, 'post-7'); assert.equal(out.held, false)
  assert.equal(h.count(), 1)                                       // only the opening authoritative GET
  assert.equal(closed.length, 1)                                   // the stream is always closed
})

test('runner: a stream that is down (or absent) falls back to polling with the same result', async () => {
  const gets = [{ state: 'PROCESSING' }, { state: 'PUBLISHED', targetId: 'post-8' }]
  const down = () => ({ healthy: () => false, nextJob: async () => null, close() {} })
  const a = followHarness({ stream: down, gets })
  assert.equal((await a.run()).targetId, 'post-8')
  assert.equal(a.count(), 2)
  const b = followHarness({ stream: null, gets })
  assert.equal((await b.run()).targetId, 'post-8')
})

test('runner: an end-of-stream with no payload triggers one authoritative GET', async () => {
  const stream = () => ({ healthy: () => true, nextJob: async () => STREAM_END, close() {} })
  const h = followHarness({ stream, gets: [{ state: 'PROCESSING' }, { state: 'PUBLISHED', targetId: 'post-9' }] })
  assert.equal((await h.run()).targetId, 'post-9')
  assert.equal(h.count(), 2)
})

/* ---------------------------------------------------------------- share as Reel */
test('shareAsReel: picks a progressive url, never the HLS master', () => {
  assert.equal(progressiveUrl({ url: 'https://c/x.mp4' }), 'https://c/x.mp4')
  assert.equal(progressiveUrl({ url: 'https://c/m.m3u8', variants: { v720: 'https://c/720.mp4' } }), 'https://c/720.mp4')
  assert.equal(progressiveUrl({ url: 'https://c/m.m3u8' }), null)
  assert.equal(progressiveUrl(null), null)
  const pre = reelPreloadFor({ url: 'https://c/x.mp4', durationMs: 20000, width: 720, height: 1280 }, 42)
  assert.deepEqual(pre, { url: 'https://c/x.mp4', postId: '42', durationMs: 20000, width: 720, height: 1280 })
  assert.equal(reelPreloadFor({ url: 'https://c/m.m3u8' }, 1), null)
})

test('shareAsReel: fetchVideoFile wraps the blob, refuses oversize and failures with a code', async () => {
  const mk = (over = {}) => async () => ({ ok: true, headers: { get: () => null }, blob: async () => new Blob([new Uint8Array(100)], { type: 'video/mp4' }), ...over })
  const f = await fetchVideoFile({ url: 'https://c/x.mp4', postId: 7 }, { fetchImpl: mk() })
  assert.equal(f.name, 'post-7.mp4'); assert.equal(f.type, 'video/mp4'); assert.equal(f.size, 100)
  await assert.rejects(fetchVideoFile({ url: 'u' }, { fetchImpl: mk({ headers: { get: () => '99999999' } }), maxBytes: 1000 }), { code: 'TOO_LARGE' })
  await assert.rejects(fetchVideoFile({ url: 'u' }, { fetchImpl: mk(), maxBytes: 10 }), { code: 'TOO_LARGE' })
  await assert.rejects(fetchVideoFile({ url: 'u' }, { fetchImpl: mk({ ok: false, status: 404 }) }), { code: 'FETCH' })
  await assert.rejects(fetchVideoFile({ url: 'u' }, { fetchImpl: async () => { throw new Error('net') } }), { code: 'FETCH' })
})

/* ---------------------------------------------------------------- profile grid */
test('profile grid: the tile shows the first usable visual; text-only and withheld posts get none', () => {
  assert.equal(tileMediaOf({ media: [{ type: 'OTHER', url: 'a' }, { type: 'IMAGE', url: 'b' }] }).url, 'b')
  assert.equal(tileMediaOf({ media: [{ type: 'IMAGE', url: 'b', withheld: true }] }), null)
  assert.equal(tileMediaOf({ media: [{ type: 'VIDEO', url: 'v' }] }).type, 'VIDEO')
  assert.equal(tileMediaOf({}), null)
})

/* ---------------------------------------------------------------- trim to fit (pure parts) */
test('trim: mime choice prefers MP4, then WebM, else null', () => {
  assert.equal(pickTrimMime((t) => t.startsWith('video/mp4')), TRIM_MIMES[0])
  assert.equal(pickTrimMime((t) => t === 'video/webm'), 'video/webm')
  assert.equal(pickTrimMime(() => false), null)
  assert.equal(pickTrimMime(() => { throw new Error('x') }), null)
})

test('trim: support needs a recorder, capture, an audio context and a mime', () => {
  const base = { MediaRecorder: true, captureStream: true, audioContext: true, isTypeSupported: () => true }
  assert.equal(trimSupport(base).ok, true)
  assert.equal(trimSupport({ ...base, MediaRecorder: false }).reason, 'NO_RECORDER')
  assert.equal(trimSupport({ ...base, captureStream: false }).reason, 'NO_CAPTURE')
  assert.equal(trimSupport({ ...base, audioContext: false }).reason, 'NO_AUDIO_CONTEXT')
  assert.equal(trimSupport({ ...base, isTypeSupported: () => false }).reason, 'NO_MIME')
})

test('trim: plan keeps ≈ 90 % of the limit, never more than the clip, refuses a hopeless cut', () => {
  const MB = 1024 * 1024
  const p = planTrim({ durationMs: 60_000, bytes: 45 * MB, maxBytes: 30 * MB })
  assert.equal(p.ok, true)
  assert.ok(p.keepMs > 20_000 && p.keepMs < 60_000, 'keeps part of the clip')
  assert.ok(p.estimatedBytes <= 30 * MB * 0.92)
  assert.ok(p.videoBps >= 1_500_000 && p.videoBps <= 8_000_000)
  assert.equal(planTrim({ durationMs: 10_000, bytes: 31 * MB, maxBytes: 30 * MB }).keepMs <= 10_000, true)
  assert.equal(planTrim({ durationMs: 0, bytes: 1, maxBytes: 1 }).reason, 'UNKNOWN_LENGTH')
  assert.equal(planTrim({ durationMs: 600_000, bytes: 900 * MB, maxBytes: 1 * MB }).reason, 'TOO_SHORT')
})

test('trim: the self-check verdict', () => {
  const ok = { size: 1000, maxBytes: 5000, durationSec: 20.1, keptMs: 20_000 }
  assert.equal(judgeTrim(ok).ok, true)
  assert.equal(judgeTrim({ ...ok, size: 0 }).reason, 'EMPTY')
  assert.equal(judgeTrim({ ...ok, size: 9000 }).reason, 'TOO_BIG')
  assert.equal(judgeTrim({ ...ok, durationSec: Infinity }).reason, 'NO_DURATION')
  assert.equal(judgeTrim({ ...ok, durationSec: 5 }).reason, 'WRONG_LENGTH')
})
