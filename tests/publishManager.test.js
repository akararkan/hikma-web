import test from 'node:test'
import assert from 'node:assert/strict'
import { createJobManager } from '../src/lib/publish/manager.js'
import { memoryKv, memoryBlobs, jobsKey } from '../src/lib/publish/store.js'
import { BACKOFF } from '../src/lib/publish/backoff.js'

/* ---- harness: manual timers, in-memory storage, a scriptable runner ---- */
function fakeTimers() {
  let t = 0
  let id = 0
  const q = new Map()
  return {
    now: () => t,
    set: (fn, ms) => { id += 1; q.set(id, { fn, at: t + ms }); return id },
    clear: (h) => q.delete(h),
    async advance(ms) {
      const end = t + ms
      for (;;) {
        const due = [...q.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        t = due[1].at; q.delete(due[0]); due[1].fn()
        await settle()
      }
      t = end
    },
  }
}
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(r => setTimeout(r, 0)) }
const file = (name, size = 1000, type = 'image/jpeg') => ({ name, size, type })

function make(opts = {}) {
  const timers = fakeTimers()
  const kv = opts.kv || memoryKv()
  const blobs = opts.blobs || memoryBlobs()
  const events = []
  const states = []
  const mgr = createJobManager({
    userId: opts.userId ?? 7, kv, blobs, runner: opts.runner, now: timers.now,
    timers: { set: timers.set, clear: timers.clear }, isOnline: () => opts.online ?? true,
    uuid: opts.uuid, rnd: () => 0.5, backoff: opts.backoff || { ...BACKOFF, baseMs: 100, maxMs: 1000, maxAttempts: 3 },
    onEvent: (n, p) => events.push([n, p]),
  })
  mgr.subscribe(list => states.push(list.map(j => `${j.id}:${j.state}`).join(',')))
  return { mgr, timers, kv, blobs, events, states }
}

const okRunner = (extra = {}) => ({
  async run(job, ctx) {
    ctx.setState('UPLOADING')
    for (const it of job.items) { ctx.confirm(it.id, it.bytesTotal / 2); ctx.confirm(it.id, it.bytesTotal) }
    return { targetId: 'p1', ...extra }
  },
})

test('enqueue returns at once, persists metadata and runs to PUBLISHED with monotonic progress', async () => {
  const { mgr, kv, events } = make({ runner: okRunner() })
  await mgr.load()
  const seen = []
  mgr.subscribe(l => { if (l[0]) seen.push(l[0].percent) })
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'k1', payload: { text: 'hi' }, files: [file('a.jpg', 2000)] })
  assert.equal(job.state, 'PREPARING')                    // returned immediately, before any work
  assert.ok(kv.getItem(jobsKey(7)).includes('"k1"'))        // persisted synchronously
  await settle()
  const done = mgr.get(job.id)
  assert.equal(done.state, 'PUBLISHED')
  assert.equal(done.percent, 100)
  assert.equal(done.targetId, 'p1')
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] >= seen[i - 1], `non-monotonic: ${seen}`)
  assert.equal(events.filter(e => e[0] === 'publish_job_created').length, 1)
  assert.ok(events.some(e => e[0] === 'publish_job_state' && e[1].state === 'PUBLISHED'))
  assert.deepEqual(mgr.illegalTransitions(), [])
})

test('duplicate taps with the same idempotency key give ONE job', async () => {
  const { mgr } = make({ runner: okRunner() })
  await mgr.load()
  const a = mgr.enqueue({ kind: 'POST', idempotencyKey: 'same', files: [file('a.jpg')] })
  const b = mgr.enqueue({ kind: 'POST', idempotencyKey: 'same', files: [file('a.jpg')] })
  assert.equal(a.id, b.id)
  await settle()
  assert.equal(mgr.list().length, 1)
})

test('jobs run one at a time, oldest first', async () => {
  const order = []
  let release
  const gate = new Promise(r => { release = r })
  const runner = { async run(job, ctx) { ctx.setState('UPLOADING'); order.push(`start:${job.idempotencyKey}`); if (job.idempotencyKey === 'one') await gate; order.push(`end:${job.idempotencyKey}`); return {} } }
  const { mgr, timers } = make({ runner })
  await mgr.load()
  mgr.enqueue({ kind: 'POST', idempotencyKey: 'one', files: [file('1.jpg')] })
  await timers.advance(1)
  mgr.enqueue({ kind: 'POST', idempotencyKey: 'two', files: [file('2.jpg')] })
  await settle()
  assert.deepEqual(order, ['start:one'])                   // the second waits
  release(); await settle()
  assert.deepEqual(order, ['start:one', 'end:one', 'start:two', 'end:two'])
})

