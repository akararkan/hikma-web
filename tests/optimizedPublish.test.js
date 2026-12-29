import test from 'node:test'
import assert from 'node:assert/strict'
import {
  shouldFallBack, isNotReady, allOptimizable, publishByImageIds, waitDisplayable, createWhenReady,
} from '../src/lib/optimizedPublish.js'

const img = (type = 'image/jpeg', name = 'a.jpg') => ({ type, name, size: 10 })
const err = (props) => Object.assign(new Error(props.code || 'x'), props)
const ACTIVE = { images: { uploadApi: 'OPTIMIZED', acceptedMime: ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'] } }

function deps({ caps = ACTIVE, upload, statuses = {} } = {}) {
  let n = 0
  return {
    capabilities: async () => caps,
    upload: upload || (async () => ({ optimized: true, mediaId: `img-${++n}` })),
    imageStatus: async id => ({ status: (statuses[id] && statuses[id].shift()) || 'PARTIAL' }),
  }
}

test('fallback and not-ready classification', () => {
  assert.equal(shouldFallBack(err({ code: 'IMAGE_PIPELINE_NOT_ACTIVE', status: 400 })), true)
  for (const s of [404, 405, 501, 503]) assert.equal(shouldFallBack(err({ status: s })), true)
  assert.equal(shouldFallBack(err({ status: 400, code: 'MEDIA_NOT_READY' })), false)
  assert.equal(shouldFallBack(err({ status: 429 })), false)
  assert.equal(isNotReady(err({ code: 'MEDIA_NOT_READY' })), true)
})

test('only still images the server accepts go by id; GIFs stay legacy', () => {
  assert.equal(allOptimizable([img(), img('image/png')], ACTIVE.images.acceptedMime), true)
  assert.equal(allOptimizable([img(), img('video/mp4')], ACTIVE.images.acceptedMime), false)
  assert.equal(allOptimizable([img('image/gif')], ACTIVE.images.acceptedMime), false)
  assert.equal(allOptimizable([], ACTIVE.images.acceptedMime), false)
})

test('pipeline off → fallback without uploading anything', async () => {
  let uploads = 0
  const d = deps({ caps: { images: { uploadApi: 'LEGACY' } }, upload: async () => { uploads++; return {} } })
  const r = await publishByImageIds([img()], async () => assert.fail('must not create'), d)
  assert.deepEqual(r, { fallback: true })
  assert.equal(uploads, 0)
})

test('happy path creates by ids in order, after the images are displayable', async () => {
  const d = deps({ statuses: { 'img-1': ['PROCESSING', 'PARTIAL'] } })
  let got = null
  const r = await publishByImageIds([img(), img()], async ids => { got = ids; return { id: 'p1' } }, d, { pollMs: 1 })
  assert.deepEqual(got, ['img-1', 'img-2'])
  assert.deepEqual(r, { created: { id: 'p1' } })
})

test('an upload that landed on the legacy path → fallback (nothing created by id)', async () => {
  const d = deps({ upload: async () => ({ mediaId: 'legacy-1', status: 'READY' }) })
  const r = await publishByImageIds([img()], async () => assert.fail('must not create'), d)
  assert.deepEqual(r, { fallback: true })
})

test('IMAGE_PIPELINE_NOT_ACTIVE on create → fallback', async () => {
  const r = await publishByImageIds([img()], async () => { throw err({ status: 400, code: 'IMAGE_PIPELINE_NOT_ACTIVE' }) }, deps())
  assert.deepEqual(r, { fallback: true })
})

test('MEDIA_NOT_READY is retried, then succeeds', async () => {
  let calls = 0
  const r = await createWhenReady(async () => {
    if (++calls < 3) throw err({ status: 400, code: 'MEDIA_NOT_READY' })
    return { id: 'p' }
  }, ['img-1'], deps(), { pollMs: 1 })
  assert.equal(calls, 3)
  assert.deepEqual(r, { id: 'p' })
})

test('a rejected photo surfaces as an error, never a silent fallback', async () => {
  const d = deps({ statuses: { 'img-1': ['REJECTED'] } })
  await assert.rejects(publishByImageIds([img()], async () => ({}), d, { pollMs: 1 }), e => e.status === 'REJECTED')
})

test('other create errors (moderation, 429) are thrown, not swallowed', async () => {
  await assert.rejects(
    publishByImageIds([img()], async () => { throw err({ status: 429, code: 'RATE_LIMITED' }) }, deps(), { pollMs: 1 }),
    e => e.code === 'RATE_LIMITED')
})

test('waitDisplayable gives up after its bound without throwing', async () => {
  let t = 0
  const d = deps({ statuses: { a: Array(50).fill('PROCESSING') } })
  const ok = await waitDisplayable(['a'], d, { pollMs: 1, maxWaitMs: 5, now: () => (t += 3) })
  assert.equal(ok, false)
})
