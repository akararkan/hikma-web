// resolveMediaLayout + the media geometry (create-flow brief §6). Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  resolveMediaLayout, availableFits, availableModes, carouselFrameRatio, resolveGridTile, layoutPayload, fromServerLayout, toLayoutItems,
} from '../src/lib/mediaLayout.js'
import {
  ratioOf, classifyRatio, clampFrameRatio, frameSize, containBox, coverCrop, focalToObjectPosition, dragFocal, nudgeFocal,
  splitParts, splitCrop, clampZoom, clampPan, maxPan, viewerContentSize, zoomAround, stepIndex, keyDelta, scrollLeftFor,
  indexFromScroll, panProgress, decodedWindow, isTooSmall, clampFocal,
} from '../src/lib/mediaGeometry.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const V = JSON.parse(fs.readFileSync(path.join(here, '../src/lib/__fixtures__/layout-adapter-vectors.json'), 'utf8'))
const EPS = 1e-3

/** subset match: numbers within EPS, objects/arrays by the keys the vector names. */
function match(actual, expected, where) {
  if (expected === null) return assert.equal(actual, null, where)
  if (typeof expected === 'number') return assert.ok(Math.abs(actual - expected) <= EPS, `${where}: ${actual} ≠ ${expected}`)
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), `${where}: expected an array`)
    return expected.forEach((e, i) => match(actual[i], e, `${where}[${i}]`))
  }
  if (expected && typeof expected === 'object') {
    assert.ok(actual && typeof actual === 'object', `${where}: expected an object`)
    return Object.keys(expected).forEach(k => match(actual[k], expected[k], `${where}.${k}`))
  }
  assert.equal(actual, expected, where)
}

test('the vectors file has at least 30 cases', () => assert.ok(V.cases.length >= 30))

for (const c of V.cases) {
  test(`layout: ${c.name}`, () => {
    const out = resolveMediaLayout(c.items, { viewportHeight: V.defaults.viewportHeight, ...c.options }, c.containerWidth ?? V.defaults.containerWidth)
    const e = c.expect
    for (const k of ['mode', 'treatment', 'frameRatio', 'frameWidth', 'frameHeight', 'outsideRange', 'itemCount']) {
      if (k in e) match(out[k], e[k], k)
    }
    if ('cellCount' in e) assert.equal(out.cells.length, e.cellCount, 'cellCount')
    if (e.cellTreatments) assert.deepEqual(out.cells.map(x => x.treatment), e.cellTreatments, 'cellTreatments')
    if (e.cellBackdrops) assert.deepEqual(out.cells.map(x => x.backdrop), e.cellBackdrops, 'cellBackdrops')
    if (e.cells) match(out.cells, e.cells, 'cells')
  })
}

test('layout: nothing is ever stretched or upscaled — a FIT picture fills at most one side of its frame', () => {
  for (const [w, h] of [[1080, 1920], [4000, 1000], [3000, 3000], [1000, 6000], [900, 1600]]) {
    const out = resolveMediaLayout([{ kind: 'IMAGE', width: w, height: h }], {}, 600)
    const b = out.cells[0].contentBox
    assert.ok(Math.max(b.w, b.h) <= 1 + 1e-9 && Math.min(b.w, b.h) > 0)
    assert.ok(b.w === 1 || b.h === 1 || out.treatment === 'ORIGINAL')
  }
})

test('layout: deterministic — the same input gives the same output (composer and feed agree)', () => {
  const items = [{ kind: 'IMAGE', width: 1080, height: 1920 }, { kind: 'VIDEO', width: 1920, height: 1080 }]
  assert.deepEqual(resolveMediaLayout(items, { frameMode: 'TALLEST' }, 480), resolveMediaLayout(items, { frameMode: 'TALLEST' }, 480))
})

test('layout: inputs are not mutated', () => {
  const items = [{ kind: 'IMAGE', width: 1080, height: 1920, fitMode: 'FILL', focal: { x: 0.2, y: 0.9 } }]
  const copy = JSON.parse(JSON.stringify(items))
  resolveMediaLayout(items, { mode: 'GRID' }, 600)
  assert.deepEqual(items, copy)
})

