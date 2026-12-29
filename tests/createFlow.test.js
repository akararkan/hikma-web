import test from 'node:test'
import assert from 'node:assert/strict'
import {
  STEPS, flowRoute, firstStep, nextStep, prevStep, stepIndex, kindFromSlug, validatePicked, moveItem, removeItem, makeItem, ratioLabel,
  insideFeedRange, needsLayoutOptions, shareCheck, stepCheck, hasWork, emptyFlow, buildJobSpec, idempotencyKeyFor, LIMITS, isVideoLike,
} from '../src/lib/create/flow.js'
import { createDraftStore, serializeDraft, deserializeDraft } from '../src/lib/create/draftStore.js'
import { applyLayoutResult, toLayoutInputs, effectiveItems } from '../src/lib/create/layoutApply.js'
import { memoryKv, memoryBlobs } from '../src/lib/publish/store.js'
import { CREATE_STRINGS, createText } from '../src/lib/createStrings.js'

const f = (name, size = 1000, type = 'image/jpeg') => ({ name, size, type })

test('routes and steps follow the brief (3 flows, ordered steps, RTL-neutral indices)', () => {
  assert.deepEqual(STEPS.POST, ['pick', 'edit', 'layout', 'details'])
  assert.deepEqual(STEPS.REEL, ['record', 'edit', 'details'])
  assert.deepEqual(STEPS.STORY, ['camera', 'edit', 'audience'])
  assert.equal(flowRoute('POST', 'pick'), '/create/post/pick')
  assert.equal(firstStep('REEL'), 'record')
  assert.equal(nextStep('POST', 'pick'), 'edit')
  assert.equal(nextStep('POST', 'details'), null)
  assert.equal(prevStep('POST', 'pick'), null)
  assert.equal(prevStep('STORY', 'audience'), 'edit')
  assert.equal(stepIndex('POST', 'layout'), 2)
  assert.equal(kindFromSlug('Reel'), 'REEL')
  assert.equal(kindFromSlug('nope'), null)
})

test('every step label key has English copy in the strings table', () => {
  for (const steps of Object.values(STEPS)) for (const s of steps) {
    assert.ok(createText('stepOf', 'en', { n: 1, total: 4 }).includes('1'))
    assert.ok(CREATE_STRINGS.en[`step${s[0].toUpperCase()}${s.slice(1)}`], `label for ${s}`)
  }
})

test('picker: numbered selection stops at the maximum and says why', () => {
  const existing = Array.from({ length: 9 }, (_, i) => makeItem(f(`e${i}.jpg`)))
  const r = validatePicked(existing, [f('a.jpg'), f('b.jpg')], { max: 10 })
  assert.equal(r.accepted.length, 1)
  assert.deepEqual(r.skipped.map(s => s.reason), ['LIMIT'])
})

test('picker: broken, unsupported and oversized photos are skipped by name, the rest continue', () => {
  const r = validatePicked([], [f('ok.jpg'), f('empty.jpg', 0), f('doc.pdf', 500, 'application/pdf'), f('huge.jpg', 30 * 1024 * 1024), f('ok2.png', 10, 'image/png')])
  assert.deepEqual(r.accepted.map(x => x.name), ['ok.jpg', 'ok2.png'])
  assert.deepEqual(r.skipped.map(s => [s.file.name, s.reason]), [['empty.jpg', 'EMPTY'], ['doc.pdf', 'UNSUPPORTED'], ['huge.jpg', 'TOO_BIG']])
})

test('picker: a video over 30 MiB is kept with a compress warning (never silently dropped); a duplicate warns but is allowed', () => {
  const big = f('clip.mp4', 31_457_281, 'video/mp4')
  const exact = f('edge.mp4', 31_457_280, 'video/mp4')
  const r = validatePicked([makeItem(f('a.jpg', 1000))], [big, exact, f('a.jpg', 1000)])
  assert.equal(r.accepted.length, 3)
  assert.deepEqual(r.warnings.map(w => [w.file.name, w.kind]).sort(), [['a.jpg', 'DUPLICATE'], ['clip.mp4', 'COMPRESS']])
  assert.equal(isVideoLike(big), true)
})

test('reorder and remove keep positions numbered from zero', () => {
  const items = ['a', 'b', 'c'].map((n, i) => ({ ...makeItem(f(`${n}.jpg`)), id: n, position: i }))
  assert.deepEqual(moveItem(items, 0, 2).map(i => i.id), ['b', 'c', 'a'])
  assert.deepEqual(moveItem(items, 0, 2).map(i => i.position), [0, 1, 2])
  assert.equal(moveItem(items, 1, 1), items)
  assert.deepEqual(removeItem(items, 'b').map(i => [i.id, i.position]), [['a', 0], ['c', 1]])
})

