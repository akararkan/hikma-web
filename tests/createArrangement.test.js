// The post arrangement picker (Columns / Rows / Grid / Slides): the model, the publish payload, the PATCH body sent after
// the post exists, the draft helpers behind the layout panel, and the tile maths the feed draws from `layout.arrangement`.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  layoutKeysFor, defaultLayoutKey, activeLayoutKey, layoutFromKey, keyFromLayout, arrangementOf, pickedLayoutKey, storedLayoutKey,
  initLayoutDraft, setLayoutKey, resetLayoutDraft, isDefaultLayoutDraft, layoutResultOf, draftLayout, draftLayoutKey,
  layoutPatchBody,
} from '../src/lib/create/arrangement.js'
import { startArrangementSync } from '../src/lib/create/arrangementSync.js'
import { emptyFlow, makeItem, buildJobSpec } from '../src/lib/create/flow.js'
import { serializeDraft, deserializeDraft } from '../src/lib/create/draftStore.js'
import { move, removeAt } from '../src/lib/layoutDraft.js'
import { resolveMediaLayout } from '../src/lib/mediaLayout.js'
import { layoutFrom } from '../src/api/adapters.js'
import { serverJobBody } from '../src/lib/publish/runner.js'

const file = (name, type = 'image/jpeg') => ({ name, size: 1000, type })
const img = (name, width, height) => makeItem(file(name), { width, height })
const media = (width, height) => ({ type: 'IMAGE', url: 'blob:x', width, height })
const flowWith = (...items) => { const f = emptyFlow('POST'); f.items = items.map((it, position) => ({ ...it, position })); return f }
const near = (a, b) => Math.abs(a - b) < 0.002
const rects = (n, arrangement, extra = {}) => resolveMediaLayout(
  Array.from({ length: n }, () => media(1000, 1000)), { mode: n > 4 ? 'MOSAIC' : 'GRID', arrangement, ...extra }, 600,
).cells.map(c => c.rect)
const same = (got, want) => {
  assert.equal(got.length, want.length)
  got.forEach((r, i) => { const [x, y, w, h] = Array.isArray(want[i]) ? want[i] : [want[i].x, want[i].y, want[i].w, want[i].h]; assert.ok(near(r.x, x) && near(r.y, y) && near(r.w, w) && near(r.h, h), `tile ${i}: ${JSON.stringify(r)} ≠ ${JSON.stringify(want[i])}`) })
}

/* ---------------------------------------------------------------- the model (same rules as mobile's composeLayout.ts) */
test('picker options: none for one item, no Grid under four, all four from four', () => {
  assert.deepEqual(layoutKeysFor(0), [])
  assert.deepEqual(layoutKeysFor(1), [])
  assert.deepEqual(layoutKeysFor(2), ['COLUMNS', 'ROWS', 'SLIDES'])
  assert.deepEqual(layoutKeysFor(3), ['COLUMNS', 'ROWS', 'SLIDES'])
  assert.deepEqual(layoutKeysFor(4), ['COLUMNS', 'ROWS', 'GRID', 'SLIDES'])
  assert.deepEqual(layoutKeysFor(10), ['COLUMNS', 'ROWS', 'GRID', 'SLIDES'])
})

test('default: a tall first picture → Columns; wide, square, barely tall or unknown → Rows', () => {
  assert.equal(defaultLayoutKey({ width: 1080, height: 1350 }), 'COLUMNS')
  assert.equal(defaultLayoutKey({ width: 1600, height: 900 }), 'ROWS')
  assert.equal(defaultLayoutKey({ width: 1000, height: 1000 }), 'ROWS')
  assert.equal(defaultLayoutKey({ width: 1000, height: 1040 }), 'ROWS')      // within 5 % of square
  assert.equal(defaultLayoutKey({ width: null, height: null }), 'ROWS')
  assert.equal(defaultLayoutKey(null), 'ROWS')
})

