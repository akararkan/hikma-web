import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeDetents, normalizeDetents, nearestIndex, snapTarget, rubberBand, dragHeight, dragOwner, cycleDetent,
  isPanelWidth, createSheetStack, keyboardDetent, keyboardInset, visibleHeight, FLICK_VELOCITY, PANEL_MIN_WIDTH, MAX_SHEET_DEPTH,
} from '../src/lib/sheetSnap.js'
import { acquireHostPause, isHostPaused, hostPauseDepth, subscribeHostPause, resetHostPause, pauseMedia } from '../src/lib/sheetHost.js'

test('normalizeDetents keeps known names in canonical order and defaults to fit', () => {
  assert.deepEqual(normalizeDetents(['full', 'fit', 'half', 'full']), ['fit', 'half', 'full'])
  assert.deepEqual(normalizeDetents(['nope']), ['fit'])
  assert.deepEqual(normalizeDetents(undefined), ['fit'])
  assert.deepEqual(normalizeDetents('half'), ['half'])
})

test('computeDetents: half is 50 %, full is 92 %, fit is the content height clamped to full', () => {
  const s = computeDetents({ viewportH: 800, contentH: 300, detents: ['fit', 'half', 'full'] })
  assert.deepEqual(s.map(x => x.name), ['fit', 'half', 'full'])
  assert.deepEqual(s.map(x => x.px), [300, 400, 736])
  const tall = computeDetents({ viewportH: 800, contentH: 5000, detents: ['fit'] })
  assert.equal(tall[0].px, 736)      // never taller than full (below the status bar)
})

test('computeDetents merges detents closer than the minimum gap (the bigger meaning wins)', () => {
  const s = computeDetents({ viewportH: 800, contentH: 395, detents: ['fit', 'half'] })   // fit 395 vs half 400
  assert.equal(s.length, 1)
  assert.equal(s[0].name, 'half')
})

test('nearestIndex picks the closest stop', () => {
  const stops = [{ px: 300 }, { px: 400 }, { px: 736 }]
  assert.equal(nearestIndex(310, stops), 0)
  assert.equal(nearestIndex(560, stops), 1)   // 560 is closer to 400 (160) than 736 (176)
  assert.equal(nearestIndex(700, stops), 2)
})

test('snapTarget: slow drag lands on the nearest stop', () => {
  const stops = [{ px: 300 }, { px: 400 }, { px: 736 }]
  assert.deepEqual(snapTarget({ height: 420, velocity: 50, stops }), { action: 'snap', index: 1 })
})

test('snapTarget: a fast flick snaps in the flick direction, one stop at a time', () => {
  const stops = [{ px: 300 }, { px: 400 }, { px: 736 }]
  assert.deepEqual(snapTarget({ height: 410, velocity: FLICK_VELOCITY + 100, stops }), { action: 'snap', index: 2 })     // up
  // down: from just above `half` the next lower stop is `half`; from exactly on `half` it is `fit`
  assert.deepEqual(snapTarget({ height: 410, velocity: -(FLICK_VELOCITY + 100), stops }), { action: 'snap', index: 1 })
  assert.deepEqual(snapTarget({ height: 400, velocity: -(FLICK_VELOCITY + 100), stops }), { action: 'snap', index: 0 })
})

test('snapTarget: dismiss below the lowest stop (dragged far, or flicked down) — only when dismissible', () => {
  const stops = [{ px: 300 }, { px: 736 }]
  assert.equal(snapTarget({ height: 150, velocity: 0, stops }).action, 'dismiss')
  assert.equal(snapTarget({ height: 300, velocity: -900, stops }).action, 'dismiss')
  assert.equal(snapTarget({ height: 150, velocity: 0, stops, dismissible: false }).action, 'snap')
  assert.equal(snapTarget({ height: 150, velocity: -900, stops, dismissible: false }).index, 0)
})

test('rubberBand: zero at the limit, increasing, never past max', () => {
  assert.equal(rubberBand(0), 0)
  assert.ok(rubberBand(40) > 0)
  assert.ok(rubberBand(200) > rubberBand(40))
  assert.ok(rubberBand(100000, 96) <= 96)
})

test('dragHeight is free between the stops and damped outside them', () => {
  const stops = [{ px: 300 }, { px: 736 }]
  assert.equal(dragHeight(500, stops), 500)
  assert.ok(dragHeight(900, stops) > 736 && dragHeight(900, stops) < 900)
  assert.ok(dragHeight(200, stops) < 300 && dragHeight(200, stops) > 100)
})