test('a held post becomes MODERATION_PENDING (never PUBLISHED) and follows the verdict', async () => {
  let verdict
  const runner = { ...okRunner({ held: true }), watch(job, { onVerdict }) { verdict = onVerdict } }
  const { mgr } = make({ runner })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'h', files: [file('a.jpg')] })
  await settle()
  assert.equal(mgr.get(job.id).state, 'MODERATION_PENDING')
  assert.ok(mgr.get(job.id).percent < 100)
  verdict('APPROVED'); await settle()
  assert.equal(mgr.get(job.id).state, 'PUBLISHED')

  const r2 = make({ runner })
  await r2.mgr.load()
  const j2 = r2.mgr.enqueue({ kind: 'POST', idempotencyKey: 'h2', files: [file('b.jpg')] })
  await settle()
  verdict('REJECTED'); await settle()
  assert.equal(r2.mgr.get(j2.id).state, 'REJECTED')
  assert.equal(r2.mgr.cancel(j2.id), false)                // terminal: nothing to cancel
})

test('a moderation refusal is a RESULT: REJECTED with the server code, no retries', async () => {
  let calls = 0
  const runner = { async run(job, ctx) { calls += 1; ctx.setState('UPLOADING'); throw Object.assign(new Error('refused'), { status: 400, code: 'CONTENT_REJECTED' }) } }
  const { mgr } = make({ runner })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'r', files: [file('a.jpg')] })
  await settle()
  const j = mgr.get(job.id)
  assert.equal(j.state, 'REJECTED'); assert.equal(j.failCode, 'CONTENT_REJECTED'); assert.equal(calls, 1)
})

test('an oversize video ends FAILED_FINAL with the Trim action; a user retry reopens it as a draft', async () => {
  const runner = { async run(job, ctx) { ctx.setState('UPLOADING'); throw Object.assign(new Error('big'), { status: 413, code: 'VIDEO_TOO_LARGE' }) } }
  const { mgr } = make({ runner })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'REEL', idempotencyKey: 'v', files: [file('v.mp4', 5e7, 'video/mp4')] })
  await settle()
  const j = mgr.get(job.id)
  assert.deepEqual([j.state, j.failCode, j.messageKey], ['FAILED_FINAL', 'VIDEO_TOO_LARGE', 'jobErrTooLarge'])
  assert.equal(mgr.retry(job.id), true)
  assert.equal(mgr.get(job.id).state, 'DRAFT')
})

test('server errors back off automatically, then succeed — the bar never goes backwards', async () => {
  let n = 0
  const runner = { async run(job, ctx) { ctx.setState('UPLOADING'); ctx.confirm(job.items[0].id, 600); n += 1; if (n < 3) throw Object.assign(new Error('x'), { status: 503 }); ctx.confirm(job.items[0].id, 1000); return {} } }
  const { mgr, timers } = make({ runner })
  await mgr.load()
  const pcts = []
  mgr.subscribe(l => { if (l[0]) pcts.push(l[0].percent) })
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'b', files: [file('a.jpg')] })
  await settle()
  assert.equal(mgr.get(job.id).state, 'UPLOADING')           // waiting out the backoff, still "working"
  assert.ok(mgr.get(job.id).retryAt > 0)
  await timers.advance(5000)
  await settle()
  assert.equal(mgr.get(job.id).state, 'PUBLISHED')
  assert.equal(n, 3)
  for (let i = 1; i < pcts.length; i++) assert.ok(pcts[i] >= pcts[i - 1])
})

test('after the attempt cap the job is FAILED_RETRYABLE and the user retry resets the counter', async () => {
  let n = 0
  const runner = { async run(job, ctx) { ctx.setState('UPLOADING'); n += 1; throw Object.assign(new Error('x'), { status: 500 }) } }
  const { mgr, timers } = make({ runner })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'c', files: [file('a.jpg')] })
  for (let i = 0; i < 10; i++) { await settle(); await timers.advance(2000) }
  await settle()
  assert.equal(mgr.get(job.id).state, 'FAILED_RETRYABLE')
  assert.equal(n, 3)                                         // maxAttempts in the test config
  assert.equal(mgr.retry(job.id), true)
  assert.equal(mgr.get(job.id).attempt, 0)
})