test('availableFits: nothing to choose inside the range; tall gets Expand, very wide gets Pan', () => {
  assert.deepEqual(availableFits({ width: 1000, height: 1000 }), ['ORIGINAL'])
  assert.deepEqual(availableFits({ width: 1080, height: 1920 }), ['FIT', 'FILL', 'EXPAND'])
  assert.deepEqual(availableFits({ width: 2100, height: 900 }), ['FIT', 'FILL'])
  assert.deepEqual(availableFits({ width: 4000, height: 1000 }), ['FIT', 'FILL', 'PAN'])
  assert.deepEqual(availableFits({ width: 1000, height: 6000 }, { enableSplit: true }), ['FIT', 'FILL', 'EXPAND', 'SPLIT'])
})

test('availableModes by item count', () => {
  assert.deepEqual(availableModes(1), ['SINGLE'])
  assert.deepEqual(availableModes(3), ['CAROUSEL', 'GRID'])
  assert.deepEqual(availableModes(5), ['CAROUSEL', 'MOSAIC'])
})

test('layoutPayload / fromServerLayout round-trip; legacy posts (no layout) return null', () => {
  const items = [{ kind: 'IMAGE', width: 1080, height: 1920, fitMode: 'FILL', focal: { x: 0.3, y: 0.6 } }, { kind: 'IMAGE', width: 1000, height: 1000 }]
  const p = layoutPayload(items, { frameMode: 'SQUARE' }, 600)
  assert.equal(p.mode, 'CAROUSEL'); assert.equal(p.frameMode, 'SQUARE'); assert.equal(p.frameRatio, 1); assert.equal(p.version, 1)
  assert.deepEqual(p.items[0], { fitMode: 'FILL', focal: { x: 0.3, y: 0.6 } })
  assert.equal(fromServerLayout(null, items), null)
  const back = fromServerLayout({ mode: 'CAROUSEL', frameMode: 'FIRST' }, [{ type: 'IMAGE', width: 10, height: 20, fitMode: 'FILL' }, { type: 'VIDEO', width: 30, height: 10 }])
  assert.equal(back.items[1].kind, 'VIDEO'); assert.equal(back.items[0].fitMode, 'FILL')
})

test('profile grid tile: fixed 3:4 shape, only the tile is cropped; the focal point moves it', () => {
  const wide = resolveGridTile({ width: 2000, height: 1000 })
  assert.equal(wide.ratio, 0.75)
  assert.ok(Math.abs(wide.crop.w - 0.375) < EPS && wide.crop.h === 1)
  const left = resolveGridTile({ width: 2000, height: 1000 }, { focal: { x: 0, y: 0.5 } })
  assert.equal(left.crop.x, 0)
  const same = resolveGridTile({ width: 3000, height: 4000 })
  assert.deepEqual(same.crop, { x: 0, y: 0, w: 1, h: 1 })
})

/* ------------------------------------------------------------------ geometry */

test('ratioOf: size, aspectRatio, "w/h" string, number; bad input → null', () => {
  assert.equal(ratioOf({ width: 100, height: 50 }), 2)
  assert.equal(ratioOf({ aspectRatio: 0.8 }), 0.8)
  assert.equal(ratioOf({ ratio: '16/10' }), 1.6)
  assert.equal(ratioOf({ ratio: 1.25 }), 1.25)
  assert.equal(ratioOf({ width: 0, height: 10 }), null)
  assert.equal(ratioOf(null), null)
})

test('classifyRatio boundaries', () => {
  assert.equal(classifyRatio(0.75), 'INSIDE'); assert.equal(classifyRatio(0.7499), 'TALL')
  assert.equal(classifyRatio(1.91), 'INSIDE'); assert.equal(classifyRatio(1.911), 'WIDE')
  assert.equal(classifyRatio(2.5), 'WIDE'); assert.equal(classifyRatio(2.51), 'VERY_WIDE')
  assert.equal(clampFrameRatio(0.3), 0.75); assert.equal(clampFrameRatio(5), 1.91); assert.equal(clampFrameRatio(1.2), 1.2)
})

test('frameSize: width narrows (not the ratio) when the 80 % viewport cap bites', () => {
  assert.deepEqual(frameSize(0.75, 600, 900), { width: 540, height: 720 })
  assert.deepEqual(frameSize(2, 600, 900), { width: 600, height: 300 })
  assert.equal(frameSize(0.75, 600, 400).height, 320)          // 80 % of a 400 px viewport
})

test('containBox / coverCrop', () => {
  assert.deepEqual(containBox(2, 1), { w: 1, h: 0.5 })
  assert.deepEqual(containBox(0.5, 1), { w: 0.5, h: 1 })
  const c = coverCrop(2, 1, { x: 1, y: 0.5 })             // focal at the far right edge can't pull the window past it
  assert.ok(Math.abs(c.x - 0.5) < EPS && Math.abs(c.w - 0.5) < EPS)
  assert.deepEqual(coverCrop(1, 1, { x: 0.1, y: 0.1 }), { x: 0, y: 0, w: 1, h: 1 })
})

