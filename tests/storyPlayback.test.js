// Story playback rules: durations, tap/swipe zones (RTL mirrored), queue navigation + FINISHING, the clock, seen batching.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PENDING_START, IMAGE_MS, TEXT_MS, POLL_MS, VIDEO_MAX_MS, VIDEO_MIN_MS, VIDEO_DEFAULT_MS, HOLD_MS, RESTART_WITHIN_MS,
  itemDurationMs, resolveTap, resolveSwipe, classifyPress, startIndex, advance, retreat, jumpAuthor, segmentFills,
  PlaybackClock, shouldRun, createSeenBatcher, worthMarkingSeen, buildQueue, singleAuthorQueue, afterRemoval, QUICK_REACTIONS,
} from '../src/lib/storyPlayback.js'

/* ---- durations ---- */
test('durations: image 5 s, text 5 s, poll 10 s, video = real length clamped to 1..60 s', () => {
  assert.equal(itemDurationMs({ type: 'IMAGE', hasMedia: true }), IMAGE_MS)
  assert.equal(itemDurationMs({ type: 'TEXT', text: 'hello' }), TEXT_MS)
  assert.equal(itemDurationMs({ type: 'IMAGE', hasMedia: true, poll: { pollId: 1 } }), POLL_MS)
  assert.equal(itemDurationMs({ type: 'VIDEO', durationMs: 23_400 }), 23_400)
  assert.equal(itemDurationMs({ type: 'VIDEO', durationMs: 200_000 }), VIDEO_MAX_MS)
  assert.equal(itemDurationMs({ type: 'VIDEO', durationMs: 300 }), VIDEO_MIN_MS)
  assert.equal(itemDurationMs({ type: 'VIDEO' }), VIDEO_DEFAULT_MS)
  assert.equal(itemDurationMs({ type: 'VIDEO', durationMs: 'oops' }), VIDEO_DEFAULT_MS)
  assert.equal(itemDurationMs(null), IMAGE_MS)
})

/* ---- taps ---- */
test('tap zones: near 30 % = previous, the rest = next', () => {
  assert.equal(resolveTap(10, 0, 400, 'ltr'), 'prev')
  assert.equal(resolveTap(120, 0, 400, 'ltr'), 'prev')
  assert.equal(resolveTap(121, 0, 400, 'ltr'), 'next')
  assert.equal(resolveTap(390, 0, 400, 'ltr'), 'next')
})

test('tap zones MIRROR in right-to-left: the right edge goes back', () => {
  assert.equal(resolveTap(390, 0, 400, 'rtl'), 'prev')
  assert.equal(resolveTap(281, 0, 400, 'rtl'), 'prev')
  assert.equal(resolveTap(279, 0, 400, 'rtl'), 'next')
  assert.equal(resolveTap(10, 0, 400, 'rtl'), 'next')
})

test('tap zones are measured inside the stage (offset left) and survive a zero width', () => {
  assert.equal(resolveTap(500, 480, 360, 'ltr'), 'prev')    // 20 px into a stage that starts at x=480
  assert.equal(resolveTap(700, 480, 360, 'ltr'), 'next')
  assert.equal(resolveTap(5, 0, 0, 'ltr'), 'next')
})

/* ---- swipes ---- */
test('swipe: sideways moves between authors, forward = toward the start edge (mirrored in RTL)', () => {
  assert.equal(resolveSwipe({ dx: -120, dy: 6, dt: 400 }, 'ltr'), 'nextAuthor')
  assert.equal(resolveSwipe({ dx: 120, dy: -4, dt: 400 }, 'ltr'), 'prevAuthor')
  assert.equal(resolveSwipe({ dx: 120, dy: 4, dt: 400 }, 'rtl'), 'nextAuthor')
  assert.equal(resolveSwipe({ dx: -120, dy: 4, dt: 400 }, 'rtl'), 'prevAuthor')
})