test('ratio labels name the common shapes and reduce the rest', () => {
  assert.equal(ratioLabel(1080, 1350), '4:5')
  assert.equal(ratioLabel(1080, 1920), '9:16')
  assert.equal(ratioLabel(1000, 1000), '1:1')
  assert.equal(ratioLabel(4000, 3000), '4:3')
  assert.equal(ratioLabel(1910, 1000), '1.91:1')
  assert.equal(ratioLabel(3000, 1000), '3:1')
  assert.equal(ratioLabel(0, 10), '')
})

test('feed range: 3:4 … 1.91:1 needs no options; outside it (or several items) offers the layout step', () => {
  assert.equal(insideFeedRange(1080, 1350), true)
  assert.equal(insideFeedRange(1080, 1920), false)
  assert.equal(insideFeedRange(3000, 1000), false)
  assert.equal(needsLayoutOptions([{ width: 1000, height: 1000 }]), false)
  assert.equal(needsLayoutOptions([{ width: 1080, height: 1920 }]), true)
  assert.equal(needsLayoutOptions([{ width: 1000, height: 1000 }, { width: 1000, height: 1000 }]), true)
})

test('Share is disabled only when invalid, always with a text reason', () => {
  const post = emptyFlow('POST')
  assert.deepEqual(shareCheck(post), { ok: false, reasonKey: 'shareNeedsMedia' })
  post.items = [makeItem(f('a.jpg'))]
  assert.equal(shareCheck(post).ok, true)
  assert.equal(shareCheck(post, { busy: true }).reasonKey, 'shareWait')
  post.caption = 'x'.repeat(LIMITS.captionMax + 1)
  assert.equal(shareCheck(post).reasonKey, 'shareCaptionTooLong')

  const reel = emptyFlow('REEL')
  assert.equal(shareCheck(reel).reasonKey, 'reelNeedVideo')
  reel.items = [{ ...makeItem(f('v.mp4', 10, 'video/mp4')), durationMs: 120_000 }]
  assert.deepEqual([shareCheck(reel).reasonKey, shareCheck(reel).vars.n], ['reelTooLong', 90])
  reel.items[0].durationMs = 30_000
  assert.equal(shareCheck(reel).ok, true)

  const story = emptyFlow('STORY')
  assert.equal(shareCheck(story).reasonKey, 'storyNeedContent')
  story.storyText = 'hello'
  assert.equal(shareCheck(story).ok, true)
})

test('an oversize video blocks Share with a plain-text reason (the web trims, it cannot re-encode)', () => {
  const post = emptyFlow('POST')
  post.items = [{ ...makeItem(f('big.mp4', 31_457_281, 'video/mp4')) }]
  assert.deepEqual(shareCheck(post), { ok: false, reasonKey: 'pickTooLong' })
  post.items = [{ ...makeItem(f('edge.mp4', 31_457_280, 'video/mp4')) }]
  assert.equal(shareCheck(post).ok, true)                 // exactly 30 MiB is accepted
})

test('Next from the first step needs content; Close with nothing chosen leaves without asking', () => {
  assert.equal(stepCheck(emptyFlow('POST'), 'pick').reasonKey, 'pickNeedOne')
  assert.equal(hasWork(emptyFlow('POST')), false)
  const p = emptyFlow('POST'); p.caption = ' hi '
  assert.equal(hasWork(p), true)
})

test('buildJobSpec: a post becomes a serializable payload plus the files (never File objects in JSON)', () => {
  const flow = emptyFlow('POST')
  flow.items = [makeItem(f('a.jpg'), { width: 3000, height: 3750, alt: 'sunset' }), makeItem(f('b.mp4', 10, 'video/mp4'))]
  flow.caption = 'hello #tag'; flow.audience = 'FOLLOWERS_ONLY'; flow.settings.hideLikes = true
  const spec = buildJobSpec(flow, 'key-1')
  assert.equal(spec.kind, 'POST'); assert.equal(spec.idempotencyKey, 'key-1')
  assert.equal(spec.files.length, 2)
  assert.deepEqual(spec.mediaKinds, ['IMAGE', 'VIDEO'])
  assert.equal(spec.payload.visibility, 'FOLLOWERS_ONLY')
  assert.equal(spec.payload.settings.hideLikeCount, true)
  assert.equal(spec.payload.items[0].altText, 'sunset')
  assert.doesNotThrow(() => JSON.stringify(spec.payload))
  assert.equal(JSON.stringify(spec.payload).includes('"file"'), false)
})

