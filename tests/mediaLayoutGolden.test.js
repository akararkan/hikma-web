// Part D — resolveMediaLayout, the SERVER contract run in the web app (copy of the mobile test; same vectors, same core).
// Part D — resolveMediaLayout.
//   1. GOLDEN vectors (docs/create/layout-vectors.json) — the server contract, authored by an independent port and
//      shared with nibras-backend (Java MediaLayout) and the web app. Run through toGolden() below.
//   2. GEOMETRY vectors (docs/create/layout-geometry-vectors.json) — image rects, crops, pan, slices.
//   3. Pure-helper tests.
// Run: node --test src/shared/lib/__tests__/mediaLayout.test.mjs     (LAYOUT_VECTORS=<file> to point at another golden file)
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import {
  resolveMediaLayout, measureItem, clampRatio, isInsideRange, cropWindow, splitCount, validateLayoutChoice,
  availableSingleOptions, acceptedSingleOptions, pageIndexFromOffset, pageOffsetForIndex, panProgress, clampFocal,
  focalAfterDrag, LAYOUT_LIMITS,
} from '../src/lib/mediaLayoutCore.js'

const here = dirname(fileURLToPath(import.meta.url))
const docs = resolve(here, '../src/lib/__fixtures__')
const goldenFile = resolve(docs, 'layout-golden-vectors.json')
const golden = JSON.parse(readFileSync(goldenFile, 'utf8'))
const geometry = JSON.parse(readFileSync(resolve(docs, 'layout-geometry-vectors.json'), 'utf8')).vectors

/* ───────────── 1. golden vectors ───────────── */

const round = (n, d) => Math.round(n * 10 ** d) / 10 ** d

/** Map our richer result onto the server's cell shape (CREATE_FLOW.md §7.4). */
function toGolden(res) {
  const single = res.mode === 'SINGLE'
  const tiles = res.mode === 'GRID' || res.mode === 'MOSAIC'
  return {
    mode: res.mode,
    option: res.option,
    frameRatio: res.frameRatio,
    frameHeight: round(res.frameHeight, 1),
    cells: res.cells.map((c, i) => ({
      index: i,
      fit: c.fit === 'FILL' || c.fit === 'PAN' ? 'FILL' : 'FIT',
      backdrop: c.backdrop ? 'BLUR' : 'NONE',
      rect: tiles ? [c.rect.x / res.frameWidth, c.rect.y / res.frameHeight, c.rect.width / res.frameWidth, c.rect.height / res.frameHeight] : null,
      part: c.slice ? [c.visible.x, c.visible.y, c.visible.w, c.visible.h] : null,
      fade: !!c.fade,
      tapToExpand: single && res.expandOnTap,
      moreCount: c.plus ?? null,
      panDistance: c.pan ? round(c.pan.maxOffset, 1) : null,
    })),
    autoplayIndex: res.autoplayCell,
    suggestReel: res.suggestReel,
  }
}

function matchGolden(actual, expected, path) {
  if (expected === null) return assert.equal(actual, null, path)
  if (typeof expected === 'number') {
    assert.equal(typeof actual, 'number', `${path}: expected a number, got ${actual}`)
    const tol = /frameHeight|panDistance/.test(path) ? 0.06 : 0.0006
    return assert.ok(Math.abs(actual - expected) <= tol, `${path}: ${actual} ≉ ${expected}`)
  }
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual) && actual.length === expected.length, `${path}: length ${actual?.length} ≠ ${expected.length}`)
    return expected.forEach((e, i) => matchGolden(actual[i], e, `${path}[${i}]`))
  }
  if (typeof expected === 'object') {
    for (const k of Object.keys(expected)) matchGolden(actual[k], expected[k], `${path}.${k}`)
    return
  }
  assert.equal(actual, expected, path)
}

for (const c of golden.cases) {
  test(`golden: ${c.name}`, () => {
    const { items, options = {}, containerWidth, viewportHeight } = c.input
    if (c.expectedError) {
      const verdict = validateLayoutChoice(items, options)
      assert.ok(verdict, `the server rejects this (${c.expectedError}) — validateLayoutChoice must too`)
      assert.equal(verdict.code, c.expectedError)
      return
    }
    assert.equal(validateLayoutChoice(items, options), null, 'a valid choice must pass pre-flight')
    const res = resolveMediaLayout(items, { ...options, viewportHeight, gap: 0 }, containerWidth)
    assert.deepEqual(res.fallbacks, [], 'a valid choice needs no fallback')
    matchGolden(toGolden(res), c.expected, 'result')
  })
}