test('the pick is kept only while it applies to the item count', () => {
  const tall = { width: 900, height: 1600 }
  assert.equal(activeLayoutKey('GRID', 4, tall), 'GRID')
  assert.equal(activeLayoutKey('GRID', 3, tall), 'COLUMNS')                 // Grid needs four: back to the default
  assert.equal(activeLayoutKey('SLIDES', 2, tall), 'SLIDES')
  assert.equal(activeLayoutKey(null, 2, tall), 'COLUMNS')
  assert.equal(activeLayoutKey('MOSAIC', 6, tall), 'COLUMNS')               // not a picker key
  assert.equal(activeLayoutKey('ROWS', 1, tall), null)
})

test('key → server mode + arrangement: tiles are GRID up to four and MOSAIC above; Slides is CAROUSEL', () => {
  assert.deepEqual(layoutFromKey('COLUMNS', 2), { mode: 'GRID', arrangement: 'COLUMNS' })
  assert.deepEqual(layoutFromKey('ROWS', 4), { mode: 'GRID', arrangement: 'ROWS' })
  assert.deepEqual(layoutFromKey('ROWS', 5), { mode: 'MOSAIC', arrangement: 'ROWS' })
  assert.deepEqual(layoutFromKey('GRID', 4), { mode: 'GRID', arrangement: null })
  assert.deepEqual(layoutFromKey('GRID', 7), { mode: 'MOSAIC', arrangement: null })
  assert.deepEqual(layoutFromKey('SLIDES', 3), { mode: 'CAROUSEL', arrangement: null })
  assert.deepEqual(layoutFromKey(null, 3), { mode: 'CAROUSEL', arrangement: null })
  assert.deepEqual(layoutFromKey('ROWS', 1), { mode: 'SINGLE', arrangement: null })
})

test('a stored layout reads back as a key; unknown arrangements are automatic', () => {
  assert.equal(keyFromLayout({ mode: 'CAROUSEL' }, 3), 'SLIDES')
  assert.equal(keyFromLayout({ mode: 'GRID', arrangement: 'ROWS' }, 3), 'ROWS')
  assert.equal(keyFromLayout({ mode: 'mosaic', arrangement: 'columns' }, 6), 'COLUMNS')
  assert.equal(keyFromLayout({ mode: 'GRID' }, 4), 'GRID')
  assert.equal(keyFromLayout({ mode: 'GRID' }, 3), null)                    // an automatic 3-tile grid is not a picker option
  assert.equal(keyFromLayout({ mode: null }, 3), null)
  assert.equal(keyFromLayout(null, 3), null)
  assert.equal(arrangementOf('AUTO'), null)
  assert.equal(arrangementOf('rows'), 'ROWS')
  // an explicit "no pick" beats what the mode says; an object from before the picker is read by its mode
  assert.equal(storedLayoutKey({ layoutKey: null, mode: 'GRID', arrangement: 'ROWS' }, 3), null)
  assert.equal(storedLayoutKey({ mode: 'GRID', arrangement: 'ROWS' }, 3), 'ROWS')
})

/* ---------------------------------------------------------------- flow → publish payload */
test('publish payload: several items send mode + arrangement from the default key, exactly the fields mobile sends', () => {
  const tallFirst = flowWith(img('a.jpg', 1080, 1350), img('b.jpg', 1600, 900), img('c.jpg', 1000, 1000))
  assert.deepEqual(buildJobSpec(tallFirst, 'k').payload.layout, { mode: 'GRID', frameMode: 'FIRST', tileFocal: null, arrangement: 'COLUMNS' })
  const wideFirst = flowWith(img('b.jpg', 1600, 900), img('a.jpg', 1080, 1350))
  assert.deepEqual(buildJobSpec(wideFirst, 'k').payload.layout, { mode: 'GRID', frameMode: 'FIRST', tileFocal: null, arrangement: 'ROWS' })
})

