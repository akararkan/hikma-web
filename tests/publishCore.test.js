import test from 'node:test'
import assert from 'node:assert/strict'
import { JOB_STATES, canTransition, allowedFrom, isTerminal, isActive, actionsFor, STATE_LABEL_KEY, KIND_LABEL_KEY, JOB_KINDS } from '../src/lib/publish/states.js'
import { PHASE_WEIGHTS, weightsSum, showsPercent, uploadFraction, overallPercent, displayPercent, shouldAnnounce, jobMediaKind } from '../src/lib/publish/progress.js'
import { createEta, formatEta, ETA_WARMUP_MS } from '../src/lib/publish/eta.js'
import { backoffMs, shouldGiveUp, BACKOFF } from '../src/lib/publish/backoff.js'
import { classifyError } from '../src/lib/publish/errors.js'
import { CREATE_STRINGS } from '../src/lib/createStrings.js'

test('every state and kind has a label key that exists in English', () => {
  for (const s of JOB_STATES) assert.ok(CREATE_STRINGS.en[STATE_LABEL_KEY[s]], `label for ${s}`)
  for (const k of JOB_KINDS) assert.ok(CREATE_STRINGS.en[KIND_LABEL_KEY[k]], `kind label for ${k}`)
})

test('state machine: the transition table only names known states and terminal states are dead ends', () => {
  for (const s of JOB_STATES) for (const to of allowedFrom(s)) assert.ok(JOB_STATES.includes(to), `${s} → ${to}`)
  for (const s of ['PUBLISHED', 'REJECTED', 'CANCELLED']) { assert.equal(isTerminal(s), true); assert.deepEqual(allowedFrom(s), []) }
})

test('state machine: the happy path and the recovery paths are allowed', () => {
  const path = ['PREPARING', 'COMPRESSING', 'UPLOADING', 'PROCESSING', 'MODERATION_PENDING', 'PUBLISHED']
  for (let i = 0; i < path.length - 1; i++) assert.equal(canTransition(path[i], path[i + 1]), true, `${path[i]} → ${path[i + 1]}`)
  assert.equal(canTransition('UPLOADING', 'PAUSED'), true)
  assert.equal(canTransition('PAUSED', 'UPLOADING'), true)
  assert.equal(canTransition('UPLOADING', 'FAILED_RETRYABLE'), true)
  assert.equal(canTransition('FAILED_RETRYABLE', 'UPLOADING'), true)
  assert.equal(canTransition('FAILED_FINAL', 'DRAFT'), true)
  assert.equal(canTransition('DRAFT', 'PREPARING'), true)
})

test('state machine: forbidden transitions are rejected', () => {
  for (const [a, b] of [['PUBLISHED', 'UPLOADING'], ['REJECTED', 'PREPARING'], ['CANCELLED', 'UPLOADING'], ['MODERATION_PENDING', 'UPLOADING'],
    ['MODERATION_PENDING', 'CANCELLED'], ['DRAFT', 'PUBLISHED'], ['PROCESSING', 'PAUSED'], ['UPLOADING', 'DRAFT'], ['FAILED_FINAL', 'UPLOADING']]) {
    assert.equal(canTransition(a, b), false, `${a} → ${b} must be forbidden`)
  }
})

test('actions per state match the brief (cancel only while it can be stopped, retry on failure, trim on too-large)', () => {
  assert.deepEqual(actionsFor('UPLOADING'), ['pause', 'cancel'])
  assert.deepEqual(actionsFor('PAUSED'), ['resume', 'cancel'])
  assert.deepEqual(actionsFor('FAILED_RETRYABLE'), ['retry', 'cancel'])
  assert.deepEqual(actionsFor('FAILED_FINAL', { failCode: 'VIDEO_TOO_LARGE' }), ['trim', 'remove'])
  assert.deepEqual(actionsFor('FAILED_FINAL', { failCode: 'UNSUPPORTED_FORMAT' }), ['chooseAnother', 'remove'])
  assert.deepEqual(actionsFor('MODERATION_PENDING'), [])
  assert.deepEqual(actionsFor('REJECTED'), ['seeReason', 'appeal', 'remove'])
  assert.equal(isActive('UPLOADING') && isActive('PAUSED') && !isActive('PUBLISHED'), true)
})