test('going offline pauses the running job (Waiting for network) and coming back resumes it', async () => {
  let release
  let runs = 0
  const runner = { async run(job, ctx) {
    runs += 1
    ctx.setState('UPLOADING')
    if (runs === 1) await new Promise((_, rej) => { ctx.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))); release = rej })
    ctx.confirm(job.items[0].id, job.items[0].bytesTotal)
    return {}
  } }
  const { mgr } = make({ runner })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'n', files: [file('a.jpg')] })
  await settle()
  mgr.setOnline(false); await settle()
  const paused = mgr.get(job.id)
  assert.deepEqual([paused.state, paused.pausedReason], ['PAUSED', 'NETWORK'])
  mgr.setOnline(true); await settle()
  assert.equal(mgr.get(job.id).state, 'PUBLISHED')
  assert.equal(runs, 2)
  assert.equal(typeof release, 'function')
})

test('a thrown network error pauses with the network reason (no automatic retry storm)', async () => {
  let n = 0
  const runner = { async run(job, ctx) { ctx.setState('UPLOADING'); n += 1; if (n === 1) throw Object.assign(new Error('Network error during upload'), { status: 0, code: 'NETWORK' }); return {} } }
  const { mgr } = make({ runner })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'x', files: [file('a.jpg')] })
  await settle()
  assert.equal(mgr.get(job.id).state, 'PAUSED')
  assert.equal(mgr.get(job.id).pausedReason, 'NETWORK')
  mgr.setOnline(false); mgr.setOnline(true); await settle()          // the online event resumes it
  assert.equal(mgr.get(job.id).state, 'PUBLISHED')
})

test('user pause / resume while uploading', async () => {
  let runs = 0
  const runner = { async run(job, ctx) {
    runs += 1
    ctx.setState('UPLOADING')
    if (runs === 1) await new Promise((_, rej) => ctx.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' }))))
    return {}
  } }
  const { mgr } = make({ runner })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'p', files: [file('a.jpg')] })
  await settle()
  assert.equal(mgr.pause(job.id), true); await settle()
  assert.deepEqual([mgr.get(job.id).state, mgr.get(job.id).pausedReason], ['PAUSED', 'USER'])
  mgr.setOnline(false); mgr.setOnline(true); await settle()
  assert.equal(mgr.get(job.id).state, 'PAUSED')                      // a USER pause is not undone by the network coming back
  assert.equal(mgr.resume(job.id), true); await settle()
  assert.equal(mgr.get(job.id).state, 'PUBLISHED')
})