test('publish payload: the pick wins; Grid and Slides carry no arrangement; five or more tiles are a MOSAIC', () => {
  const four = flowWith(img('a.jpg', 1080, 1350), img('b.jpg', 1000, 1000), img('c.jpg', 1000, 1000), img('d.jpg', 1000, 1000))
  assert.deepEqual(buildJobSpec({ ...four, layoutKey: 'ROWS' }, 'k').payload.layout, { mode: 'GRID', frameMode: 'FIRST', tileFocal: null, arrangement: 'ROWS' })
  const grid = buildJobSpec({ ...four, layoutKey: 'GRID' }, 'k').payload.layout
  assert.deepEqual(grid, { mode: 'GRID', frameMode: 'FIRST', tileFocal: null })
  assert.equal('arrangement' in grid, false)
  const slides = buildJobSpec({ ...four, layoutKey: 'SLIDES' }, 'k').payload.layout
  assert.deepEqual(slides, { mode: 'CAROUSEL', frameMode: 'FIRST', tileFocal: null })
  const six = flowWith(...Array.from({ length: 6 }, (_, i) => img(`${i}.jpg`, 1000, 1000)))
  assert.deepEqual(buildJobSpec({ ...six, layoutKey: 'COLUMNS' }, 'k').payload.layout, { mode: 'MOSAIC', frameMode: 'FIRST', tileFocal: null, arrangement: 'COLUMNS' })
  assert.equal(buildJobSpec({ ...six, layoutKey: 'GRID' }, 'k').payload.layout.mode, 'MOSAIC')
  // a Grid pick with three items no longer applies: the default for the first item is sent
  const three = { ...four, items: four.items.slice(0, 3), layoutKey: 'GRID' }
  assert.deepEqual(buildJobSpec(three, 'k').payload.layout, { mode: 'GRID', frameMode: 'FIRST', tileFocal: null, arrangement: 'COLUMNS' })
})

test('publish payload: one item is untouched (no arrangement, the flow\'s own mode); reels and stories carry no layout', () => {
  const one = flowWith(img('a.jpg', 1080, 1350))
  assert.deepEqual(buildJobSpec({ ...one, layoutKey: 'ROWS' }, 'k').payload.layout, { mode: null, frameMode: 'FIRST', tileFocal: null })
  const reel = emptyFlow('REEL'); reel.items = [makeItem(file('v.mp4', 'video/mp4'), { width: 720, height: 1280 })]
  assert.equal(buildJobSpec(reel, 'k').payload.layout, undefined)
})

test('publish payload: the layout panel\'s result still decides order, fit and frame shape; an older result keeps its mode', () => {
  const f = flowWith(img('a.jpg', 1080, 1350), img('b.jpg', 1600, 900))
  // written before the picker existed: no layoutKey → read by its mode
  f.layoutResult = { mode: 'CAROUSEL', frameMode: 'TALLEST', tileFocal: null, items: [{ sourceIndex: 1, fitMode: 'FILL', focal: { x: 0.3, y: 0.3 } }, { sourceIndex: 0, fitMode: 'FIT', focal: { x: 0.5, y: 0.5 } }] }
  const spec = buildJobSpec(f, 'k')
  assert.deepEqual(spec.payload.layout, { mode: 'CAROUSEL', frameMode: 'TALLEST', tileFocal: null })
  assert.deepEqual(spec.payload.items.map(i => i.name), ['b.jpg', 'a.jpg'])
  // the default follows the FINAL first item (b.jpg is wide → Rows) once the result says "no pick"
  f.layoutResult = { ...f.layoutResult, layoutKey: null }
  assert.equal(buildJobSpec(f, 'k').payload.layout.arrangement, 'ROWS')
  assert.equal(pickedLayoutKey({ ...f, layoutKey: 'COLUMNS' }), 'COLUMNS')
})

test('the server-job body keeps working: mode + frameMode only (the publish-job API has no arrangement)', () => {
  const f = flowWith(img('a.jpg', 1080, 1350), img('b.jpg', 1600, 900))
  const spec = buildJobSpec(f, 'k')
  const job = { kind: 'POST', payload: spec.payload, items: spec.payload.items.map(() => ({ bytesTotal: 1000, hash: null })) }
  assert.deepEqual(serverJobBody(job).layout, { mode: 'GRID', frameMode: 'FIRST' })
})