test('progress weights sum to 100 for images and videos', () => {
  assert.equal(weightsSum(PHASE_WEIGHTS.image), 100)
  assert.equal(weightsSum(PHASE_WEIGHTS.video), 100)
})

test('a percentage is shown only for video compression and uploading', () => {
  assert.equal(showsPercent('UPLOADING', 'image'), true)
  assert.equal(showsPercent('COMPRESSING', 'video'), true)
  assert.equal(showsPercent('COMPRESSING', 'image'), false)
  for (const s of ['PREPARING', 'PROCESSING', 'MODERATION_PENDING', 'PAUSED', 'FAILED_RETRYABLE']) assert.equal(showsPercent(s, 'video'), false, s)
  assert.equal(displayPercent('PROCESSING', 80), null)
  assert.equal(displayPercent('UPLOADING', 42.4), 42)
})

test('upload fraction counts CONFIRMED bytes only and is size-weighted across items', () => {
  const items = [{ bytesTotal: 1000, bytesConfirmed: 1000 }, { bytesTotal: 9000, bytesConfirmed: 0 }]
  assert.equal(uploadFraction(items), 0.1)                          // a big unconfirmed file dominates
  assert.equal(uploadFraction([{ bytesTotal: 100, bytesConfirmed: 500 }]), 1)   // never above 100 %
  assert.equal(uploadFraction([]), 0)
})

test('overall percent: weighted by phase, monotonic, 100 only when published', () => {
  const img = [{ bytesTotal: 1000, bytesConfirmed: 500, mediaKind: 'IMAGE' }]
  assert.equal(jobMediaKind(img), 'image')
  const mid = overallPercent({ state: 'UPLOADING', items: img, phaseFraction: 0.5, prev: 0 })   // 5 + 15 + 65*.5 = 52.5
  assert.equal(mid, 53)
  // a phase restart (fraction drops) must not shrink the bar
  assert.equal(overallPercent({ state: 'UPLOADING', items: img, phaseFraction: 0.1, prev: mid }), mid)
  // paused / failed freeze where they stopped
  assert.equal(overallPercent({ state: 'PAUSED', items: img, prev: 40 }), 40)
  assert.equal(overallPercent({ state: 'FAILED_RETRYABLE', items: img, prev: 40 }), 40)
  // review waits at the end of processing but never claims 100
  assert.equal(overallPercent({ state: 'MODERATION_PENDING', items: img, prev: 0 }), 99)
  assert.equal(overallPercent({ state: 'PUBLISHED', items: img, prev: 0 }), 100)
})

test('overall percent uses the heavier video weights (compression is 30 %)', () => {
  const vid = [{ bytesTotal: 1000, bytesConfirmed: 0, mediaKind: 'VIDEO' }]
  assert.equal(jobMediaKind(vid), 'video')
  assert.equal(overallPercent({ state: 'COMPRESSING', items: vid, phaseFraction: 1, prev: 0 }), 33)   // 3 + 30
})

test('announcements: on state change and at every 10 percent, not every percent', () => {
  assert.equal(shouldAnnounce(null, { state: 'UPLOADING', percent: 1 }), true)
  assert.equal(shouldAnnounce({ state: 'UPLOADING', percent: 11 }, { state: 'UPLOADING', percent: 14 }), false)
  assert.equal(shouldAnnounce({ state: 'UPLOADING', percent: 18 }, { state: 'UPLOADING', percent: 21 }), true)
  assert.equal(shouldAnnounce({ state: 'UPLOADING', percent: 50 }, { state: 'PROCESSING', percent: 50 }), true)
})