test('focalToObjectPosition reproduces the crop in CSS percentages', () => {
  assert.deepEqual(focalToObjectPosition(2, 1, { x: 0.5, y: 0.5 }), { x: 50, y: 50 })
  assert.deepEqual(focalToObjectPosition(2, 1, { x: 0, y: 0 }), { x: 0, y: 50 })
  assert.deepEqual(focalToObjectPosition(0.5, 1, { x: 0.5, y: 1 }), { x: 50, y: 100 })
})

test('dragFocal: dragging the picture right moves the window left, clamped to the picture', () => {
  const f0 = { x: 0.5, y: 0.5 }
  const f1 = dragFocal(f0, 100, 0, 400, 400, 2, 1)         // c.w = .5 → window x moves by -100/400*.5 = -.125
  assert.ok(Math.abs(f1.x - 0.375) < EPS && f1.y === 0.5)
  const edge = dragFocal({ x: 0.25, y: 0.5 }, 1000, 0, 400, 400, 2, 1)
  assert.ok(Math.abs(edge.x - 0.25) < EPS)                 // already at the left edge
  assert.deepEqual(dragFocal(f0, 50, 50, 400, 400, 1, 1), f0)   // nothing to move when nothing is cropped
})

test('nudgeFocal: arrow keys step the window; other keys do nothing', () => {
  const f = nudgeFocal({ x: 0.5, y: 0.5 }, 'ArrowRight', 2, 1)
  assert.ok(Math.abs(f.x - 0.55) < EPS)
  assert.deepEqual(nudgeFocal({ x: 0.5, y: 0.5 }, 'Enter', 2, 1), { x: 0.5, y: 0.5 })
  assert.deepEqual(clampFocal({ x: 3, y: -2 }), { x: 1, y: 0 })
})

test('splitParts / splitCrop', () => {
  assert.equal(splitParts(0.1667), 5); assert.equal(splitParts(4), 3); assert.equal(splitParts(1), 1)
  assert.equal(splitParts(0.01), 10)                                       // capped at the item limit
  assert.deepEqual(splitCrop(0.1667, 1, 5), { x: 0, y: 0.2, w: 1, h: 0.2 })
  assert.deepEqual(splitCrop(4, 2, 4), { x: 0.5, y: 0, w: 0.25, h: 1 })
})

test('zoom and pan clamp (viewer): zoom 1..4, pan never shows an empty edge', () => {
  assert.equal(clampZoom(0.2), 1); assert.equal(clampZoom(9), 4)
  assert.equal(maxPan(800, 1, 800), 0); assert.equal(maxPan(800, 2, 800), 400)
  assert.deepEqual(clampPan({ x: 999, y: -999 }, 2, { w: 800, h: 600 }, { w: 800, h: 600 }), { x: 400, y: -300 })
  assert.deepEqual(viewerContentSize(2, 1000, 800), { w: 1000, h: 500 })
  assert.deepEqual(viewerContentSize(0.5, 1000, 800), { w: 400, h: 800 })
  const z = zoomAround({ zoom: 1, pan: { x: 0, y: 0 } }, 2, { x: 100, y: 0 }, { w: 800, h: 600 }, { w: 800, h: 600 })
  assert.equal(z.zoom, 2); assert.equal(z.pan.x, -100)                      // the point under the pointer stays put
  assert.deepEqual(zoomAround({ zoom: 2, pan: { x: 50, y: 50 } }, 1, { x: 0, y: 0 }, { w: 800, h: 600 }, { w: 800, h: 600 }), { zoom: 1, pan: { x: 0, y: 0 } })
})

test('carousel index math is direction-aware', () => {
  assert.equal(stepIndex(0, -1, 5), 0); assert.equal(stepIndex(4, 1, 5), 4); assert.equal(stepIndex(4, 1, 5, true), 0); assert.equal(stepIndex(0, -1, 5, true), 4)
  assert.equal(keyDelta('ArrowRight', false), 1); assert.equal(keyDelta('ArrowRight', true), -1)
  assert.equal(keyDelta('ArrowLeft', true), 1); assert.equal(keyDelta('Enter', true), 0)
  assert.equal(scrollLeftFor(2, 300, false), 600); assert.equal(scrollLeftFor(2, 300, true), -600)
  assert.equal(indexFromScroll(-610, 300, 5), 2); assert.equal(indexFromScroll(610, 300, 5), 2); assert.equal(indexFromScroll(99999, 300, 5), 4)
  assert.equal(panProgress(-500, 1500, 500), 0.5); assert.equal(panProgress(0, 500, 500), 0)
  assert.equal(carouselFrameRatio([1.5, 0.8], 'TALLEST'), 0.8)
})