test('drafts: the pick survives save and reopen', () => {
  const f = { ...flowWith(img('a.jpg', 1080, 1350), img('b.jpg', 1600, 900)), layoutKey: 'SLIDES' }
  const back = deserializeDraft(JSON.parse(JSON.stringify(serializeDraft(f, 1))))
  assert.equal(back.layoutKey, 'SLIDES')
  assert.equal(buildJobSpec({ ...back, items: f.items }, 'k').payload.layout.mode, 'CAROUSEL')
  assert.equal(emptyFlow('POST').layoutKey, null)
})

/* ---------------------------------------------------------------- the PATCH sent once the post exists */
test('PATCH body: mode, frameMode, arrangement (AUTO when none) and per-item fit + focal by position', () => {
  const f = flowWith(img('a.jpg', 1080, 1350), img('b.jpg', 1600, 900))
  const payload = buildJobSpec(f, 'k').payload
  assert.deepEqual(layoutPatchBody(payload), {
    mode: 'GRID', frameMode: 'FIRST', arrangement: 'COLUMNS',
    items: [{ position: 0, fitMode: 'FIT', focal: { x: 0.5, y: 0.5 } }, { position: 1, fitMode: 'FIT', focal: { x: 0.5, y: 0.5 } }],
  })
  const slides = buildJobSpec({ ...f, layoutKey: 'SLIDES' }, 'k').payload
  assert.equal(layoutPatchBody(slides).arrangement, 'AUTO')
  assert.equal(layoutPatchBody(slides).mode, 'CAROUSEL')
  // a CAROUSEL never carries a tile arrangement, whatever the payload says
  assert.equal(layoutPatchBody({ ...slides, layout: { ...slides.layout, arrangement: 'ROWS' } }).arrangement, 'AUTO')
})

test('PATCH body: nothing to send for one item, a reel, a missing mode — or, after a server job, no arrangement', () => {
  const f = flowWith(img('a.jpg', 1080, 1350), img('b.jpg', 1600, 900))
  const tiles = buildJobSpec(f, 'k').payload
  const slides = buildJobSpec({ ...f, layoutKey: 'SLIDES' }, 'k').payload
  assert.equal(layoutPatchBody(buildJobSpec(flowWith(img('a.jpg', 1080, 1350)), 'k').payload), null)
  assert.equal(layoutPatchBody({ ...tiles, target: 'REEL' }), null)
  assert.equal(layoutPatchBody({ ...tiles, layout: { mode: null, frameMode: 'FIRST' } }), null)
  assert.equal(layoutPatchBody(null), null)
  assert.equal(layoutPatchBody(slides, { viaServerJob: true }), null)        // the job already set CAROUSEL
  assert.equal(layoutPatchBody(tiles, { viaServerJob: true }).arrangement, 'COLUMNS')
})

function fakeManager(jobs) {
  const listeners = new Set()
  return { list: () => jobs, subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn) }, emit: () => listeners.forEach(fn => fn()), listeners }
}
const memKv = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) } }
const tick = () => new Promise(r => setTimeout(r, 0))

test('sync: one PATCH per published post job, once it has a post id — never before, never twice, never for other kinds', async () => {
  const payload = buildJobSpec(flowWith(img('a.jpg', 1080, 1350), img('b.jpg', 1600, 900)), 'k').payload
  const job = { id: 'j1', kind: 'POST', state: 'UPLOADING', targetId: null, serverId: null, payload }
  const story = { id: 'j2', kind: 'STORY', state: 'PUBLISHED', targetId: 's1', payload: { target: 'STORY', items: [] } }
  const m = fakeManager([job, story])
  const calls = []
  const saved = []
  const kv = memKv()
  const stop = startArrangementSync({ manager: m, kv, userId: 'u1', patch: async (id, body) => { calls.push([id, body]); return { id } }, onSaved: (p, j) => saved.push([p.id, j.id]) })
  await tick()
  assert.equal(calls.length, 0)                       // still uploading
  job.state = 'PUBLISHED'; job.targetId = 'p9'
  m.emit(); m.emit()
  await tick()
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'p9')
  assert.equal(calls[0][1].arrangement, 'COLUMNS')
  assert.deepEqual(saved, [['p9', 'j1']])
  m.emit()
  await tick()
  assert.equal(calls.length, 1)
  stop()
  assert.equal(m.listeners.size, 0)
  // a reload (new sync, same storage) does not send it again
  startArrangementSync({ manager: fakeManager([job]), kv, userId: 'u1', patch: async (id, body) => { calls.push([id, body]) } })
  await tick()
  assert.equal(calls.length, 1)
})