test('cancel stops the transfer, deletes the stored bytes and ends CANCELLED', async () => {
  const runner = { async run(job, ctx) { ctx.setState('UPLOADING'); await new Promise((_, rej) => ctx.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' })))) } }
  const { mgr, blobs } = make({ runner })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'cc', files: [file('a.jpg')] })
  await settle()
  assert.equal((await blobs.keys()).length, 1)               // bytes were stored in PREPARING
  assert.equal(mgr.cancel(job.id), true); await settle()
  assert.equal(mgr.get(job.id).state, 'CANCELLED')
  assert.equal((await blobs.keys()).length, 0)
})

test('reload resumes an in-flight job from the stored bytes and the confirmed bytes (no re-upload from zero)', async () => {
  const kv = memoryKv()
  const blobs = memoryBlobs()
  // session A: uploads half, then the tab "dies" (dispose aborts without cleaning up)
  const runnerA = { async run(job, ctx) { ctx.setState('UPLOADING'); ctx.confirm(job.items[0].id, 400); ctx.saveItem(job.items[0].id, { uploadId: 'sess-1' }); await new Promise((_, rej) => ctx.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' })))) } }
  const A = make({ runner: runnerA, kv, blobs })
  await A.mgr.load()
  const job = A.mgr.enqueue({ kind: 'POST', idempotencyKey: 'rl', files: [file('a.jpg', 1000)] })
  await settle()
  A.mgr.dispose(); await settle()
  // session B: same account, same storage
  let seen = null
  const runnerB = { async run(j, ctx) { seen = { confirmed: j.items[0].bytesConfirmed, uploadId: j.items[0].uploadId, hasFile: ctx.files.has(j.items[0].id), attempt: j.attempt }; ctx.setState('UPLOADING'); ctx.confirm(j.items[0].id, 1000); return { targetId: 'p9' } } }
  const B = make({ runner: runnerB, kv, blobs })
  await B.mgr.load(); await settle()
  assert.deepEqual(seen, { confirmed: 400, uploadId: 'sess-1', hasFile: true, attempt: 0 })
  assert.equal(B.mgr.get(job.id).state, 'PUBLISHED')
})

test('queues are per account: another user never sees (or uploads) these jobs', async () => {
  const kv = memoryKv()
  const A = make({ runner: { async run(j, ctx) { ctx.setState('UPLOADING'); await new Promise(() => {}) } }, kv, userId: 1 })
  await A.mgr.load()
  A.mgr.enqueue({ kind: 'POST', idempotencyKey: 'u1', files: [file('a.jpg')] })
  await settle()
  const B = make({ runner: okRunner(), kv, userId: 2 })
  await B.mgr.load(); await settle()
  assert.equal(B.mgr.list().length, 0)
})

test('confirmed bytes are monotonic and the bar uses them', async () => {
  const runner = { async run(job, ctx) { ctx.setState('UPLOADING'); ctx.confirm(job.items[0].id, 700); ctx.confirm(job.items[0].id, 300); return {} } }
  const { mgr } = make({ runner })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'm', files: [file('a.jpg', 1000)] })
  await settle()
  assert.equal(mgr.get(job.id).items[0].bytesConfirmed, 1000)   // finished → all confirmed; the 300 never rolled it back
})

test('an item whose bytes are gone (storage cleared) fails final instead of uploading nothing', async () => {
  const kv = memoryKv(); const blobs = memoryBlobs()
  const A = make({ runner: { async run(j, ctx) { ctx.setState('UPLOADING'); await new Promise((_, rej) => ctx.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' })))) } }, kv, blobs })
  await A.mgr.load()
  const job = A.mgr.enqueue({ kind: 'POST', idempotencyKey: 'g', files: [file('a.jpg')] })
  await settle(); A.mgr.dispose(); await settle()
  for (const k of await blobs.keys()) await blobs.delete(k)
  const B = make({ runner: okRunner(), kv, blobs })
  await B.mgr.load(); await settle()
  assert.deepEqual([B.mgr.get(job.id).state, B.mgr.get(job.id).failCode], ['FAILED_FINAL', 'FILES_MISSING'])
})

test('hasPending / cancelAll support the sign-out guard', async () => {
  const runner = { async run(j, ctx) { ctx.setState('UPLOADING'); await new Promise((_, rej) => ctx.signal.addEventListener('abort', () => rej(Object.assign(new Error('a'), { name: 'AbortError' })))) } }
  const { mgr } = make({ runner })
  await mgr.load()
  assert.equal(mgr.hasPending(), false)
  mgr.enqueue({ kind: 'STORY', idempotencyKey: 's', files: [file('a.jpg')] })
  await settle()
  assert.equal(mgr.hasPending(), true)
  mgr.cancelAll(); await settle()
  assert.equal(mgr.hasPending(), false)
})

test('illegal transitions are refused and recorded, never applied', async () => {
  const { mgr } = make({ runner: okRunner() })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'il', files: [file('a.jpg')] })
  await settle()
  assert.equal(mgr.get(job.id).state, 'PUBLISHED')
  assert.equal(mgr.pause(job.id), false)
  assert.equal(mgr.resume(job.id), false)
  assert.equal(mgr.retry(job.id), false)
  assert.equal(mgr.cancel(job.id), false)
})

test('announcer speaks on state change and every 10 percent only', async () => {
  const { mgr } = make({ runner: okRunner() })
  await mgr.load()
  const job = mgr.enqueue({ kind: 'POST', idempotencyKey: 'an', files: [file('a.jpg')] })
  const first = mgr.shouldAnnounce({ ...job, state: 'PREPARING', percent: 0 })
  assert.equal(first, true)
  assert.equal(mgr.shouldAnnounce({ ...job, state: 'PREPARING', percent: 3 }), false)
  assert.equal(mgr.shouldAnnounce({ ...job, state: 'UPLOADING', percent: 3 }), true)
  assert.equal(mgr.shouldAnnounce({ ...job, state: 'UPLOADING', percent: 12 }), true)
})