test('the golden file declares the constants this port uses', () => {
  const k = golden.constants
  assert.equal(k.minRatio, LAYOUT_LIMITS.minRatio)
  assert.equal(k.maxRatio, LAYOUT_LIMITS.maxRatio)
  assert.equal(k.panThreshold, LAYOUT_LIMITS.panRatio)
  assert.equal(k.maxFrameHeightShare, LAYOUT_LIMITS.maxFrameHeightFraction)
  assert.equal(k.sameShapeEps, LAYOUT_LIMITS.sameShapeEps)
  assert.equal(k.referenceWidth, LAYOUT_LIMITS.referenceWidth)
  assert.equal(k.referenceViewportHeight, LAYOUT_LIMITS.referenceViewportHeight)
  assert.equal(k.reelMaxSeconds * 1000, LAYOUT_LIMITS.reelMaxDurationMs)
})

/* ───────────── 2. geometry vectors ───────────── */

const TOL = 0.01
function subset(actual, expected, path) {
  if (expected === null) return assert.equal(actual, null, path)
  if (typeof expected === 'number') {
    assert.equal(typeof actual, 'number', `${path}: expected a number, got ${actual}`)
    return assert.ok(Math.abs(actual - expected) <= TOL, `${path}: ${actual} ≉ ${expected}`)
  }
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), `${path}: expected an array`)
    if (path.endsWith('cells')) {
      assert.ok(actual.length >= expected.length, `${path}: only ${actual.length} cells`)
      expected.forEach((e, i) => subset(actual[i], e, `${path}[${i}]`))
      return
    }
    return assert.deepEqual(actual, expected, path)
  }
  if (typeof expected === 'object') {
    assert.ok(actual && typeof actual === 'object', `${path}: expected an object`)
    for (const k of Object.keys(expected)) subset(actual[k], expected[k], `${path}.${k}`)
    return
  }
  assert.equal(actual, expected, path)
}

for (const v of geometry) {
  test(`geometry: ${v.name}`, () => {
    const r = resolveMediaLayout(v.items, v.options, v.containerWidth)
    const { cellCount, ...rest } = v.expect
    if (cellCount !== undefined) assert.equal(r.cells.length, cellCount, 'cell count')
    subset(r, rest, 'result')
  })
}

test('there are enough vectors covering every layout family', () => {
  assert.ok(geometry.length >= 30)
  assert.ok(golden.cases.length >= 50)
  const modes = new Set(geometry.map(v => v.expect.mode).filter(Boolean))
  for (const m of ['SINGLE', 'CAROUSEL', 'GRID', 'MOSAIC']) assert.ok(modes.has(m), m)
})

/* ───────────── 3. properties and helpers ───────────── */

test('the function is pure: same input, same output, input untouched', () => {
  const items = [{ kind: 'IMAGE', width: 1080, height: 1920 }, { kind: 'VIDEO', width: 1000, height: 1000 }]
  const snap = JSON.stringify(items)
  const a = resolveMediaLayout(items, { viewportHeight: 900 }, 390)
  const b = resolveMediaLayout(items, { viewportHeight: 900 }, 390)
  assert.deepEqual(a, b)
  assert.equal(JSON.stringify(items), snap)
})

test('no cell is ever stretched: every image rect keeps the source ratio', () => {
  const sizes = [[1080, 1920], [1920, 1080], [600, 3600], [4000, 1000], [1000, 1000], [3000, 4000], [2100, 900]]
  for (const [w, h] of sizes) for (const fit of ['FIT', 'FILL', 'EXPAND', 'PAN', 'SPLIT']) {
    const r = resolveMediaLayout([{ kind: 'IMAGE', width: w, height: h, fitMode: fit }], { viewportHeight: 900 }, 390)
    for (const c of r.cells) assert.ok(Math.abs(c.image.width / c.image.height - w / h) < 0.01 * (w / h) + 0.01, `${w}x${h} ${fit}`)
  }
})

test('no frame is ever taller than 80% of the viewport', () => {
  const sizes = [[1080, 1920], [1920, 1080], [600, 3600], [4000, 1000], [1000, 1000], [3000, 4000], [2100, 900], [800, 1000]]
  for (const vh of [500, 700, 844, 1200]) for (const W of [320, 390, 768]) {
    const max = vh * 0.8 + 0.01
    for (const [w, h] of sizes) for (const fit of ['FIT', 'FILL', 'EXPAND', 'PAN', 'SPLIT']) {
      const r = resolveMediaLayout([{ kind: 'IMAGE', width: w, height: h, fitMode: fit }], { viewportHeight: vh }, W)
      assert.ok(r.frameHeight <= max, `${w}x${h} ${fit} W${W} vh${vh}: ${r.frameHeight}`)
      assert.ok(r.frameWidth <= W + 0.01)
    }
    for (const mode of ['CAROUSEL', 'GRID', 'MOSAIC']) {
      const n = mode === 'MOSAIC' ? 6 : 4
      const items = Array.from({ length: n }, () => ({ kind: 'IMAGE', width: 1000, height: 1000 }))
      const r = resolveMediaLayout(items, { viewportHeight: vh, mode }, W)
      assert.ok(r.frameHeight <= max, `${mode} W${W} vh${vh}`)
    }
  }
})

