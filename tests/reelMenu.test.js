// The Reels More menu: every action the product asks for is there, and no entry is ever a dead button.
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildMoreMenu, buildQuickMenu, idsOf, deadEntries, VIEWER_ACTION_IDS, CREATOR_ACTION_IDS } from '../src/lib/reelMenu.js'
import { reelText } from '../src/lib/reelFormat.js'
import { REEL_STRINGS } from '../src/lib/reelStrings.js'
import { copyText } from '../src/lib/clipboard.js'

const T = (k) => reelText(k, 'en')
const noop = () => {}
// a handler table with EVERY handler the viewer provides
const full = {
  copyLink: noop, setCaptions: noop, setSpeed: noop, setQuality: noop, setAutoScroll: noop, translate: noop, saveToCollection: noop,
  pipAvailable: true, pipOn: false, pip: noop, qr: noop, download: noop, remix: noop, details: noop, whySeeing: noop,
  notInterested: noop, muteCreator: noop, block: noop, report: noop, followState: 'FOLLOWING', unfollow: noop,
  insights: noop, edit: noop, editCaption: noop, changeCover: noop, setCommentsMode: noop, toggleLikeCounts: noop, toggleAllow: noop,
  togglePin: noop, toggleArchive: noop, remove: noop, toggleSave: noop, clearDisplay: noop,
}
const reel = { id: 'r1', body: 'a caption', saved: false, permissions: { download: true, remix: true }, countsVisible: { likes: true } }
const s = { hasCaptions: true, speed: 1, quality: 'auto', captions: 'auto', autoScroll: false, translated: false, commentsMode: 'EVERYONE' }
const base = { reel, s, a: full, T, speeds: [0.5, 1, 2], fmtSpeed: x => x + '×', perms: { download: true, remix: true } }

test('viewer menu: every requested action is present for someone else’s reel', () => {
  const ids = idsOf(buildMoreMenu({ ...base, isSelf: false }))
  for (const id of VIEWER_ACTION_IDS) assert.ok(ids.includes(id), `missing viewer action ${id}`)
  for (const own of ['insights', 'edit', 'changeCover', 'togglePin', 'toggleArchive', 'remove']) assert.ok(!ids.includes(own), `${own} must not appear on someone else's reel`)
})

test('creator menu: every requested action is present on your own reel, and nothing aimed at other people', () => {
  const ids = idsOf(buildMoreMenu({ ...base, isSelf: true }))
  for (const id of CREATOR_ACTION_IDS) assert.ok(ids.includes(id), `missing creator action ${id}`)
  for (const other of ['notInterested', 'hideCreator', 'muteCreator', 'block', 'report', 'whySeeing', 'remix']) assert.ok(!ids.includes(other), `${other} must not appear on your own reel`)
})

test('no entry is ever a dead button — and a missing handler removes the row instead of leaving it inert', () => {
  for (const isSelf of [false, true]) {
    const all = buildMoreMenu({ ...base, isSelf })
    assert.deepEqual(deadEntries(all), [])
    assert.ok(all.every(e => typeof e.run === 'function'))
  }
  const partial = { ...full }
  delete partial.block; delete partial.report; delete partial.changeCover
  const ids = idsOf(buildMoreMenu({ ...base, a: partial, isSelf: false }))
  assert.ok(!ids.includes('block') && !ids.includes('report'))
  assert.deepEqual(deadEntries(buildMoreMenu({ ...base, a: {}, isSelf: false })), [])
  assert.deepEqual(buildMoreMenu({ ...base, a: {}, isSelf: false }), [])
})

test('conditional rows follow the reel: captions, translate, download, remix, picture-in-picture, unfollow', () => {
  const ids = (over = {}, isSelf = false) => idsOf(buildMoreMenu({ ...base, ...over, isSelf }))
  assert.ok(!ids({ s: { ...s, hasCaptions: false } }).includes('captions'))
  assert.ok(!ids({ reel: { ...reel, body: '' } }).includes('translate'))
  assert.ok(!ids({ perms: {} }).includes('download'))
  assert.ok(!ids({ perms: {} }).includes('remix'))
  assert.ok(!ids({ a: { ...full, pipAvailable: false } }).includes('pip'))
  assert.ok(!ids({ a: { ...full, followState: 'NONE' } }).includes('unfollow'))
  assert.ok(ids({ a: { ...full, followState: 'MUTUAL' } }).includes('unfollow'))
})