test('ETA: none for the first 3 seconds, then smoothed, at most one update per second', () => {
  let t = 0
  const eta = createEta({ now: () => t })
  assert.equal(eta.update(0, 10_000_000), null)
  t = 1000; assert.equal(eta.update(1_000_000, 10_000_000), null)   // warming up
  t = ETA_WARMUP_MS + 1; const first = eta.update(3_000_000, 10_000_000)
  assert.ok(first > 0 && first < 20, `first=${first}`)
  t += 300                                                          // < 1 s later: unchanged
  assert.equal(eta.update(3_500_000, 10_000_000), first)
  t += 1500; const later = eta.update(6_000_000, 10_000_000)
  assert.ok(later <= first, 'ETA shrinks as bytes arrive')
  assert.ok(first - later < first, 'never jumps to zero')
})

test('ETA formatting: seconds under a minute, minutes above, never "0 minutes"', () => {
  assert.deepEqual(formatEta(12), { unit: 'seconds', n: 12 })
  assert.deepEqual(formatEta(0.2), { unit: 'seconds', n: 1 })
  assert.deepEqual(formatEta(61), { unit: 'minutes', n: 2 })
  assert.deepEqual(formatEta(60), { unit: 'minutes', n: 1 })
  assert.equal(formatEta(null), null)
})

test('backoff: exponential, capped, jittered within bounds; gives up at the attempt cap', () => {
  const lo = (a) => backoffMs(a, BACKOFF, () => 0)
  const hi = (a) => backoffMs(a, BACKOFF, () => 1)
  assert.ok(lo(0) < hi(0))
  assert.ok(lo(1) > lo(0) && lo(2) > lo(1))
  assert.ok(hi(20) <= BACKOFF.maxMs * (1 + BACKOFF.jitter))
  assert.equal(shouldGiveUp(BACKOFF.maxAttempts - 2), false)
  assert.equal(shouldGiveUp(BACKOFF.maxAttempts - 1), true)
})

test('error classification: network → paused, 5xx/429 → retryable, 413/415 → final, moderation → rejected', () => {
  assert.equal(classifyError({ name: 'AbortError' }).state, 'CANCELLED')
  assert.deepEqual([classifyError({ status: 0, code: 'NETWORK' }).state, classifyError({ status: 0, code: 'NETWORK' }).waitNetwork], ['PAUSED', true])
  assert.equal(classifyError(new TypeError('Failed to fetch')).state, 'PAUSED')
  assert.equal(classifyError({ status: 503 }).state, 'FAILED_RETRYABLE')
  assert.equal(classifyError({ status: 429, retryAfterSeconds: 7 }).retryAfterSeconds, 7)
  assert.equal(classifyError({ status: 500 }).retryable, true)
  const big = classifyError({ status: 413, code: 'VIDEO_TOO_LARGE' })
  assert.deepEqual([big.state, big.code, big.messageKey], ['FAILED_FINAL', 'VIDEO_TOO_LARGE', 'jobErrTooLarge'])
  assert.equal(classifyError({ status: 415 }).messageKey, 'jobErrFormat')
  assert.equal(classifyError({ status: 400, code: 'CONTENT_REJECTED' }).state, 'REJECTED')
  assert.equal(classifyError({ status: 400, code: 'MEDIA_NSFW_BLOCKED' }).state, 'REJECTED')
  assert.equal(classifyError({ status: 500, code: 'post_create_failed', message: 'Violates our Community Guidelines' }).state, 'REJECTED')
  assert.equal(classifyError({ status: 500, code: 'post_create_failed', message: 'db down' }).state, 'FAILED_RETRYABLE')
  assert.equal(classifyError({ status: 401 }).authNeeded, true)
  assert.equal(classifyError({ status: 400, code: 'VALIDATION_FAILED' }).state, 'FAILED_FINAL')
  assert.equal(classifyError({ status: 502 }, { online: false }).state, 'PAUSED')
})