test('FIT never crops; FILL never leaves empty sides', () => {
  for (const [w, h] of [[1080, 1920], [2100, 900], [600, 3600]]) {
    const fit = resolveMediaLayout([{ kind: 'IMAGE', width: w, height: h }], { viewportHeight: 900 }, 390).cells[0]
    assert.deepEqual(fit.visible, { x: 0, y: 0, w: 1, h: 1 })
    assert.ok(fit.image.width <= fit.rect.width + 0.01 && fit.image.height <= fit.rect.height + 0.01)
    const fill = resolveMediaLayout([{ kind: 'IMAGE', width: w, height: h, fitMode: 'FILL' }], { viewportHeight: 900 }, 390).cells[0]
    assert.ok(fill.image.width >= fill.rect.width - 0.01 && fill.image.height >= fill.rect.height - 0.01)
  }
})

test('boundaries of the accepted range', () => {
  assert.equal(isInsideRange(0.75), true)
  assert.equal(isInsideRange(1.91), true)
  assert.equal(isInsideRange(0.7), false)
  assert.equal(isInsideRange(1.92), false)
  assert.equal(clampRatio(0.2), LAYOUT_LIMITS.minRatio)
  assert.equal(clampRatio(5), LAYOUT_LIMITS.maxRatio)
  assert.equal(clampRatio(1.2), 1.2)
})

test('measureItem applies orientation and flags unknown sizes', () => {
  assert.equal(measureItem({ kind: 'IMAGE', width: 4000, height: 3000, orientation: 6 }).ratio, 0.75)
  assert.equal(measureItem({ kind: 'IMAGE', width: 4000, height: 3000, orientation: 2 }).ratio, 4 / 3)
  assert.deepEqual(measureItem({ kind: 'IMAGE', width: 0, height: 5 }), { width: 1, height: 1, ratio: 1, known: false })
  assert.equal(measureItem(null).known, false)
})

test('a null or empty size / focal falls back instead of becoming 0', () => {
  assert.equal(measureItem({ kind: 'IMAGE', width: null, height: null }).known, false)
  assert.deepEqual(clampFocal({ x: null, y: '' }), { x: 0.5, y: 0.5 })
})

test('cropWindow centres on the focal point and clamps to the image', () => {
  assert.deepEqual(cropWindow(0.5625, 0.75, { x: 0.5, y: 0.5 }), { x: 0, y: 0.125, w: 1, h: 0.75 })
  assert.equal(cropWindow(0.5625, 0.75, { x: 0.5, y: 0 }).y, 0)
  assert.equal(cropWindow(0.5625, 0.75, { x: 0.5, y: 1 }).y, 0.25)
  const wide = cropWindow(3, 1.91, { x: 1, y: 0.5 })
  assert.ok(Math.abs(wide.x + wide.w - 1) < 0.002)
  assert.deepEqual(cropWindow(1, 1, null), { x: 0, y: 0, w: 1, h: 1 })
})

test('splitCount keeps every slice inside the accepted range (server: ceil(0.75/r) | ceil(r/1.91))', () => {
  for (const r of [0.1, 1 / 6, 0.3, 0.5, 0.7, 2.6, 3, 4, 6, 8, 12]) {
    const n = splitCount(r)
    const slice = r < 0.75 ? n * r : r / n
    assert.ok(slice >= 0.75 - 1e-6 && slice <= 1.91 + 1e-6, `${r} → ${n} slices of ${slice}`)
  }
  assert.equal(splitCount(1 / 6), 5)
  assert.equal(splitCount(0.7), 2)
  assert.equal(splitCount(4), 3)
  assert.equal(splitCount(0.001, 10), 10)   // capped by the item limit: slices may then fall outside the range
  assert.equal(splitCount(0.05), 10)
})