test('notInterested and hideCreator run the same handler with the right scope', () => {
  const calls = []
  const a = { ...full, notInterested: (scope) => calls.push(scope) }
  const entries = buildMoreMenu({ ...base, a, isSelf: false })
  entries.find(e => e.id === 'notInterested').run()
  entries.find(e => e.id === 'hideCreator').run()
  assert.deepEqual(calls, ['REEL', 'CREATOR'])
})

test('creator toggles only fire when the value really changes', () => {
  const calls = []
  const a = { ...full, toggleAllow: (k) => calls.push(k) }
  const entries = buildMoreMenu({ ...base, a, reel: { ...reel, permissions: { download: false, remix: true } }, isSelf: true })
  const dl = entries.find(e => e.id === 'allowDownloads'), rx = entries.find(e => e.id === 'allowRemix')
  dl.run(false); rx.run(true)                // already that value → nothing
  assert.deepEqual(calls, [])
  dl.run(true); rx.run(false)
  assert.deepEqual(calls, ['download', 'remix'])
})

test('quick menu: Not interested (others only), Save, Copy link, Speed, Clear display — all working', () => {
  const ids = idsOf(buildQuickMenu({ reel, isSelf: false, s, a: full, T, speeds: [1], fmtSpeed: String }))
  assert.deepEqual(ids, ['notInterested', 'toggleSave', 'copyLink', 'speed', 'clearDisplay'])
  const own = idsOf(buildQuickMenu({ reel, isSelf: true, s, a: full, T, speeds: [1], fmtSpeed: String }))
  assert.ok(!own.includes('notInterested'))
  assert.deepEqual(deadEntries(buildQuickMenu({ reel, isSelf: false, s, a: {}, T })), [])
})

test('every label the menus use exists in English (nothing renders as an empty string)', () => {
  const entries = [
    ...buildMoreMenu({ ...base, isSelf: false }), ...buildMoreMenu({ ...base, isSelf: true }),
    ...buildQuickMenu({ reel, isSelf: false, s, a: full, T, speeds: [1] }),
  ]
  for (const e of entries) {
    assert.ok(e.label, `empty label for ${e.id}`)
    for (const [, l] of e.options || []) assert.ok(l !== '' && l != null, `empty option label in ${e.id}`)
  }
  for (const k of ['seeMore', 'seeLess', 'captionTitle', 'tabForYou', 'tabLatest', 'tabFollowing', 'copyFailed', 'mutedCreator', 'muteFailed', 'notInterestedFailed', 'changeCover', 'unsaveShort', 'saveShort']) {
    assert.ok(REEL_STRINGS.en[k], `missing English string ${k}`)
  }
})

test('copyText: the modern API when it works, otherwise the legacy route, and an honest false when neither works', async () => {
  const g = globalThis
  const keep = { navigator: g.navigator, document: g.document, window: g.window }
  try {
    let wrote = null
    Object.defineProperty(g, 'navigator', { value: { clipboard: { writeText: async (t) => { wrote = t } } }, configurable: true })
    Object.defineProperty(g, 'window', { value: { isSecureContext: true }, configurable: true })
    assert.equal(await copyText('https://x/reels/1'), true)
    assert.equal(wrote, 'https://x/reels/1')
    // the API rejects (permission denied) and there is no DOM → false, not a silent success
    Object.defineProperty(g, 'navigator', { value: { clipboard: { writeText: async () => { throw new Error('denied') } } }, configurable: true })
    Object.defineProperty(g, 'document', { value: undefined, configurable: true })
    assert.equal(await copyText('x'), false)
    // the legacy route works
    const fake = { value: '', style: {}, setAttribute() {}, focus() {}, select() {}, setSelectionRange() {}, remove() {} }
    Object.defineProperty(g, 'document', { value: { body: { appendChild() {} }, createElement: () => fake, execCommand: (c) => c === 'copy', activeElement: null }, configurable: true })
    assert.equal(await copyText('legacy'), true)
  } finally {
    for (const [k, v] of Object.entries(keep)) { if (v === undefined) delete g[k]; else Object.defineProperty(g, k, { value: v, configurable: true }) }
  }
})