test('swipe: down closes, up asks for the reply, small or diagonal drags do nothing', () => {
  assert.equal(resolveSwipe({ dx: 4, dy: 140, dt: 500 }), 'close')
  assert.equal(resolveSwipe({ dx: 2, dy: -100, dt: 500 }), 'up')
  assert.equal(resolveSwipe({ dx: 30, dy: 20, dt: 300 }), null)
  assert.equal(resolveSwipe({ dx: 90, dy: 90, dt: 300 }), null)       // diagonal
  assert.equal(resolveSwipe({ dx: 40, dy: 0, dt: 600 }), null)        // too short and slow
  assert.equal(resolveSwipe({ dx: -40, dy: 0, dt: 120 }), 'nextAuthor') // a quick flick needs less distance
})

test('press classification: tap, hold, swipe', () => {
  assert.equal(classifyPress({ downMs: 90, dx: 2, dy: 1 }), 'tap')
  assert.equal(classifyPress({ downMs: HOLD_MS + 20, dx: 1, dy: 0 }), 'hold')
  assert.equal(classifyPress({ downMs: 90, dx: 40, dy: 0 }), 'swipe')
  assert.equal(classifyPress({ downMs: 600, dx: 0, dy: 80 }), 'swipe')
})

/* ---- navigation: next, previous, finishing ---- */
const ctx3 = (over = {}) => ({ total: 3, counts: [2, 3, 1], seen: () => false, startAt: () => 0, ...over })

test('advance: next frame inside an author, then the next author, then DONE after the last author', () => {
  const c = ctx3()
  assert.deepEqual(advance({ a: 0, i: 0 }, c), { state: { a: 0, i: 1 } })
  assert.deepEqual(advance({ a: 0, i: 1 }, c), { state: { a: 1, i: 0 } })
  assert.deepEqual(advance({ a: 1, i: 2 }, c), { state: { a: 2, i: 0 } })
  assert.deepEqual(advance({ a: 2, i: 0 }, c), { done: true })           // the LAST frame of the LAST author finishes
})

test('advance: the next author starts on their first UNSEEN frame', () => {
  const c = ctx3({ startAt: (a) => (a === 1 ? 2 : 0) })
  assert.deepEqual(advance({ a: 0, i: 1 }, c), { state: { a: 1, i: 2 } })
})

test('auto-advance skips authors who are fully seen; a manual tap does not', () => {
  const seenAll1 = ctx3({ seen: (a) => a === 1 })           // author 1 is fully seen
  assert.deepEqual(advance({ a: 0, i: 1 }, seenAll1, { auto: true }), { state: { a: 2, i: 0 } })
  assert.deepEqual(advance({ a: 0, i: 1 }, seenAll1, { auto: false }), { state: { a: 1, i: 0 } })
  // every remaining author is seen → auto-advance FINISHES
  const seenRest = ctx3({ seen: (a) => a >= 1 })
  assert.deepEqual(advance({ a: 0, i: 1 }, seenRest, { auto: true }), { done: true })
})

test('advance: an author whose frames are not loaded yet is never skipped blind', () => {
  const c = ctx3({ counts: [2, undefined, 1], seen: () => true })
  assert.deepEqual(advance({ a: 0, i: 1 }, c, { auto: true }), { state: { a: 1, i: 0 } })
})

test('advance: an author with no frames left is skipped', () => {
  const c = ctx3({ counts: [1, 0, 2] })
  assert.deepEqual(advance({ a: 0, i: 0 }, c), { state: { a: 2, i: 0 } })
})

test('retreat: previous frame; restarts a frame that has played; first frame goes to the previous author', () => {
  const c = ctx3()
  assert.deepEqual(retreat({ a: 0, i: 1 }, c, 300), { state: { a: 0, i: 0 } })
  assert.deepEqual(retreat({ a: 0, i: 1 }, c, RESTART_WITHIN_MS + 500), { restart: true })
  assert.deepEqual(retreat({ a: 1, i: 0 }, c, 200), { state: { a: 0, i: 0 } })           // previous AUTHOR, first frame
  assert.deepEqual(retreat({ a: 1, i: 0 }, c, RESTART_WITHIN_MS + 1), { restart: true }) // played a while → restart first
  assert.deepEqual(retreat({ a: 0, i: 0 }, c, 100), { restart: true })                   // nothing before → restart
})