test('buildJobSpec: reel and story targets', () => {
  const reel = emptyFlow('REEL'); reel.items = [makeItem(f('v.mp4', 10, 'video/mp4'))]; reel.cover = { timeMs: 1500 }
  assert.equal(buildJobSpec(reel, 'k').payload.postType, 'REEL')
  assert.equal(buildJobSpec(reel, 'k').payload.coverTimeMs, 1500)
  const story = emptyFlow('STORY'); story.storyText = 'hi'; story.audience = 'CLOSE_FRIENDS'
  const s = buildJobSpec(story, 'k')
  assert.deepEqual([s.payload.storyType, s.payload.visibility, s.payload.lifetimeHours], ['TEXT', 'CLOSE_FRIENDS', 24])
  story.items = [makeItem(f('p.jpg'))]
  assert.equal(buildJobSpec(story, 'k').payload.storyType, 'IMAGE')
})

test('idempotency key: one Share press → one key', () => {
  const flow = emptyFlow('POST')
  assert.equal(idempotencyKeyFor(flow, 7, 'abc'), idempotencyKeyFor(flow, 7, 'abc'))
  assert.notEqual(idempotencyKeyFor(flow, 7, 'abc'), idempotencyKeyFor(flow, 7, 'abd'))
})

test('drafts: serialization never puts a File in JSON and round-trips the flow', () => {
  const flow = emptyFlow('POST')
  flow.items = [makeItem(f('a.jpg'), { alt: 'x' })]; flow.caption = 'c'
  const rec = serializeDraft(flow, 123)
  assert.doesNotThrow(() => JSON.stringify(rec))
  assert.equal(rec.items[0].hasFile, true)
  assert.equal('file' in rec.items[0], false)
  const back = deserializeDraft(rec)
  assert.equal(back.caption, 'c'); assert.equal(back.items[0].alt, 'x'); assert.equal(back.updatedAt, 123)
})

test('drafts: save → list → load restores files; a deleted file is marked missing, not fatal; remove deletes bytes', async () => {
  let t = 1000
  const kv = memoryKv(); const blobs = memoryBlobs()
  const store = createDraftStore({ kv, blobs, userId: 5, now: () => t++, uuid: () => 'd1' })
  const flow = emptyFlow('POST')
  flow.items = [makeItem(f('a.jpg')), makeItem(f('b.jpg'))]
  flow.caption = 'keep me'
  const saved = await store.save(flow)
  assert.equal(saved.draftId, 'd1')
  assert.equal(store.count(), 1)
  assert.equal((await blobs.keys()).length, 2)
  const opened = await store.load('d1')
  assert.equal(opened.caption, 'keep me')
  assert.equal(opened.items.every(i => i.file && !i.missing), true)
  // the gallery file disappears
  await blobs.delete(saved.items[0].blobKey)
  const again = await store.load('d1')
  assert.deepEqual([again.missingCount, again.items[0].missing, again.items[1].missing], [1, true, false])
  await store.remove('d1')
  assert.equal(store.count(), 0)
  assert.equal((await blobs.keys()).length, 0)
})

test('drafts are per account and newest first; saving again updates in place', async () => {
  let t = 1
  const kv = memoryKv(); const blobs = memoryBlobs()
  let n = 0
  const mk = (u) => createDraftStore({ kv, blobs, userId: u, now: () => t++, uuid: () => `d${++n}` })
  const A = mk(1); const B = mk(2)
  const a1 = await A.save({ ...emptyFlow('POST'), caption: 'one' })
  await A.save({ ...emptyFlow('REEL'), caption: 'two' })
  await A.save({ ...a1, caption: 'one edited' })
  assert.deepEqual(A.list().map(d => d.caption), ['one edited', 'two'])
  assert.equal(B.count(), 0)
})

test('one create flow at a time: the active-flow lock', () => {
  const store = createDraftStore({ kv: memoryKv(), blobs: memoryBlobs(), userId: 1 })
  assert.equal(store.activeFlow(), null)
  store.setActiveFlow('POST', 'd9')
  assert.equal(store.activeFlow().kind, 'POST')
  store.clearActiveFlow()
  assert.equal(store.activeFlow(), null)
})

const mk = (name, extra = {}) => ({ ...makeItem(f(name)), ...extra })

