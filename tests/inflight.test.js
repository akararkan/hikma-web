import test from 'node:test'
import assert from 'node:assert/strict'
import { shareInflight, copyOf, pendingCount } from '../src/api/inflight.js'

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }

test('identical in-flight requests share one run', async () => {
  const d = deferred(); let runs = 0
  const run = () => { runs++; return d.promise }
  const a = shareInflight('k', run), b = shareInflight('k', run), c = shareInflight('k', run)
  assert.equal(runs, 1)
  d.resolve({ n: 1 })
  assert.deepEqual(await Promise.all([a, b, c]), [{ n: 1 }, { n: 1 }, { n: 1 }])
  assert.equal(pendingCount(), 0)
})

test('nothing is cached: a call after settlement runs again', async () => {
  let runs = 0
  const run = () => { runs++; return Promise.resolve({ runs }) }
  assert.deepEqual(await shareInflight('x', run), { runs: 1 })
  assert.deepEqual(await shareInflight('x', run), { runs: 2 })
})

test('different keys never share', async () => {
  let runs = 0
  const run = () => { runs++; return Promise.resolve(runs) }
  await Promise.all([shareInflight('a', run), shareInflight('b', run)])
  assert.equal(runs, 2)
})

test('every caller gets its own copy: one caller mutating does not change another', async () => {
  const d = deferred()
  const a = shareInflight('m', () => d.promise), b = shareInflight('m', () => d.promise)
  d.resolve({ list: [1, 2, 3], user: { name: 'x' } })
  const [ra, rb] = await Promise.all([a, b])
  ra.list.push(99); ra.user.name = 'changed'
  assert.deepEqual(rb, { list: [1, 2, 3], user: { name: 'x' } })
  assert.notEqual(ra, rb)
})

test('a joiner that resumes after the first caller mutated still sees the pristine data', async () => {
  const d = deferred()
  const first = shareInflight('p', () => d.promise).then(v => { v.list.length = 0; return v })
  const second = shareInflight('p', () => d.promise)
  d.resolve({ list: [1, 2] })
  await first
  assert.deepEqual(await second, { list: [1, 2] })
})

test('a rejection is shared and the entry is cleared', async () => {
  const d = deferred()
  const a = shareInflight('e', () => d.promise), b = shareInflight('e', () => d.promise)
  const err = new Error('boom')
  d.reject(err)
  await assert.rejects(a, err)
  await assert.rejects(b, err)
  assert.equal(pendingCount(), 0)
  assert.equal(await shareInflight('e', () => Promise.resolve('ok')), 'ok')
})

test('primitives and null pass through unchanged', async () => {
  assert.equal(copyOf(null), null)
  assert.equal(copyOf(5), 5)
  const d = deferred()
  const a = shareInflight('n', () => d.promise), b = shareInflight('n', () => d.promise)
  d.resolve(null)
  assert.deepEqual(await Promise.all([a, b]), [null, null])
})