test('jumpAuthor: forward lands on the first unseen frame, back on the first; edges', () => {
  const c = ctx3({ startAt: (a) => (a === 2 ? 0 : 1) })
  assert.deepEqual(jumpAuthor({ a: 0, i: 1 }, 1, c), { state: { a: 1, i: 1 } })
  assert.deepEqual(jumpAuthor({ a: 1, i: 2 }, -1, c), { state: { a: 0, i: 0 } })
  assert.deepEqual(jumpAuthor({ a: 0, i: 0 }, -1, c), { stay: true })
  assert.deepEqual(jumpAuthor({ a: 2, i: 0 }, 1, c), { done: true })
})

test('startIndex: first unseen frame, or 0 when everything has been seen', () => {
  const frames = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.equal(startIndex(frames, f => f.id === 'a'), 1)
  assert.equal(startIndex(frames, f => f.id !== 'c'), 2)
  assert.equal(startIndex(frames, () => true), 0)
  assert.equal(startIndex([], () => false), 0)
})

/* ---- progress segments ---- */
test('segment fills: done before, live on the current, empty after', () => {
  assert.deepEqual(segmentFills(4, 2, 0.4), [1, 1, 0.4, 0])
  assert.deepEqual(segmentFills(3, 0, 0), [0, 0, 0])
  assert.deepEqual(segmentFills(2, 1, 9), [1, 1])          // clamped
  assert.deepEqual(segmentFills(2, 0, NaN), [0, 0])
})

/* ---- the clock ---- */
test('clock: runs while playing, banks time while held, resumes from the same instant', () => {
  const c = new PlaybackClock(5000)
  c.setRunning(true, 1000)
  assert.equal(Math.round(c.fraction(3000) * 100), 40)      // 2 s of 5 s
  c.setRunning(false, 3000)                                  // press-and-hold
  assert.equal(c.elapsed(9000), 2000)                        // frozen however long the hold lasts
  c.setRunning(true, 9000)
  assert.equal(c.remaining(10000), 2000)                     // 5 s - (2 s + 1 s)
  assert.equal(c.finished(12000), true)
})

test('clock: a video drives it with seek(); a restart zeroes it; the duration can arrive late', () => {
  const c = new PlaybackClock(15000)
  c.setRunning(true, 0)
  c.setDuration(20000)
  c.seek(10000, 500)
  assert.equal(c.fraction(500), 0.5)
  c.restart(600)
  assert.equal(c.elapsed(600), 0)
  c.setDuration(0)                                           // ignored
  assert.equal(c.durationMs, 20000)
})

test('shouldRun: held, buffering, a sheet, a hidden tab, typing a reply, an error or loading all stop the clock', () => {
  assert.equal(shouldRun({}), true)
  for (const k of ['held', 'buffering', 'hostPaused', 'hidden', 'replying', 'errored', 'loading']) assert.equal(shouldRun({ [k]: true }), false, k)
})

/* ---- seen batching ---- */
test('seen batcher: collects ids into ONE request per window and never resends', async () => {
  const calls = []
  let fire = null
  const b = createSeenBatcher({ send: async (ids) => { calls.push(ids) }, setTimer: (fn) => { fire = fn; return 1 }, clearTimer: () => { fire = null } })
  b.add('s1'); b.add('s2'); b.add('s1'); b.add(null)
  assert.equal(b.pendingCount, 2)
  await fire()
  assert.deepEqual(calls, [['s1', 's2']])
  b.add('s2'); b.add('s3')                                   // s2 already sent → ignored
  await b.flush()
  assert.deepEqual(calls, [['s1', 's2'], ['s3']])
  assert.equal(b.has('s3'), true)
})

test('seen batcher: a failed send retries once, then drops (never loops)', async () => {
  let attempts = 0
  const b = createSeenBatcher({ send: async () => { attempts++; throw new Error('offline') }, setTimer: () => 1, clearTimer: () => {} })
  b.add('x')
  await b.flush()
  assert.equal(b.pendingCount, 1)                            // queued for one retry
  await b.flush()
  assert.equal(b.pendingCount, 0)                            // dropped after the retry failed
  assert.equal(attempts, 2)
})