test('memory rule: at most three decoded full-size images around the current one', () => {
  assert.deepEqual(decodedWindow(0, 10), [0, 1]); assert.deepEqual(decodedWindow(5, 10), [4, 5, 6]); assert.deepEqual(decodedWindow(9, 10), [8, 9])
  assert.ok(decodedWindow(5, 10).length <= 3)
})

test('isTooSmall flags small pictures only when the size is known', () => {
  assert.equal(isTooSmall({ width: 400, height: 300 }), true); assert.equal(isTooSmall({ width: 2000, height: 1500 }), false); assert.equal(isTooSmall({}), false)
})

/* ------------------------------------------------------------------ the layout sheet's draft state */
import {
  initDraft, draftItems, setFit, setFocal, setAlt, setMode, move, removeAt, reset, isDefault, resultOf, sanitizeFit, normalizeMode, cycleOption, layoutSummary, effectiveFit,
} from '../src/lib/layoutDraft.js'

const IT = (w, h, extra = {}) => ({ type: 'IMAGE', width: w, height: h, ...extra })

test('draft: only offered fits are kept; null = auto; inside the range (one item) there is nothing to choose', () => {
  assert.equal(sanitizeFit(IT(1000, 1000), 'FILL'), null)
  assert.equal(sanitizeFit(IT(1080, 1920), 'EXPAND'), 'EXPAND')
  assert.equal(sanitizeFit(IT(2100, 900), 'EXPAND'), null)           // wide, not tall
  assert.equal(sanitizeFit(IT(4000, 1000), 'PAN'), 'PAN')
  assert.equal(sanitizeFit(IT(4000, 1000), 'SPLIT'), null)           // split is off until enabled
  assert.equal(sanitizeFit(IT(4000, 1000), 'SPLIT', { enableSplit: true }), 'SPLIT')
  assert.equal(sanitizeFit(IT(1000, 1000), 'FILL', { multi: true }), 'FILL')   // 2+ items: Fit or Fill, whatever the shape
  assert.equal(sanitizeFit(IT(1080, 1920), 'EXPAND', { multi: true }), null)
  assert.equal(sanitizeFit(IT(1000, 1000), null), null)
})

test('draft: an auto item is Fit in a single / carousel and Fill in a grid cell — and saved explicitly', () => {
  assert.equal(effectiveFit(null, 'CAROUSEL'), 'FIT'); assert.equal(effectiveFit(null, 'GRID'), 'FILL'); assert.equal(effectiveFit(null, 'MOSAIC'), 'FILL')
  assert.equal(effectiveFit('FIT', 'GRID'), 'FIT')
  const items = [IT(1000, 1000), IT(1000, 1000)]
  const grid = setMode(initDraft(items, {}), 'GRID')
  assert.deepEqual(resultOf(grid).items.map(x => x.fitMode), ['FILL', 'FILL'])      // never left for the server to default
  assert.deepEqual(resultOf(initDraft(items, {})).items.map(x => x.fitMode), ['FIT', 'FIT'])
  const p = layoutPayload(items, { mode: 'GRID' }, 600)
  assert.deepEqual(p.items.map(x => x.fitMode), ['FILL', 'FILL'])
  // the preview of an auto draft in a grid is the same Fill the feed will draw
  const out = resolveMediaLayout(toLayoutItems(draftItems(items, grid)), { mode: 'GRID' }, 600)
  assert.deepEqual(out.cells.map(c => c.treatment), ['FILL', 'FILL'])
})

test('draft: normalizeMode follows the item count', () => {
  assert.equal(normalizeMode('GRID', 1), 'SINGLE'); assert.equal(normalizeMode('GRID', 6), 'MOSAIC')
  assert.equal(normalizeMode('MOSAIC', 3), 'GRID'); assert.equal(normalizeMode(undefined, 3), 'CAROUSEL')
})