test('sync: a failed PATCH is swallowed (the post is already published) and not retried; a held post is patched too', async () => {
  const payload = buildJobSpec(flowWith(img('a.jpg', 1600, 900), img('b.jpg', 1600, 900)), 'k').payload
  const job = { id: 'j1', kind: 'POST', state: 'MODERATION_PENDING', targetId: 'p1', serverId: 'srv', payload }
  const m = fakeManager([job])
  let n = 0
  let saved = 0
  startArrangementSync({ manager: m, kv: memKv(), patch: async () => { n += 1; throw new Error('500') }, onSaved: () => { saved += 1 } })
  await tick()
  m.emit()
  await tick()
  assert.equal(n, 1)
  assert.equal(saved, 0)
})

/* ---------------------------------------------------------------- the layout panel's draft */
test('layout draft: opens on the default for the first item, the mode follows the key, the result reports both', () => {
  const items = [media(1080, 1350), media(1600, 900), media(1000, 1000), media(1000, 1000)]
  let d = initLayoutDraft(items, {})
  assert.equal(d.layoutKey, null)
  assert.equal(draftLayoutKey(d, items), 'COLUMNS')
  assert.deepEqual(draftLayout(d, items), { mode: 'GRID', frameMode: 'FIRST', arrangement: 'COLUMNS' })
  assert.equal(d.mode, 'GRID')
  assert.equal(isDefaultLayoutDraft(d, items), true)

  d = setLayoutKey(d, items, 'SLIDES')
  assert.equal(d.mode, 'CAROUSEL')
  assert.equal(isDefaultLayoutDraft(d, items), false)
  let r = layoutResultOf(d, items)
  assert.deepEqual([r.mode, r.arrangement, r.layoutKey], ['CAROUSEL', null, 'SLIDES'])
  assert.deepEqual(r.items.map(i => i.fitMode), ['FIT', 'FIT', 'FIT', 'FIT'])

  d = setLayoutKey(d, items, 'ROWS')
  r = layoutResultOf(d, items)
  assert.deepEqual([r.mode, r.arrangement, r.layoutKey], ['GRID', 'ROWS', 'ROWS'])
  assert.deepEqual(r.items.map(i => i.fitMode), ['FILL', 'FILL', 'FILL', 'FILL'])     // tiles fill their cell

  // reopening with that result restores the pick
  assert.equal(draftLayoutKey(initLayoutDraft(items, r), items), 'ROWS')
  // reset: back to the default for the first item
  d = resetLayoutDraft(d, items)
  assert.equal(d.layoutKey, null)
  assert.equal(draftLayoutKey(d, items), 'COLUMNS')
  assert.equal(isDefaultLayoutDraft(d, items), true)
})

test('layout draft: reordering moves the default with the first item; removing items drops Grid, then the picker', () => {
  const items = [media(1080, 1350), media(1600, 900), media(1000, 1000), media(1000, 1000)]
  let d = initLayoutDraft(items, {})
  d = move(d, 1, 0)                                                         // the wide one is first now
  assert.equal(draftLayoutKey(d, items), 'ROWS')
  assert.equal(layoutResultOf(d, items).layoutKey, null)                    // still not a pick

  d = setLayoutKey(d, items, 'GRID')
  assert.deepEqual(draftLayout(d, items), { mode: 'GRID', frameMode: 'FIRST', arrangement: null })
  d = removeAt(d, 3)
  assert.equal(draftLayoutKey(d, items), 'ROWS')                            // Grid needs four
  assert.equal(draftLayout(d, items).arrangement, 'ROWS')
  d = removeAt(removeAt(d, 2), 1)
  assert.equal(draftLayoutKey(d, items), null)
  assert.equal(draftLayout(d, items).arrangement, null)
  assert.equal('layoutKey' in layoutResultOf(d, items), false)

  // an unknown or unavailable key is not stored
  assert.equal(setLayoutKey(initLayoutDraft(items.slice(0, 2), {}), items, 'GRID').layoutKey, null)
  // a server layout (edit) reads back
  assert.equal(draftLayoutKey(initLayoutDraft(items, { mode: 'GRID', arrangement: 'ROWS' }), items), 'ROWS')
  assert.equal(draftLayoutKey(initLayoutDraft(items, { mode: 'CAROUSEL' }), items), 'SLIDES')
})