test('worthMarkingSeen: after 1 s of play, or once advanced past', () => {
  assert.equal(worthMarkingSeen(400), false)
  assert.equal(worthMarkingSeen(1000), true)
  assert.equal(worthMarkingSeen(100, true), true)
})

/* ---- the queue ---- */
const rows = [{ authorId: 'u1', author: { id: 'u1' }, at: 3, count: 2, unseen: true }, { authorId: 'u2', author: { id: 'u2' }, at: 2, count: 1, unseen: true }, { authorId: 'u3', author: { id: 'u3' }, at: 1, count: 1, unseen: false }]

test('buildQueue: mine leads, then the tray order; starts at the opened author', () => {
  const me = { id: 'me' }
  const { queue, start } = buildQueue({ me, hasMine: true, rows, startAuthorId: 'u2' })
  assert.deepEqual(queue.map(q => q.authorId), ['me', 'u1', 'u2', 'u3'])
  assert.equal(start, 2)
  assert.equal(queue[0].mine, true)
})

test('buildQueue: opening my own story plays mine first, then continues into the tray', () => {
  const me = { id: 'me' }
  const { queue, start } = buildQueue({ me, hasMine: true, rows, startAuthorId: 'me' })
  assert.equal(start, 0)
  assert.equal(queue.length, 4)
})

test('buildQueue: an author outside the tray (a profile or deep link) plays alone', () => {
  const { queue, start } = buildQueue({ me: { id: 'me' }, rows, startAuthorId: 'stranger' })
  assert.deepEqual(queue.map(q => q.authorId), ['stranger'])
  assert.equal(start, 0)
  assert.deepEqual(singleAuthorQueue('u9', { id: 'u9' }, { id: 'me' }).queue.map(q => q.authorId), ['u9'])
})

/* ---- a frame vanishes mid-view ---- */
test('afterRemoval: stays on the same slot, steps back when an earlier frame goes, moves on when the author is empty', () => {
  const c = { total: 3, counts: [3, 2, 1], seen: () => false, startAt: () => 0 }
  assert.deepEqual(afterRemoval({ a: 0, i: 1 }, c, 1), { state: { a: 0, i: 1 } })     // the current frame died → the next takes its slot
  assert.deepEqual(afterRemoval({ a: 0, i: 2 }, c, 2), { state: { a: 0, i: 1 } })     // the last frame died → clamp
  assert.deepEqual(afterRemoval({ a: 0, i: 2 }, c, 0), { state: { a: 0, i: 1 } })     // an earlier frame died → follow the same frame
  const one = { total: 2, counts: [1, 2], seen: () => false, startAt: () => 0 }
  assert.deepEqual(afterRemoval({ a: 0, i: 0 }, one, 0), { state: { a: 1, i: 0 } })   // author emptied → next author
  const last = { total: 1, counts: [1], seen: () => false, startAt: () => 0 }
  assert.deepEqual(afterRemoval({ a: 0, i: 0 }, last, 0), { done: true })              // everything gone → finish
})

test('quick reactions are the six requested, none yellow-themed names', () => {
  assert.deepEqual(QUICK_REACTIONS, ['❤️', '😂', '😮', '😢', '👏', '🔥'])
})

test('an author that has not loaded yet starts at PENDING_START and resolves to the first unseen frame later', () => {
  const c = ctx3({ startAt: (a) => (a === 1 ? PENDING_START : 0) })
  assert.deepEqual(advance({ a: 0, i: 1 }, c), { state: { a: 1, i: PENDING_START } })
  assert.deepEqual(jumpAuthor({ a: 0, i: 0 }, 1, c), { state: { a: 1, i: PENDING_START } })
  assert.deepEqual(jumpAuthor({ a: 2, i: 0 }, -1, c), { state: { a: 1, i: 0 } })      // going back never waits
  assert.deepEqual(advance({ a: 0, i: 1 }, ctx3({ startAt: () => 99.5 })), { state: { a: 1, i: 0 } })   // garbage → 0
})