test('options per shape (§6.3, §6.4): accepted vs offered', () => {
  const m = r => ({ width: r * 1000, height: 1000, ratio: r, known: true })
  assert.deepEqual(acceptedSingleOptions(m(1), false), [])
  assert.deepEqual(acceptedSingleOptions(m(0.6), false), ['FIT', 'FILL', 'EXPAND', 'SPLIT'])
  assert.deepEqual(availableSingleOptions(m(0.6), false), ['FIT', 'FILL', 'EXPAND'])
  assert.deepEqual(availableSingleOptions(m(0.6), false, { split: true }), ['FIT', 'FILL', 'EXPAND', 'SPLIT'])
  assert.deepEqual(availableSingleOptions(m(2.1), false, { split: true }), ['FIT', 'FILL'])
  assert.deepEqual(availableSingleOptions(m(2.5), false, { split: true }), ['FIT', 'FILL'])
  assert.deepEqual(availableSingleOptions(m(3), false), ['FIT', 'FILL', 'PAN'])
  assert.deepEqual(availableSingleOptions(m(3), false, { split: true }), ['FIT', 'FILL', 'PAN', 'SPLIT'])
  assert.deepEqual(availableSingleOptions(m(0.4), true, { split: true }), ['FIT', 'FILL'])
})

test('validateLayoutChoice mirrors the server (LAYOUT_INVALID)', () => {
  const img = (w, h) => ({ kind: 'IMAGE', width: w, height: h })
  const vid = (w, h) => ({ kind: 'VIDEO', width: w, height: h })
  assert.equal(validateLayoutChoice([img(1000, 1000)], { option: 'FILL' }), null)
  assert.equal(validateLayoutChoice([img(1080, 1920)], { option: 'EXPAND' }), null)
  assert.equal(validateLayoutChoice([img(1080, 1920)], { option: 'SPLIT' }), null)
  assert.equal(validateLayoutChoice([img(4000, 1000)], { option: 'PAN' }), null)
  assert.equal(validateLayoutChoice([img(1000, 1000)], { option: 'EXPAND' })?.code, 'LAYOUT_INVALID')
  assert.equal(validateLayoutChoice([vid(1080, 1920)], { option: 'EXPAND' })?.code, 'LAYOUT_INVALID')
  assert.equal(validateLayoutChoice([img(2000, 1000)], { option: 'PAN' })?.code, 'LAYOUT_INVALID')
  assert.equal(validateLayoutChoice([img(0, 100)], {})?.reason, 'ITEM_SIZE_MISSING')
  const five = Array.from({ length: 5 }, () => img(1000, 1000))
  assert.equal(validateLayoutChoice(five, { mode: 'GRID' })?.code, 'LAYOUT_INVALID')
  assert.equal(validateLayoutChoice(five, { mode: 'MOSAIC' }), null)
  assert.equal(validateLayoutChoice(five.slice(0, 4), { mode: 'MOSAIC' })?.code, 'LAYOUT_INVALID')
  assert.equal(validateLayoutChoice(five.slice(0, 2), { mode: 'SINGLE' })?.code, 'LAYOUT_INVALID')
})

test('carousel index math, LTR and mirrored', () => {
  assert.equal(pageIndexFromOffset(0, 400, 5), 0)
  assert.equal(pageIndexFromOffset(430, 400, 5), 1)
  assert.equal(pageIndexFromOffset(9999, 400, 5), 4)
  assert.equal(pageIndexFromOffset(-50, 400, 5), 0)
  assert.equal(pageIndexFromOffset(0, 400, 5, true), 4)
  assert.equal(pageIndexFromOffset(1600, 400, 5, true), 0)
  assert.equal(pageOffsetForIndex(2, 400, 5), 800)
  assert.equal(pageOffsetForIndex(2, 400, 5, true), 800)
  assert.equal(pageOffsetForIndex(0, 400, 5, true), 1600)
  assert.equal(pageOffsetForIndex(99, 400, 5), 1600)
  assert.equal(pageIndexFromOffset(5, 0, 5), 0)
})

test('pan progress and focal clamping', () => {
  assert.equal(panProgress(0, 800), 0)
  assert.equal(panProgress(400, 800), 0.5)
  assert.equal(panProgress(9999, 800), 1)
  assert.equal(panProgress(10, 0), 0)
  assert.deepEqual(clampFocal({ x: 2, y: -1 }), { x: 1, y: 0 })
  assert.deepEqual(clampFocal(null), { x: 0.5, y: 0.5 })
})

test('dragging the image in a FILL cell moves the focal point the opposite way and stays clamped', () => {
  const visible = { x: 0, y: 0.125, w: 1, h: 0.75 }
  const cell = { width: 400, height: 533.333 }
  const imgH = cell.height / visible.h
  const up = focalAfterDrag(visible, cell, 0, -imgH * 0.05)
  assert.ok(up.y > 0.5)
  const down = focalAfterDrag(visible, cell, 0, imgH * 5)
  assert.equal(down.y, 0.375)           // window pinned to the top: y 0 + h/2
  const sideways = focalAfterDrag(visible, cell, 300, 0)
  assert.equal(sideways.x, 0.5)          // nothing to reveal horizontally
})