test('dragOwner: a downward drag scrolls the content first, then moves the sheet at scroll top', () => {
  assert.equal(dragOwner({ scrollTop: 120, dy: 30, atTopStop: true }), 'content')
  assert.equal(dragOwner({ scrollTop: 0, dy: 30, atTopStop: true }), 'sheet')
})

test('dragOwner: an upward drag grows the sheet first; only at the highest stop does it scroll', () => {
  assert.equal(dragOwner({ scrollTop: 0, dy: -30, atTopStop: false }), 'sheet')
  assert.equal(dragOwner({ scrollTop: 0, dy: -30, atTopStop: true }), 'content')
})

test('cycleDetent walks collapsed → half → full → collapsed over the allowed names', () => {
  const all = ['fit', 'half', 'full']
  assert.equal(cycleDetent('fit', all), 'half')
  assert.equal(cycleDetent('half', all), 'full')
  assert.equal(cycleDetent('full', all), 'fit')
  assert.equal(cycleDetent('half', ['half', 'full']), 'full')
  assert.equal(cycleDetent('fit', ['fit']), 'fit')
})

test('isPanelWidth switches at 840 px', () => {
  assert.equal(isPanelWidth(PANEL_MIN_WIDTH - 1), false)
  assert.equal(isPanelWidth(PANEL_MIN_WIDTH), true)
  assert.equal(isPanelWidth('1280'), true)
})

test('the stack refuses a third nested sheet (max depth 2) and releases cleanly', () => {
  const st = createSheetStack()
  assert.equal(MAX_SHEET_DEPTH, 2)
  assert.equal(st.open('a'), 'a')
  assert.equal(st.open('b'), 'b')
  assert.equal(st.open('c'), null)
  assert.equal(st.depth(), 2)
  assert.equal(st.isTop('b'), true)
  st.close('b')
  assert.equal(st.isTop('a'), true)
  assert.equal(st.open('c'), 'c')
})

test('keyboard: a field grows the sheet to its top stop; closing restores the previous stop', () => {
  const up = keyboardDetent({ keyboardOpen: true, current: 'half', saved: null, allowed: ['half', 'full'] })
  assert.deepEqual(up, { detent: 'full', saved: 'half' })
  const again = keyboardDetent({ keyboardOpen: true, current: 'full', saved: 'half', allowed: ['half', 'full'] })
  assert.equal(again.saved, 'half')              // the FIRST detent is what is restored
  const down = keyboardDetent({ keyboardOpen: false, current: 'full', saved: 'half', allowed: ['half', 'full'] })
  assert.deepEqual(down, { detent: 'half', saved: null })
})

test('keyboardInset ignores browser chrome and reports a real keyboard', () => {
  assert.equal(keyboardInset({ innerHeight: 800, visualViewport: { height: 780, offsetTop: 0 } }), 0)
  assert.equal(keyboardInset({ innerHeight: 800, visualViewport: { height: 500, offsetTop: 0 } }), 300)
  assert.equal(keyboardInset({ innerHeight: 800 }), 0)
  assert.equal(visibleHeight({ innerHeight: 800, visualViewport: { height: 500 } }), 500)
})

test('host pause: counts nested sheets, notifies, and releases idempotently', () => {
  resetHostPause()
  const seen = []
  const off = subscribeHostPause(p => seen.push(p))
  const r1 = acquireHostPause()
  const r2 = acquireHostPause()
  assert.equal(isHostPaused(), true)
  assert.equal(hostPauseDepth(), 2)
  r1(); r1()                                      // second call is a no-op
  assert.equal(isHostPaused(), true)
  r2()
  assert.equal(isHostPaused(), false)
  assert.deepEqual(seen, [true, true, true, false])
  off()
})

test('pauseMedia pauses only what was playing and resumes exactly that', () => {
  const mk = (paused) => ({ paused, ended: false, isConnected: true, calls: [], pause() { this.paused = true; this.calls.push('pause') }, play() { this.paused = false; this.calls.push('play'); return Promise.resolve() } })
  const playing = mk(false)
  const alreadyPaused = mk(true)
  const root = { querySelectorAll: () => [playing, alreadyPaused] }
  const resume = pauseMedia(root)
  assert.deepEqual(playing.calls, ['pause'])
  assert.deepEqual(alreadyPaused.calls, [])
  resume()
  assert.deepEqual(playing.calls, ['pause', 'play'])
  assert.deepEqual(alreadyPaused.calls, [])       // the user's own pause is respected
})