test('layout result: final order, removed items dropped, fit + focal applied, latest alt text kept', () => {
  const items = [mk('a.jpg', { alt: 'typed later' }), mk('b.jpg'), mk('c.jpg')]
  const result = { mode: 'GRID', frameMode: 'SQUARE', tileFocal: { x: 0.2, y: 0.4 }, items: [
    { sourceIndex: 2, fitMode: 'FILL', focal: { x: 0.1, y: 0.9 } }, { sourceIndex: 0, fitMode: 'FIT', focal: { x: 0.5, y: 0.5 }, altText: 'old' } ] }
  const out = applyLayoutResult(items, result)
  assert.deepEqual(out.items.map(i => i.name), ['c.jpg', 'a.jpg'])         // b removed, order from the panel
  assert.deepEqual(out.items.map(i => i.position), [0, 1])
  assert.deepEqual([out.items[0].fitMode, out.items[0].focal], ['FILL', { x: 0.1, y: 0.9 }])
  assert.equal(out.items[1].alt, 'typed later')                            // the latest typed alt text wins
  assert.deepEqual(out.layout, { mode: 'GRID', frameMode: 'SQUARE', tileFocal: { x: 0.2, y: 0.4 } })
  assert.equal(applyLayoutResult(items, null).items, items)
})

test('buildJobSpec applies the layout result to files, items and layout (and Share sees the final items)', () => {
  const flow = emptyFlow('POST')
  flow.items = [mk('a.jpg', { width: 100, height: 100 }), mk('b.jpg', { width: 200, height: 100 })]
  flow.layoutResult = { mode: 'CAROUSEL', frameMode: 'TALLEST', tileFocal: null, items: [{ sourceIndex: 1, fitMode: 'FILL', focal: { x: 0.3, y: 0.3 } }, { sourceIndex: 0, fitMode: 'FIT', focal: { x: 0.5, y: 0.5 } }] }
  const spec = buildJobSpec(flow, 'k')
  assert.deepEqual(spec.files.map(x => x.name), ['b.jpg', 'a.jpg'])
  assert.deepEqual(spec.payload.items.map(i => [i.position, i.fitMode]), [[0, 'FILL'], [1, 'FIT']])
  assert.deepEqual([spec.payload.layout.mode, spec.payload.layout.frameMode], ['CAROUSEL', 'TALLEST'])
  assert.equal(effectiveItems(flow).length, 2)
  flow.layoutResult = { ...flow.layoutResult, items: [] }                  // everything removed in the layout panel
  assert.deepEqual(shareCheck(flow), { ok: false, reasonKey: 'shareNeedsMedia' })
})

test('toLayoutInputs gives the panel IMAGE/VIDEO, urls and sizes', () => {
  const inputs = toLayoutInputs([mk('a.jpg', { width: 10, height: 20, alt: 'x' }), { ...mk('v.mp4'), mediaKind: 'VIDEO', width: 1, height: 2, durationMs: 5000 }], ['blob:1', 'blob:2'])
  assert.deepEqual(inputs.map(i => [i.type, i.url, i.width, i.height]), [['IMAGE', 'blob:1', 10, 20], ['VIDEO', 'blob:2', 1, 2]])
  assert.equal(inputs[0].altText, 'x')
})

/* ---------- "Add to story" card (lib/create/shareCard.js) ---------- */
import { fitContain, layoutCard } from '../src/lib/create/shareCard.js'
test('story card: the thumbnail keeps its true shape (fitted, never cropped) and is centred in its box', () => {
  const wide = fitContain(1600, 900, 864, 820)
  assert.equal(wide.w, 864); assert.ok(Math.abs(wide.w / wide.h - 1600 / 900) < 0.01); assert.ok(wide.y > 0)
  const tall = fitContain(720, 1280, 864, 820)
  assert.equal(tall.h, 820); assert.ok(Math.abs(tall.w / tall.h - 720 / 1280) < 0.01); assert.ok(tall.x > 0)
  assert.deepEqual(fitContain(0, 0, 864, 820).w, 864)                      // no image size known: a 16:9 box, no crash
})
test('story card: the layout stays on the 1080×1920 canvas with and without an image', () => {
  for (const [iw, ih] of [[0, 0], [1600, 900], [720, 1280], [1000, 1000]]) {
    const L = layoutCard({ imgW: iw, imgH: ih })
    assert.ok(L.cardY >= 0 && L.cardY + L.cardH <= 1920, `${iw}x${ih}: card inside the canvas`)
    assert.ok(L.capY + 4 * 56 <= L.cardY + L.cardH + 60)
    assert.ok(L.cardX + L.cardW <= 1080)
  }
})