test('draft: init → edit → result keeps source indexes through reorder and removal', () => {
  const items = [IT(1000, 1000), IT(1080, 1920), IT(1000, 1250), IT(2000, 1000), IT(1000, 1000)]
  let d = initDraft(items, { mode: 'MOSAIC' })
  assert.equal(d.mode, 'MOSAIC'); assert.equal(d.order.length, 5)
  d = setFit(d, items, 1, 'FILL'); assert.equal(d.order[1].fitMode, 'FILL')
  d = setFocal(d, 1, { x: 0.2, y: 9 }); assert.deepEqual(d.order[1].focal, { x: 0.2, y: 1 })
  d = setAlt(d, 0, 'x'.repeat(2000)); assert.equal(d.order[0].altText.length, 1000)
  d = move(d, 4, 0); assert.deepEqual(d.order.map(o => o.src), [4, 0, 1, 2, 3])
  d = removeAt(d, 0)
  assert.equal(d.order.length, 4); assert.equal(d.mode, 'GRID')          // 4 items: a mosaic becomes a grid
  const r = resultOf(d)
  assert.deepEqual(r.items.map(x => x.sourceIndex), [0, 1, 2, 3])
  assert.equal(r.items[1].fitMode, 'FILL'); assert.equal(r.items[0].fitMode, 'FILL')   // the rest are auto → Fill in a grid
  assert.equal(draftItems(items, d)[1].fitMode, 'FILL')
})

test('draft: cannot remove the last item; move ignores bad indexes; reset keeps order and alt text', () => {
  const items = [IT(1000, 1000), IT(1080, 1920)]
  let d = initDraft(items, {})
  d = setAlt(setFit(d, items, 1, 'FILL'), 1, 'a cat')
  assert.equal(isDefault(d), false)
  const r = reset(d)
  assert.equal(isDefault(r), true); assert.equal(r.order[1].altText, 'a cat'); assert.equal(r.mode, 'CAROUSEL')
  assert.equal(move(d, 0, 5), d)
  const one = removeAt(d, 0)
  assert.equal(one.order.length, 1); assert.equal(removeAt(one, 0), one)
  assert.equal(setMode(initDraft(items, {}), 'GRID').mode, 'GRID')
})

test('draft: cycleOption wraps; layoutSummary names the layout', () => {
  assert.equal(cycleOption(['FIT', 'FILL', 'EXPAND'], 'EXPAND', 1), 'FIT'); assert.equal(cycleOption(['FIT', 'FILL'], 'FIT', -1), 'FILL')
  assert.equal(layoutSummary([IT(1000, 1000)], null), 'ORIGINAL')
  assert.equal(layoutSummary([IT(1080, 1920)], { items: [{ fitMode: 'FILL' }] }), 'FILL')
  assert.equal(layoutSummary([IT(1, 1), IT(1, 1), IT(1, 1)], { mode: 'GRID' }), 'GRID')
})

test('draft: the item cap is enforced at init', () => {
  const many = Array.from({ length: 14 }, () => IT(1000, 1000))
  assert.equal(initDraft(many, {}).order.length, 10)
})

/* ------------------------------------------------------------------ video coordination and prefs */
import { claimPlayback, releasePlayback, activePlayback, resetPlayback } from '../src/lib/videoCoordinator.js'
import { formatDuration, reelEligible } from '../src/lib/mediaPrefs.js'

test('one video plays at a time: a new claim pauses the previous one', () => {
  resetPlayback()
  const calls = []
  claimPlayback('a', () => calls.push('a')); claimPlayback('b', () => calls.push('b'))
  assert.deepEqual(calls, ['a']); assert.equal(activePlayback(), 'b')
  claimPlayback('b', () => calls.push('b2'))            // same owner re-claiming does not pause itself
  assert.deepEqual(calls, ['a'])
  releasePlayback('a'); assert.equal(activePlayback(), 'b')
  releasePlayback('b'); assert.equal(activePlayback(), null)
})

test('formatDuration and reelEligible', () => {
  assert.equal(formatDuration(14200), '0:14'); assert.equal(formatDuration(65000), '1:05'); assert.equal(formatDuration(3725000), '1:02:05')
  assert.equal(reelEligible({ type: 'VIDEO', width: 1080, height: 1920, durationMs: 30000 }), true)
  assert.equal(reelEligible({ type: 'VIDEO', width: 1080, height: 1920, durationMs: 200000 }), false)
  assert.equal(reelEligible({ type: 'VIDEO', width: 1920, height: 1080 }), false)
  assert.equal(reelEligible({ type: 'IMAGE', width: 1080, height: 1920 }), false)
})