test('five or more: the draft is a MOSAIC whatever tile key is picked', () => {
  const items = Array.from({ length: 6 }, () => media(1000, 1000))
  const d = setLayoutKey(initLayoutDraft(items, {}), items, 'COLUMNS')
  assert.deepEqual(draftLayout(d, items), { mode: 'MOSAIC', frameMode: 'FIRST', arrangement: 'COLUMNS' })
  assert.equal(d.mode, 'MOSAIC')
})

/* ---------------------------------------------------------------- the tiles the feed draws from layout.arrangement */
test('layout maths, two items: Columns = side by side, Rows = one above the other', () => {
  same(rects(2, 'COLUMNS'), [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]])
  same(rects(2, 'ROWS'), [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]])
})

test('layout maths, three items: Columns = one tall + two stacked; Rows = one wide + two under it', () => {
  same(rects(3, 'COLUMNS'), [[0, 0, 0.5, 1], [0.5, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]])
  same(rects(3, 'ROWS'), [[0, 0, 1, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]])
})

test('layout maths, four items: Columns = two-thirds + a column of three; Rows = two-thirds + a row of three; none = 2 x 2', () => {
  const T = 1 / 3
  same(rects(4, 'COLUMNS'), [[0, 0, 2 * T, 1], [2 * T, 0, T, T], [2 * T, T, T, T], [2 * T, 2 * T, T, T]])
  same(rects(4, 'ROWS'), [[0, 0, 1, 2 * T], [0, 2 * T, T, T], [T, 2 * T, T, T], [2 * T, 2 * T, T, T]])
  same(rects(4, null), [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]])
  same(rects(4, 'DIAGONAL'), rects(4, null))                                // an unknown value is the automatic grid
})

test('layout maths: the frame stays square, six items show four tiles with +2, and RTL mirrors the columns', () => {
  const six = resolveMediaLayout(Array.from({ length: 6 }, () => media(1000, 1000)), { mode: 'MOSAIC', arrangement: 'ROWS' }, 600)
  assert.equal(six.mode, 'MOSAIC')
  assert.equal(six.frameRatio, 1)
  assert.equal(six.cells.length, 4)
  assert.equal(six.cells[3].overflowCount, 2)
  same(six.cells.map(c => c.rect), rects(4, 'ROWS'))
  const T = 1 / 3
  same(rects(4, 'COLUMNS', { rtl: true }), [[T, 0, 2 * T, 1], [0, 0, T, T], [0, T, T, T], [0, 2 * T, T, T]])
  // a carousel ignores the arrangement
  const car = resolveMediaLayout([media(1000, 1000), media(1000, 1000)], { mode: 'CAROUSEL', arrangement: 'ROWS' }, 600)
  assert.equal(car.mode, 'CAROUSEL')
})

test('the server\'s layout.arrangement reaches the renderer: COLUMNS / ROWS kept, anything else is automatic', () => {
  assert.equal(layoutFrom({ mode: 'GRID', frameMode: 'FIRST', frameRatio: 1, version: 2, arrangement: 'ROWS' }).arrangement, 'ROWS')
  assert.equal(layoutFrom({ mode: 'MOSAIC', arrangement: 'COLUMNS' }).arrangement, 'COLUMNS')
  assert.equal(layoutFrom({ mode: 'GRID', arrangement: 'AUTO' }).arrangement, null)
  assert.equal(layoutFrom({ mode: 'GRID' }).arrangement, null)
})
