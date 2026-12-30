// Your activity, manage side (docs/activity-manage): filters and date ranges (incl. time-zone borders), cursor merge, rows that leave and
// return, Select mode (100 cap), bulk wording, the deferred commit for comments, the delete / unlike flows with Undo, the wire
// (paths, bodies, adapters) and the guards (no yellow, no logging, English-only strings, routes). No DOM, no network.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()
localStorage.setItem('ika_mock', 'off')

const F = await import('../src/lib/activityManage/filters.js')
const L = await import('../src/lib/activityManage/list.js')
const S = await import('../src/lib/activityManage/selection.js')
const B = await import('../src/lib/activityManage/bulk.js')
const LB = await import('../src/lib/activityManage/labels.js')
const { createUndoQueue } = await import('../src/lib/activityManage/undoQueue.js')
const { createManageFlow } = await import('../src/lib/activityManage/flow.js')
const A = await import('../src/api/activityManage.js')
const { http } = await import('../src/api/http.js')
const { ACTIVITY_MANAGE_STRINGS, activityText, activityPlural } = await import('../src/lib/activityManageStrings.js')

const src = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const withTZ = async (tz, fn) => { const was = process.env.TZ; process.env.TZ = tz; try { await fn() } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was } }
const t = activityText

/* ---------------------------------------------------------------- filters */

test('type options per tab are the brief\'s (4.2) and nothing else is accepted', () => {
  assert.deepEqual(F.TYPE_OPTIONS.posts, ['all', 'post', 'reel', 'story'])
  assert.deepEqual(F.TYPE_OPTIONS.comments, ['all', 'comment', 'reply'])
  assert.deepEqual(F.TYPE_OPTIONS.likes, ['all', 'post', 'reel', 'comment'])
  assert.equal(F.isValidType('comments', 'reel'), false)
  assert.equal(F.isValidType('likes', 'comment'), true)
})

test('queryFor: sort is always sent, type only when set and valid for the tab, blank dates are left off', () => {
  const now = new Date(2026, 11, 31, 12, 0)
  assert.deepEqual(F.queryFor('posts', F.defaultFilters(), now), { sort: 'desc' })
  assert.deepEqual(F.queryFor('comments', { ...F.defaultFilters(), sort: 'asc', type: 'reply' }, now), { sort: 'asc', type: 'reply' })
  assert.deepEqual(F.queryFor('comments', { ...F.defaultFilters(), type: 'reel' }, now), { sort: 'desc' }, 'a type of another tab is dropped')
  assert.deepEqual(F.queryFor('likes', { ...F.defaultFilters(), type: 'all' }, now), { sort: 'desc' })
})

test('parseDay accepts real calendar days only and reads them as LOCAL days', async () => {
  assert.deepEqual(F.parseDay('2026-12-31'), { y: 2026, m: 11, d: 31 })
  assert.equal(F.parseDay('2026-02-30'), null)
  assert.equal(F.parseDay('2026-2-3'), null)
  assert.equal(F.parseDay(''), null)
  assert.equal(F.parseDay('31/12/2026'), null)
  await withTZ('Pacific/Auckland', () => {
    const p = F.parseDay('2026-12-31')
    assert.equal(F.startOfDay(p.y, p.m, p.d).toISOString(), '2026-12-30T11:00:00.000Z', 'Auckland midnight is the day before in UTC')
  })
})

test('Last 7 days = today and the six days before it, from the LOCAL midnight (Baghdad, UTC+3)', async () => {
  await withTZ('Asia/Baghdad', () => {
    const now = new Date(2026, 11, 31, 0, 10)                 // 00:10 on 31 Dec, local
    assert.equal(F.rangeToQuery({ preset: '7d' }, now).from, '2026-12-24T21:00:00.000Z')   // 25 Dec 00:00 local
    assert.equal(F.rangeToQuery({ preset: '30d' }, now).from, '2026-12-01T21:00:00.000Z')  // 2 Dec 00:00 local
    assert.equal('to' in F.rangeToQuery({ preset: '7d' }, now), false, 'presets are open at the end')
  })
})

test('This year starts at 1 January 00:00 in the person\'s zone, right at the year border', async () => {
  await withTZ('Asia/Baghdad', () => {
    const justAfter = new Date(2027, 0, 1, 0, 10)             // 2027-01-01 00:10 local = 2026-12-31T21:10Z (UTC still says 2026)
    assert.equal(justAfter.getUTCFullYear(), 2026)
    assert.equal(F.rangeToQuery({ preset: 'year' }, justAfter).from, '2026-12-31T21:00:00.000Z')
    const justBefore = new Date(2026, 11, 31, 23, 50)         // still 2026 locally
    assert.equal(F.rangeToQuery({ preset: 'year' }, justBefore).from, '2025-12-31T21:00:00.000Z')
  })
  await withTZ('America/Los_Angeles', () => {
    const lateNight = new Date(2026, 11, 31, 23, 30)          // 23:30 local on 31 Dec = 2027-01-01T07:30Z
    assert.equal(lateNight.getUTCFullYear(), 2027)
    assert.equal(F.rangeToQuery({ preset: 'year' }, lateNight).from, '2026-01-01T08:00:00.000Z')
  })
})

test('a clock change does not move a day boundary (New York, DST began 8 March 2026)', async () => {
  await withTZ('America/New_York', () => {
    const now = new Date(2026, 2, 9, 10, 0)
    assert.equal(F.rangeToQuery({ preset: '7d' }, now).from, '2026-03-03T05:00:00.000Z', '3 March 00:00 EST, not 6 x 24 h back from 9 March')
  })
})

test('custom range: from = start day 00:00 local, to = the local midnight AFTER the end day (exclusive); ends may be alone', async () => {
  await withTZ('Asia/Baghdad', () => {
    const q = F.rangeToQuery({ preset: 'custom', start: '2026-12-01', end: '2026-12-31' })
    assert.deepEqual(q, { from: '2026-11-30T21:00:00.000Z', to: '2026-12-31T21:00:00.000Z' })
    assert.deepEqual(F.rangeToQuery({ preset: 'custom', start: '2026-12-01', end: '' }), { from: '2026-11-30T21:00:00.000Z' })
    assert.deepEqual(F.rangeToQuery({ preset: 'custom', start: '', end: '2026-12-01' }), { to: '2026-12-01T21:00:00.000Z' })
    assert.deepEqual(F.rangeToQuery({ preset: 'custom', start: '2026-12-01', end: '2026-12-01' }), { from: '2026-11-30T21:00:00.000Z', to: '2026-12-01T21:00:00.000Z' }, 'one whole local day')
  })
  await withTZ('Pacific/Kiritimati', () => {                  // UTC+14
    const q = F.rangeToQuery({ preset: 'custom', start: '2026-12-31', end: '2026-12-31' })
    assert.deepEqual(q, { from: '2026-12-30T10:00:00.000Z', to: '2026-12-31T10:00:00.000Z' })
  })
})

test('a custom range that cannot be used (end before start, a bad date, empty) is not applied and sends nothing', () => {
  assert.equal(F.customRangeError({ start: '2026-12-31', end: '2026-12-01' }), 'order')
  assert.equal(F.customRangeError({ start: '2026-13-01', end: '' }), 'invalid')
  assert.equal(F.customRangeError({ start: '', end: '' }), 'empty')
  assert.equal(F.customRangeError({ start: '2026-12-01', end: '2026-12-31' }), null)
  assert.deepEqual(F.rangeToQuery({ preset: 'custom', start: '2026-12-31', end: '2026-12-01' }), {})
  assert.equal(F.hasRange({ preset: 'custom', start: '2026-12-31', end: '2026-12-01' }), false)
  assert.equal(F.hasRange({ preset: null }), false)
  assert.equal(F.hasRange({ preset: '7d' }), true)
})

test('chips: type and dates, each removable on its own, Clear filters keeps the sort (AC2)', () => {
  const f = { type: 'reel', sort: 'asc', range: { preset: '30d', start: '', end: '' } }
  const chips = F.activeChips('posts', f)
  assert.deepEqual(chips.map(c => c.id), ['type', 'range'])
  assert.deepEqual(F.activeChips('posts', F.removeChip(f, 'type')).map(c => c.id), ['range'])
  assert.deepEqual(F.activeChips('posts', F.removeChip(f, 'range')).map(c => c.id), ['type'])
  const cleared = F.clearFilters(f)
  assert.equal(cleared.sort, 'asc'); assert.deepEqual(F.activeChips('posts', cleared), [])
  assert.equal(F.hasActiveFilters('posts', cleared), false)
  assert.equal(F.hasActiveFilters('posts', f), true)
  assert.deepEqual(F.activeChips('comments', { type: 'reel', sort: 'desc', range: {} }), [], 'a type that does not belong to the tab shows no chip')
})

test('filterKey changes with every filter that changes the list, and not with the clock', () => {
  const base = F.defaultFilters()
  const keys = new Set([
    F.filterKey('posts', base), F.filterKey('comments', base), F.filterKey('posts', { ...base, sort: 'asc' }), F.filterKey('posts', { ...base, type: 'story' }),
    F.filterKey('posts', { ...base, range: { preset: '7d', start: '', end: '' } }), F.filterKey('posts', { ...base, range: { preset: 'custom', start: '2026-12-01', end: '2026-12-02' } }),
  ])
  assert.equal(keys.size, 6)
  assert.equal(F.filterKey('posts', base), F.filterKey('posts', F.defaultFilters()))
  assert.equal(F.filterKey('posts', { ...base, range: { preset: 'custom', start: '2026-12-02', end: '2026-12-01' } }), F.filterKey('posts', base), 'an unusable range is no filter')
})

/* ------------------------------------------------------------------ list */

const row = (id, atMs, extra = {}) => ({ key: id, id, atMs, ...extra })

test('mergePage: a page that overlaps what is shown (rows added or deleted in between) adds no duplicate and keeps the order', () => {
  const a = [row('a', 5), row('b', 4), row('c', 3)]
  const next = L.mergePage(a, [row('c', 3), row('d', 2), row('b', 4), row('e', 1)])
  assert.deepEqual(next.map(x => x.key), ['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(L.mergePage(a, []).map(x => x.key), ['a', 'b', 'c'])
})

test('removeKeys leaves the same array when nothing matched, and only drops the named keys', () => {
  const a = [row('a', 3), row('b', 2), row('c', 1)]
  assert.equal(L.removeKeys(a, ['zzz']), a)
  assert.deepEqual(L.removeKeys(a, new Set(['a', 'c'])).map(x => x.key), ['b'])
})

test('insertRows: rows return where the list\'s own order puts them (newest first, ties by id), not at the top; twice is harmless', () => {
  const a = [row('a', 50), row('c', 30), row('e', 10)]
  const back = L.insertRows(a, [row('d', 20), row('b', 40)])
  assert.deepEqual(back.map(x => x.key), ['a', 'b', 'c', 'd', 'e'])
  assert.equal(L.insertRows(back, [row('b', 40)]), back)
  const tie = L.insertRows([row('m', 5), row('z', 5)], [row('p', 5)])
  assert.deepEqual(tie.map(x => x.key), ['m', 'p', 'z'], 'same time: id ascending')
  const asc = L.insertRows([row('a', 10), row('c', 30)], [row('b', 20)], 'asc')
  assert.deepEqual(asc.map(x => x.key), ['a', 'b', 'c'])
})

test('insertRows: a row older than everything loaded waits for the next page unless the list is complete', () => {
  const a = [row('a', 50), row('b', 40)]
  assert.equal(L.insertRows(a, [row('old', 1)], 'desc', { complete: false }), a)
  assert.deepEqual(L.insertRows(a, [row('old', 1)], 'desc', { complete: true }).map(x => x.key), ['a', 'b', 'old'])
})

test('groupByMonth: consecutive rows of one local month share a header, and the border is the LOCAL midnight', async () => {
  await withTZ('Asia/Baghdad', () => {
    const lateDec = new Date(2026, 11, 31, 23, 30).getTime()
    const earlyJan = new Date(2027, 0, 1, 0, 30).getTime()    // 21:30Z on 31 Dec: UTC says December, the person says January
    const g = L.groupByMonth([row('a', earlyJan), row('b', lateDec), row('c', lateDec - 40 * 86400000)], 'en')
    assert.deepEqual(g.map(x => x.key), ['2027-01', '2026-12', '2026-11'])
    assert.deepEqual(g.map(x => x.rows.length), [1, 1, 1])
    assert.equal(g[1].label, 'December 2026')
    const same = L.groupByMonth([row('a', lateDec), row('b', lateDec - 3600000)], 'en')
    assert.equal(same.length, 1); assert.equal(same[0].rows.length, 2)
  })
})

test('formatCount: 999, 1.2k (never rounded up), the server cap as "10K+"', () => {
  assert.equal(L.formatCount(0), '0'); assert.equal(L.formatCount(24), '24'); assert.equal(L.formatCount(999), '999')
  assert.equal(L.formatCount(1000), '1k'); assert.equal(L.formatCount(1234), '1.2k'); assert.equal(L.formatCount(1999), '1.9k'); assert.equal(L.formatCount(9999), '9.9k')
  assert.equal(L.formatCount(10000), '10K+'); assert.equal(L.formatCount(54321), '10K+')
  assert.equal(L.formatCount(undefined), '0'); assert.equal(L.formatCount(-5), '0')
})

test('shortDate: this year without the year, other years with it', () => {
  const now = new Date(2026, 11, 31).getTime()
  assert.equal(L.shortDate(new Date(2026, 11, 29).getTime(), 'en', now), 'Dec 29')
  assert.equal(L.shortDate(new Date(2025, 10, 3).getTime(), 'en', now), 'Nov 3, 2025')
  assert.equal(L.shortDate(0, 'en', now), '')
})

/* ------------------------------------------------------------- selection */

const keysN = (n) => Array.from({ length: n }, (_, i) => `k${i}`)
const run = (acts, from = S.initialSelection()) => acts.reduce(S.selectionReducer, from)

test('Select mode: enter, toggle, "N selected", exit clears; toggling does nothing outside the mode', () => {
  assert.equal(S.selectionReducer(S.initialSelection(), { type: 'toggle', key: 'a' }).keys.length, 0)
  let s = run([{ type: 'enter' }, { type: 'toggle', key: 'a' }, { type: 'toggle', key: 'b' }])
  assert.deepEqual(s.keys, ['a', 'b']); assert.equal(s.on, true)
  s = run([{ type: 'toggle', key: 'a' }], s)
  assert.deepEqual(s.keys, ['b'])
  assert.deepEqual(run([{ type: 'exit' }], s), S.initialSelection())
})

test('the 100 limit: the 101st pick is refused with the message, a removal frees a slot, the picks stay', () => {
  let s = run([{ type: 'enter' }, ...keysN(100).map(key => ({ type: 'toggle', key }))])
  assert.equal(s.keys.length, 100); assert.equal(s.capped, false)
  s = run([{ type: 'toggle', key: 'extra' }], s)
  assert.equal(s.keys.length, 100); assert.equal(s.capped, true); assert.ok(!s.keys.includes('extra'))
  assert.equal(t('activity.limit100'), 'You can select up to 100 at a time')
  s = run([{ type: 'toggle', key: 'k0' }], s)
  assert.equal(s.keys.length, 99); assert.equal(s.capped, false)
  s = run([{ type: 'toggle', key: 'extra' }], s)
  assert.equal(s.keys.length, 100)
  assert.equal(S.MAX_SELECT, 100); assert.equal(A.MAX_BULK, 100)
  assert.equal(run([{ type: 'uncap' }], run([{ type: 'toggle', key: 'zz' }], s)).capped, false)
})

test('Select all takes the rows on this screen and stops at 100 with the message; with 40 rows it takes all 40', () => {
  let s = run([{ type: 'enter' }, { type: 'all', keys: keysN(40) }])
  assert.equal(s.keys.length, 40); assert.equal(s.capped, false)
  assert.equal(S.allPicked(s, keysN(40)), true)
  s = run([{ type: 'enter' }, { type: 'all', keys: keysN(150) }])
  assert.equal(s.keys.length, 100); assert.equal(s.capped, true)
  assert.equal(S.allPicked(s, keysN(150)), false, 'not "all" when the screen holds more than the limit')
  s = run([{ type: 'none' }], s)
  assert.deepEqual(s.keys, []); assert.equal(s.capped, false)
  assert.equal(S.allPicked(s, []), false)
})

test('E4: a tab change closes Select mode and drops the picks', () => {
  const s = run([{ type: 'enter' }, { type: 'all', keys: keysN(5) }, { type: 'tab' }])
  assert.deepEqual(s, S.initialSelection())
})

test('E5: Select all, then new rows arrive: only the picked rows are acted on', () => {
  const shown = keysN(3).map(k => row(k, 1))
  const s = run([{ type: 'enter' }, { type: 'all', keys: shown.map(r => r.key) }])
  const afterLoadMore = [...shown, row('new1', 1), row('new2', 1)]
  assert.deepEqual(S.pickedRows(s, afterLoadMore).map(r => r.key), ['k0', 'k1', 'k2'])
  const s2 = run([{ type: 'reconcile', keys: ['k1', 'new1'] }], s)
  assert.deepEqual(s2.keys, ['k1'], 'a row that left the list is no longer picked')
  assert.deepEqual(S.pickedRows(s2, afterLoadMore).map(r => r.key), ['k1'])
})

/* ----------------------------------------------------------------- bulk */

const R = (tab, kind, id, extra = {}) => ({ key: id, id, tab, kind, available: true, ...extra })

test('confirmCopy: posts say they move to Recently deleted for 30 days; the count is in the title; stories are deleted for good', () => {
  const posts = [R('posts', 'post', 'a'), R('posts', 'post', 'b'), R('posts', 'post', 'c')]
  const c = B.confirmCopy('posts', posts, t)
  assert.equal(c.title, 'Delete 3 posts?'); assert.equal(c.message, 'They move to Recently deleted for 30 days.'); assert.equal(c.danger, true); assert.equal(c.confirmLabel, 'Delete'); assert.equal(c.cancelLabel, 'Cancel')
  assert.equal(B.confirmCopy('posts', [posts[0]], t).title, 'Delete this post?')
  assert.equal(B.confirmCopy('posts', [R('posts', 'reel', 'r'), R('posts', 'reel', 'r2')], t).title, 'Delete 2 reels?')
  const mix = B.confirmCopy('posts', [R('posts', 'post', 'a'), R('posts', 'story', 's')], t)
  assert.equal(mix.title, 'Delete 2 items?'); assert.equal(mix.message, 'They move to Recently deleted for 30 days. Stories are deleted for good.')
  const stories = B.confirmCopy('posts', [R('posts', 'story', 's1'), R('posts', 'story', 's2')], t)
  assert.equal(stories.title, 'Delete 2 stories?'); assert.equal(stories.message, 'Stories are deleted for good.')
  assert.equal(B.confirmCopy('posts', [R('posts', 'story', 's1')], t).message, 'It is deleted for good.')
})

test('confirmCopy: comments say replies are removed too; likes say "Unlike 12 items?" and are not destructive', () => {
  const cs = [R('comments', 'comment', 'a'), R('comments', 'comment', 'b'), R('comments', 'reply', 'c')]
  const c = B.confirmCopy('comments', cs, t)
  assert.equal(c.title, 'Delete 3 comments?'); assert.equal(c.message, 'Replies to them are removed too.')
  assert.equal(B.confirmCopy('comments', [cs[0]], t).message, 'Replies to it are removed too.')
  assert.equal(B.confirmCopy('comments', [cs[2]], t).title, 'Delete this reply?')
  assert.equal(B.confirmCopy('comments', [cs[2]], t).message, '', 'a reply alone has no replies to mention')
  const likes = Array.from({ length: 12 }, (_, i) => R('likes', 'post', `l${i}`))
  const l = B.confirmCopy('likes', likes, t)
  assert.equal(l.title, 'Unlike 12 items?'); assert.equal(l.confirmLabel, 'Unlike'); assert.equal(l.danger, false); assert.equal(l.message, '')
})

test('bulkOutcome and the toast words: "3 deleted", "2 done, 1 skipped"; done + skipped always cover what was asked', () => {
  assert.deepEqual(B.bulkOutcome({ done: 3, skipped: 0 }, 3), { done: 3, skipped: 0, status: 'all' })
  assert.deepEqual(B.bulkOutcome({ done: 2, skipped: 1 }, 3), { done: 2, skipped: 1, status: 'some' })
  assert.deepEqual(B.bulkOutcome({ done: 0, skipped: 3 }, 3), { done: 0, skipped: 3, status: 'none' })
  assert.deepEqual(B.bulkOutcome({ done: 1 }, 3), { done: 1, skipped: 2, status: 'some' }, 'an answer that adds up to less counts the rest as skipped')
  assert.equal(B.bulkOutcome({ done: 9, skipped: 0 }, 3).done, 3)
  assert.equal(B.outcomeMessage('posts', { done: 3, skipped: 0 }, t), '3 deleted')
  assert.equal(B.outcomeMessage('posts', { done: 1, skipped: 0 }, t), 'Deleted')
  assert.equal(B.outcomeMessage('likes', { done: 12, skipped: 0 }, t), '12 unliked')
  assert.equal(B.outcomeMessage('comments', { done: 2, skipped: 1 }, t), '2 done, 1 skipped')
})

test('likeItems: the kind and the time the person liked it travel with each id', () => {
  const items = B.likeItems([R('likes', 'post', 'a', { at: '2026-12-20T10:00:00.123Z' }), R('likes', 'reel', 'b'), R('likes', 'comment', 'c', { at: 'x' })])
  assert.deepEqual(items, [{ id: 'a', kind: 'post', likedAt: '2026-12-20T10:00:00.123Z' }, { id: 'b', kind: 'reel', likedAt: undefined }, { id: 'c', kind: 'comment', likedAt: 'x' }])
})

test('row menu per tab exactly as the brief (4.2): Posts Open / Edit / Change who can see it / Delete; Comments Open post / Edit / Delete; Likes Open / Unlike', () => {
  const ids = (row) => B.rowMenuPlan(row).map(r => r.id)
  const post = R('posts', 'post', 'p', { canEdit: true, canChangeAudience: true, reviewState: null })
  assert.deepEqual(ids(post), ['open', 'edit', 'audience', 'separator', 'delete'])
  assert.deepEqual(B.rowMenuPlan(post).at(-1), { id: 'delete', danger: true }, 'Delete is last and destructive')
  assert.deepEqual(ids(R('posts', 'story', 's', { canEdit: false, canChangeAudience: false })), ['open', 'separator', 'delete'], 'a story: delete only')
  assert.deepEqual(ids({ ...post, reviewState: 'under_review' }), ['open', 'separator', 'delete'], 'held: no edit, delete allowed')
  assert.deepEqual(ids({ ...post, reviewState: 'removed' }), ['open'], 'removed by moderators: nothing but Open')
  assert.deepEqual(ids(R('comments', 'comment', 'c', { text: 'hi' })), ['open', 'edit', 'separator', 'delete'])
  assert.deepEqual(ids(R('comments', 'reply', 'c', { text: 'hi', reviewState: 'under_review' })), ['open', 'separator', 'delete'])
  assert.deepEqual(ids(R('comments', 'comment', 'c', { text: 'x'.repeat(B.COMMENT_PREVIEW_MAX) })), ['open', 'separator', 'delete'], 'a possibly shortened text is edited on its post')
  assert.deepEqual(ids(R('likes', 'post', 'l')), ['open', 'unlike'])
  assert.deepEqual(ids(R('likes', 'comment', 'l')), ['open', 'unlike'])
  assert.deepEqual(ids(R('likes', 'post', 'l', { available: false })), [], 'an unavailable row has a Remove button, not a menu')
})

test('openPath: the post, the reel, my story, or the post a comment is on; nowhere for an unavailable row', () => {
  assert.equal(B.openPath(R('posts', 'post', 'p1'), 'me'), '/posts/p1')
  assert.equal(B.openPath(R('posts', 'reel', 'r1'), 'me'), '/reels/r1')
  assert.equal(B.openPath(R('posts', 'story', 's1'), 'me'), '/stories/me')
  assert.equal(B.openPath(R('posts', 'story', 's1'), null), null)
  assert.equal(B.openPath(R('comments', 'comment', 'c1', { comment: { postId: 'p9' }, content: { kind: 'post' } }), 'me'), '/posts/p9')
  assert.equal(B.openPath(R('comments', 'reply', 'c1', { comment: { postId: 'p9' }, content: { kind: 'reel' } }), 'me'), '/reels/p9')
  assert.equal(B.openPath(R('likes', 'reel', 'r2'), 'me'), '/reels/r2')
  assert.equal(B.openPath(R('likes', 'comment', 'c2', { comment: { postId: 'p3' }, content: { id: 'p3', kind: 'post' } }), 'me'), '/posts/p3')
  assert.equal(B.openPath(R('likes', 'post', 'x', { available: false }), 'me'), null)
})

test('labels: where a row is, and the chip words', () => {
  const author = { name: 'Aso' }
  assert.equal(LB.whereLine(R('comments', 'comment', 'c', { content: { author } }), t), 'Comment on Aso\u2019s post')
  assert.equal(LB.whereLine(R('comments', 'reply', 'c', { content: { author } }), t), 'Reply on Aso\u2019s post')
  assert.equal(LB.whereLine(R('likes', 'comment', 'c', { content: { author } }), t), 'Liked a comment on Aso\u2019s post')
  assert.equal(LB.whereLine(R('likes', 'reel', 'c', { content: { author } }), t), 'Reel by Aso')
  assert.equal(LB.audienceLabel('only_me', t), 'Only me'); assert.equal(LB.audienceLabel('followers', t), 'Followers'); assert.equal(LB.audienceLabel('public', t), 'Public')
  assert.equal(LB.rangeLabel({ value: '7d' }, t), 'Last 7 days'); assert.equal(LB.rangeLabel({ value: 'year' }, t), 'This year')
  assert.equal(LB.rangeLabel({ value: 'custom', start: '2026-12-01', end: '2026-12-20' }, t, 'en'), 'Dec 1, 2026 \u2013 Dec 20, 2026')
  assert.equal(LB.typeLabel('reply', t), 'Replies'); assert.equal(LB.typeLabel('all', t), 'All')
})

/* ------------------------------------------------------------ undo queue */

function fakeClock() {
  let now = 0, id = 0
  const timers = new Map()
  return {
    setTimer: (fn, ms) => { timers.set(++id, { at: now + ms, fn }); return id },
    clearTimer: (h) => { timers.delete(h) },
    advance(ms) { now += ms; for (const [h, tm] of [...timers]) if (tm.at <= now) { timers.delete(h); tm.fn() } },
    count: () => timers.size,
  }
}
const tick = () => new Promise(r => setImmediate(r))

test('undo queue: nothing is sent inside the window; Undo cancels it for good; after 10 s the commit goes out', async () => {
  const clock = fakeClock(); const sent = []; const done = []
  const q = createUndoQueue({ ...clock, commit: async (b, o) => { sent.push([b.rows.length, o.keepalive]); return { done: b.rows.length } }, onCommitted: (b, r) => done.push(r.done) })
  const a = q.enqueue({ rows: [{ key: 'a' }] })
  const b = q.enqueue({ rows: [{ key: 'b' }, { key: 'c' }] })
  assert.equal(q.pending(), 2)
  clock.advance(9999)
  assert.deepEqual(sent, [], 'still inside the window')
  assert.equal(q.undo(a), true); assert.equal(q.pending(), 1)
  assert.equal(q.undo(a), false, 'a second Undo does nothing')
  clock.advance(1); await tick()
  assert.deepEqual(sent, [[2, false]]); assert.deepEqual(done, [2])
  assert.equal(q.undo(b), false, 'too late: it is on its way')
  assert.equal(q.pending(), 0)
})

test('undo queue: flush sends everything waiting now (the page is leaving), with keepalive, and stops the timers', async () => {
  const clock = fakeClock(); const sent = []
  const q = createUndoQueue({ ...clock, commit: async (b, o) => { sent.push([b.rows.map(r => r.key).join(), o.keepalive]); return {} } })
  q.enqueue({ rows: [{ key: 'a' }] }); q.enqueue({ rows: [{ key: 'b' }] })
  assert.deepEqual([...q.pendingKeys()].sort(), ['a', 'b'])
  await q.flush({ keepalive: true })
  assert.deepEqual(sent, [['a', true], ['b', true]]); assert.equal(q.pending(), 0); assert.equal(clock.count(), 0)
  clock.advance(60000); await tick()
  assert.equal(sent.length, 2, 'no second send')
})

test('undo queue: a failed commit is reported, never thrown, and the queue goes on', async () => {
  const clock = fakeClock(); const failed = []
  const q = createUndoQueue({ ...clock, commit: async () => { throw new Error('boom') }, onFailed: (b, e) => failed.push([b.rows.length, e.message]) })
  q.enqueue({ rows: [{ key: 'a' }] })
  await q.flush()
  assert.deepEqual(failed, [[1, 'boom']])
  assert.equal(q.pending(), 0)
})

/* ------------------------------------------------------------------ flow */

const err = (status, code) => Object.assign(new Error(code || 'x'), { status, code })

function harness(over = {}) {
  const clock = fakeClock()
  const calls = { confirm: [], undo: [], ok: [], err: [], dismiss: [], removeRows: [], restoreRows: [], refresh: 0, counts: 0, api: [], busy: 0, release: 0 }
  const answer = (name, fallback) => async (...a) => { calls.api.push([name, ...a]); const r = over[name]; if (r instanceof Error) throw r; return typeof r === 'function' ? r(...a) : (r ?? fallback(...a)) }
  const deps = {
    api: {
      deletePosts: answer('deletePosts', (ids) => ({ done: ids.length, skipped: 0, doneIds: ids, restorableIds: ids, doneItems: [] })),
      restorePosts: answer('restorePosts', (ids) => ({ done: ids.length, skipped: 0, doneIds: ids, restorableIds: [], doneItems: [] })),
      deleteComments: answer('deleteComments', (ids) => ({ done: ids.length, skipped: 0, doneIds: ids, restorableIds: [], doneItems: [] })),
      removeLikes: answer('removeLikes', (items) => ({ done: items.length, skipped: 0, doneIds: [], restorableIds: [], doneItems: items.map(i => ({ id: i.id, kind: i.kind === 'reel' ? 'post' : i.kind, likedAt: i.likedAt || '2026-01-01T00:00:00.000Z' })) })),
      restoreLikes: answer('restoreLikes', (items) => ({ done: items.length, skipped: 0, doneIds: [], restorableIds: [], doneItems: [] })),
    },
    confirm: async (o) => { calls.confirm.push(o); return over.confirm ?? true },
    toast: { undo: (o) => calls.undo.push(o), ok: (x) => calls.ok.push(x), err: (x) => calls.err.push(x), dismiss: (id) => calls.dismiss.push(id) },
    ui: { removeRows: (k) => calls.removeRows.push(k), restoreRows: (r) => calls.restoreRows.push(r.map(x => x.key)), refresh: () => { calls.refresh++ }, counts: () => { calls.counts++ } },
    text: activityText,
    isOffline: (e) => e?.status == null || e?.status === 0,
    isRateLimited: (e) => e?.status === 429,
    online: () => over.online ?? true,
    busy: () => { calls.busy++; return () => { calls.release++ } },
    ...clock,
  }
  return { calls, clock, flow: createManageFlow(deps) }
}

const posts3 = [R('posts', 'post', 'p1'), R('posts', 'reel', 'p2'), R('posts', 'post', 'p3')]

test('flow, posts: confirm (count + note) -> rows leave at once -> ONE call with only the picked ids -> "3 deleted" with Undo for 10 s', async () => {
  const { calls, flow } = harness()
  const res = await flow.run('posts', posts3)
  assert.equal(res.status, 'deleted'); assert.equal(res.done, 3)
  assert.equal(calls.confirm[0].title, 'Delete 3 items?'); assert.equal(calls.confirm[0].message, 'They move to Recently deleted for 30 days.')
  assert.deepEqual(calls.removeRows, [['p1', 'p2', 'p3']])
  assert.deepEqual(calls.api, [['deletePosts', ['p1', 'p2', 'p3']]])
  assert.equal(calls.undo.length, 1); assert.equal(calls.undo[0].message, '3 deleted'); assert.equal(calls.undo[0].undoLabel, 'Undo'); assert.equal(calls.undo[0].duration, 10000)
  assert.deepEqual(calls.err, []); assert.equal(calls.counts, 1); assert.equal(calls.refresh, 0)
  assert.equal(calls.busy, 1); assert.equal(calls.release, 1)
})

test('flow, posts: Undo restores through POST posts/restore with the restorable ids, the rows return, Undo twice is one request (AC7)', async () => {
  const { calls, flow } = harness()
  await flow.run('posts', posts3)
  await Promise.all([calls.undo[0].onUndo(), calls.undo[0].onUndo()])
  assert.equal(calls.api.filter(c => c[0] === 'restorePosts').length, 1)
  assert.deepEqual(calls.api.find(c => c[0] === 'restorePosts'), ['restorePosts', ['p1', 'p2', 'p3']])
  assert.deepEqual(calls.restoreRows, [['p1', 'p2', 'p3']])
  assert.deepEqual(calls.ok, ['3 restored'])
})

test('flow, posts: a story is deleted for good: no Undo, and Undo only brings back what the server calls restorable', async () => {
  const { calls, flow } = harness({ deletePosts: (ids) => ({ done: ids.length, skipped: 0, doneIds: ids, restorableIds: ['p1'], doneItems: [] }) })
  await flow.run('posts', [R('posts', 'post', 'p1'), R('posts', 'story', 's1')])
  assert.equal(calls.confirm[0].message, 'They move to Recently deleted for 30 days. Stories are deleted for good.')
  await calls.undo[0].onUndo()
  assert.deepEqual(calls.api.at(-1), ['restorePosts', ['p1']])
  assert.deepEqual(calls.restoreRows, [['p1']])
  const only = harness({ deletePosts: (ids) => ({ done: ids.length, skipped: 0, doneIds: ids, restorableIds: [], doneItems: [] }) })
  await only.flow.run('posts', [R('posts', 'story', 's1')])
  assert.equal(only.calls.undo.length, 0, 'nothing to undo'); assert.deepEqual(only.calls.ok, ['Deleted'])
})

test('flow, posts: "2 done, 1 skipped" is said, the list is refreshed, nothing is hidden', async () => {
  const { calls, flow } = harness({ deletePosts: () => ({ done: 2, skipped: 1, doneIds: ['p1', 'p2'], restorableIds: ['p1', 'p2'], doneItems: [] }) })
  const res = await flow.run('posts', posts3)
  assert.equal(res.status, 'partial'); assert.equal(calls.undo[0].message, '2 done, 1 skipped'); assert.equal(calls.refresh, 1)
})

test('flow, posts: nothing done gives a calm message and a refresh; a purged post cannot be undone (E8)', async () => {
  const none = harness({ deletePosts: () => ({ done: 0, skipped: 3, doneIds: [], restorableIds: [], doneItems: [] }) })
  assert.equal((await none.flow.run('posts', posts3)).status, 'none')
  assert.deepEqual(none.calls.err, ['Nothing was changed. These may already be gone.']); assert.equal(none.calls.refresh, 1); assert.equal(none.calls.undo.length, 0)
  const purged = harness({ restorePosts: err(404, 'POST_NOT_FOUND') })
  await purged.flow.run('posts', posts3)
  await purged.calls.undo[0].onUndo()
  assert.deepEqual(purged.calls.err, ['This can\u2019t be undone any more.']); assert.deepEqual(purged.calls.restoreRows, [])
  const skippedAll = harness({ restorePosts: () => ({ done: 0, skipped: 3, doneIds: [] }) })
  await skippedAll.flow.run('posts', posts3)
  await skippedAll.calls.undo[0].onUndo()
  assert.deepEqual(skippedAll.calls.err, ['This can\u2019t be undone any more.'])
})

test('flow: Cancel in the confirm sends nothing and keeps every row; offline sends nothing and says so', async () => {
  const c = harness({ confirm: false })
  assert.equal((await c.flow.run('posts', posts3)).status, 'cancelled')
  assert.deepEqual(c.calls.api, []); assert.deepEqual(c.calls.removeRows, [])
  const o = harness({ online: false })
  assert.equal((await o.flow.run('posts', posts3)).status, 'offline')
  assert.deepEqual(o.calls.api, []); assert.deepEqual(o.calls.removeRows, []); assert.deepEqual(o.calls.err, ['No connection. Try again.'])
})

test('flow: a failure puts every row back and says why in one sentence (no half state)', async () => {
  const f = harness({ deletePosts: err(500, 'X') })
  const res = await f.flow.run('posts', posts3)
  assert.equal(res.status, 'failed')
  assert.deepEqual(f.calls.removeRows, [['p1', 'p2', 'p3']]); assert.deepEqual(f.calls.restoreRows, [['p1', 'p2', 'p3']])
  assert.deepEqual(f.calls.err, ['We couldn\u2019t delete this. Try again.']); assert.equal(f.calls.undo.length, 0)
  const slow = harness({ removeLikes: err(429, 'RATE_LIMITED') })
  await slow.flow.run('likes', [R('likes', 'post', 'l1')], { confirm: false })
  assert.deepEqual(slow.calls.err, ['Too many changes in a short time. Wait a moment and try again.'])
  const off = harness({ deletePosts: Object.assign(new Error('net'), { status: undefined }) })
  assert.equal((await off.flow.run('posts', posts3)).status, 'offline')
})

test('flow: a second activation for rows already in flight does nothing; more than 100 rows is refused', async () => {
  let release
  const gate = new Promise(r => { release = r })
  const { calls, flow } = harness({ deletePosts: async (ids) => { await gate; return { done: ids.length, skipped: 0, doneIds: ids, restorableIds: ids, doneItems: [] } } })
  const first = flow.run('posts', posts3)
  await tick(); await tick()
  assert.equal((await flow.run('posts', [posts3[0]])).status, 'busy')
  assert.equal(flow.isRunning('p1'), true)
  release(); await first
  assert.equal(calls.api.filter(c => c[0] === 'deletePosts').length, 1); assert.equal(flow.isRunning('p1'), false)
  const many = Array.from({ length: 101 }, (_, i) => R('posts', 'post', `x${i}`))
  assert.equal((await harness().flow.run('posts', many)).status, 'toomany')
  assert.equal((await harness().flow.run('posts', [])).status, 'empty')
})

test('flow, comments: NOTHING is sent in the 10 s window; Undo cancels it and the rows return (AC7)', async () => {
  const { calls, clock, flow } = harness()
  const cs = [R('comments', 'comment', 'c1'), R('comments', 'reply', 'c2')]
  const res = await flow.run('comments', cs)
  assert.equal(res.status, 'deleted'); assert.equal(res.deferred, true)
  assert.equal(calls.confirm[0].message, 'Replies to them are removed too.')
  assert.deepEqual(calls.removeRows, [['c1', 'c2']]); assert.deepEqual(calls.api, [])
  assert.equal(calls.undo[0].message, '2 deleted'); assert.equal(calls.undo[0].duration, 10000)
  assert.deepEqual([...flow.pendingKeys()].sort(), ['c1', 'c2'])
  clock.advance(5000)
  await calls.undo[0].onUndo()
  assert.deepEqual(calls.restoreRows, [['c1', 'c2']]); assert.deepEqual(calls.ok, ['2 restored'])
  clock.advance(60000); await tick()
  assert.deepEqual(calls.api, [], 'never sent')
  assert.equal(flow.pendingCount(), 0); assert.equal(flow.isRunning('c1'), false); assert.equal(calls.release, calls.busy)
})

test('flow, comments: after the window the real call goes out with only those ids; a late Undo says it cannot be undone (E7)', async () => {
  const { calls, clock, flow } = harness()
  await flow.run('comments', [R('comments', 'comment', 'c1'), R('comments', 'comment', 'c2')])
  clock.advance(10000); await tick(); await tick()
  assert.deepEqual(calls.api, [['deleteComments', ['c1', 'c2'], { keepalive: false }]])
  assert.equal(calls.counts, 1)
  await calls.undo[0].onUndo()
  assert.deepEqual(calls.err, ['This can\u2019t be undone any more.']); assert.deepEqual(calls.restoreRows, [])
})

test('flow, comments: leaving the page (flush) sends what waits; a skipped id is said after the commit', async () => {
  const { calls, flow } = harness({ deleteComments: () => ({ done: 1, skipped: 1, doneIds: ['c1'], restorableIds: [], doneItems: [] }) })
  await flow.run('comments', [R('comments', 'comment', 'c1'), R('comments', 'comment', 'c2')])
  await flow.flushPending({ keepalive: true })
  assert.deepEqual(calls.api, [['deleteComments', ['c1', 'c2'], { keepalive: true }]])
  assert.deepEqual(calls.ok, ['1 done, 1 skipped']); assert.equal(calls.refresh, 1)
})

test('flow, comments: a failed commit puts the rows back and says so', async () => {
  const { calls, flow } = harness({ deleteComments: err(500, 'X') })
  await flow.run('comments', [R('comments', 'comment', 'c1')])
  await flow.flushPending()
  assert.deepEqual(calls.restoreRows, [['c1']]); assert.deepEqual(calls.err, ['We couldn\u2019t delete this. Try again.']); assert.equal(flow.isRunning('c1'), false)
})

test('flow, likes: unlike sends kind + like time; Undo restores through likes/restore with the ORIGINAL times the server removed (AC7)', async () => {
  const { calls, flow } = harness({
    removeLikes: (items) => ({ done: items.length, skipped: 0, doneIds: [], restorableIds: [], doneItems: items.map(i => ({ id: i.id, kind: i.kind === 'reel' ? 'post' : i.kind, likedAt: `2026-12-0${i.id.slice(-1)}T10:00:00.123Z` })) }),
  })
  const likes = [R('likes', 'post', 'l1', { key: 'post:l1', at: '2026-12-01T10:00:00.123Z' }), R('likes', 'comment', 'l2', { key: 'comment:l2', at: '2026-12-02T10:00:00.123Z' })]
  const res = await flow.run('likes', likes)
  assert.equal(res.status, 'deleted'); assert.equal(calls.confirm[0].title, 'Unlike 2 items?')
  assert.deepEqual(calls.api[0], ['removeLikes', [{ id: 'l1', kind: 'post', likedAt: '2026-12-01T10:00:00.123Z' }, { id: 'l2', kind: 'comment', likedAt: '2026-12-02T10:00:00.123Z' }]])
  assert.equal(calls.undo[0].message, '2 unliked')
  await calls.undo[0].onUndo()
  assert.deepEqual(calls.api.at(-1), ['restoreLikes', [{ id: 'l1', kind: 'post', likedAt: '2026-12-01T10:00:00.123Z' }, { id: 'l2', kind: 'comment', likedAt: '2026-12-02T10:00:00.123Z' }]])
  assert.deepEqual(calls.restoreRows, [['post:l1', 'comment:l2']])
})

test('flow, likes: one row from the menu needs no confirm; "Remove" of an unavailable row is one call, no confirm, no Undo (a restore would refuse it)', async () => {
  const one = harness()
  await one.flow.run('likes', [R('likes', 'post', 'l1')], { confirm: false })
  assert.deepEqual(one.calls.confirm, []); assert.equal(one.calls.undo[0].message, 'Unliked')
  const gone = harness()
  const res = await gone.flow.run('likes', [R('likes', 'post', 'l9', { available: false })], { confirm: false, plain: true })
  assert.equal(res.status, 'deleted'); assert.deepEqual(gone.calls.confirm, []); assert.equal(gone.calls.undo.length, 0); assert.deepEqual(gone.calls.ok, ['Removed'])
  assert.equal(gone.calls.api[0][0], 'removeLikes')
  const cm = harness()
  await cm.flow.run('comments', [R('comments', 'comment', 'c9', { available: false })], { confirm: false, plain: true })
  assert.equal(cm.calls.api[0][0], 'deleteComments'); assert.equal(cm.calls.undo.length, 0)
  const bad = harness({ removeLikes: err(500, 'X') })
  await bad.flow.run('likes', [R('likes', 'post', 'l9', { available: false })], { confirm: false, plain: true })
  assert.deepEqual(bad.calls.restoreRows, [['l9']]); assert.deepEqual(bad.calls.err, ['We couldn\u2019t remove this. Try again.'])
})

/* ------------------------------------------------------------------ wire */

const withHttp = async (fake, fn) => {
  const real = { get: http.get, post: http.post }
  Object.assign(http, fake)
  try { await fn() } finally { Object.assign(http, real) }
}

test('the paths are the contract\'s (PHASE0_REPORT 6.1) and no user id travels', async () => {
  const seen = []
  await withHttp({
    get: async (p, q) => { seen.push(['GET', p, q]); return p.endsWith('/summary') ? { counts: { posts: 24, comments: 310, likes: 1200 }, countCap: 10000 } : { items: [], nextCursor: null } },
    post: async (p, b, o) => { seen.push(['POST', p, b, o]); return { done: 1, skipped: 0 } },
  }, async () => {
    const m = A.activityManage
    assert.deepEqual(await m.summary(), { posts: 24, comments: 310, likes: 1200, cap: 10000 })
    await m.list('likes', { type: 'comment', sort: 'asc', from: '2026-12-01T00:00:00.000Z', to: undefined, cursor: 'c1', limit: 99 })
    await m.list('posts', { sort: 'desc' })
    await m.deletePosts(['a', 'b']); await m.restorePosts(['a']); await m.deleteComments(['c'], { keepalive: true })
    await m.removeLikes([{ id: 'l', kind: 'post', likedAt: '2026-12-01T00:00:00.000Z' }, { id: 'm', kind: 'comment' }])
    await m.restoreLikes([{ id: 'l', kind: 'post', likedAt: '2026-12-01T00:00:00.000Z' }])
    await assert.rejects(() => m.list('watched', {}))
  })
  const base = '/api/v1/users/me/activity/manage'
  assert.deepEqual(seen[0], ['GET', `${base}/summary`, undefined])
  assert.deepEqual(seen[1], ['GET', `${base}/likes`, { type: 'comment', sort: 'asc', from: '2026-12-01T00:00:00.000Z', to: undefined, cursor: 'c1', limit: 30 }], 'the page size never goes over 30')
  assert.equal(seen[2][1], `${base}/posts`)
  assert.deepEqual(seen[3], ['POST', `${base}/posts/delete`, { ids: ['a', 'b'] }, undefined])
  assert.deepEqual(seen[4], ['POST', `${base}/posts/restore`, { ids: ['a'] }, undefined])
  assert.deepEqual(seen[5], ['POST', `${base}/comments/delete`, { ids: ['c'] }, { keepalive: true }])
  assert.deepEqual(seen[6], ['POST', `${base}/likes/remove`, { items: [{ id: 'l', kind: 'post', likedAt: '2026-12-01T00:00:00.000Z' }, { id: 'm', kind: 'comment' }] }, undefined])
  assert.deepEqual(seen[7], ['POST', `${base}/likes/restore`, { items: [{ id: 'l', kind: 'post', likedAt: '2026-12-01T00:00:00.000Z' }] }, undefined])
  assert.ok(!JSON.stringify(seen).match(/userId|user_id/), 'the caller is the token, never a field')
})

test('adapters: posts tab row (reel, held, story), comments row (reply, unavailable), likes row (post, comment, unavailable)', () => {
  const p = A.manageItemFrom({ id: 'p1', tab: 'posts', kind: 'reel', at: '2026-12-29T07:12:09.123Z', available: true, audience: 'followers', reviewState: 'under_review', editedAt: null, canEdit: false, canChangeAudience: false,
    content: { id: 'p1', kind: 'reel', caption: null, thumbUrl: 'https://x/y.jpg', aspect: 0.5625, durationMs: 15000, mediaCount: 1, expiresAt: null } })
  assert.equal(p.key, 'p1'); assert.equal(p.kind, 'reel'); assert.equal(p.audience, 'followers'); assert.equal(p.reviewState, 'under_review'); assert.equal(p.canEdit, false)
  assert.equal(p.content.caption, ''); assert.equal(p.atMs, Date.parse('2026-12-29T07:12:09.123Z')); assert.equal(p.postId, 'p1')
  const c = A.manageItemFrom({ id: 'c1', tab: 'comments', kind: 'reply', at: '2026-12-28T10:00:00Z', available: true, comment: { id: 'c1', text: 'yes', postId: 'p9', parentId: 'c0' }, content: { id: 'p9', kind: 'post', caption: 'x', thumbUrl: null, author: { id: 'u1', name: 'Aso', username: 'aso', verified: true, avatarUrl: null } } })
  assert.equal(c.text, 'yes'); assert.equal(c.postId, 'p9'); assert.equal(c.comment.parentId, 'c0'); assert.equal(c.content.author.name, 'Aso'); assert.equal(c.content.author.verified, true)
  const cu = A.manageItemFrom({ id: 'c2', tab: 'comments', kind: 'comment', at: '2026-12-28T10:00:00Z', available: false, comment: { id: 'c2', text: 'mine' } })
  assert.equal(cu.available, false); assert.equal(cu.text, 'mine'); assert.equal(cu.content, null)
  const l = A.manageItemFrom({ id: 'p5', tab: 'likes', kind: 'post', at: '2026-12-20T10:00:00.123Z', available: true, content: { id: 'p5', kind: 'post', caption: 'hi' }, comment: null })
  assert.equal(l.key, 'post:p5')
  const lc = A.manageItemFrom({ id: 'c5', tab: 'likes', kind: 'comment', at: '2026-12-20T10:00:00Z', available: true, comment: { id: 'c5', text: 'a', postId: 'p5' }, content: { id: 'p5', kind: 'post' } })
  assert.equal(lc.key, 'comment:c5'); assert.equal(lc.postId, 'p5')
  assert.notEqual(A.manageItemFrom({ id: 'c5', tab: 'likes', kind: 'post', at: '', available: false }).key, lc.key, 'a post and a comment with one id are two rows')
  assert.equal(A.manageItemFrom({ tab: 'posts' }), null); assert.equal(A.manageItemFrom({ id: 'x', tab: 'weird' }), null); assert.equal(A.manageItemFrom(null), null)
  assert.equal(A.rowKey('likes', 'reel', 'r'), 'post:r')
})

test('pageFrom and bulkFrom are defensive: junk rows are dropped, missing arrays are empty, counts are never negative', () => {
  const page = A.pageFrom({ items: [{ id: 'a', tab: 'posts', at: '2026-01-01T00:00:00Z' }, null, { tab: 'posts' }], nextCursor: 'abc' })
  assert.equal(page.items.length, 1); assert.equal(page.nextCursor, 'abc')
  assert.equal(A.pageFrom({}).nextCursor, null); assert.deepEqual(A.pageFrom(undefined).items, [])
  assert.deepEqual(A.bulkFrom({ done: 2, skipped: 1, doneIds: [1, 2], restorableIds: ['a'], doneItems: [{ id: 'l', kind: 'comment', likedAt: 't' }, null] }),
    { done: 2, skipped: 1, doneIds: ['1', '2'], restorableIds: ['a'], doneItems: [{ id: 'l', kind: 'comment', likedAt: 't' }] })
  assert.deepEqual(A.bulkFrom(undefined), { done: 0, skipped: 0, doneIds: [], restorableIds: [], doneItems: [] })
  assert.equal(A.bulkFrom({ done: -3 }).done, 0)
  assert.equal(A.summaryFrom({}).cap, 10000)
  assert.equal(A.isInvalidCursor({ code: 'invalid_cursor' }), true); assert.equal(A.isInvalidCursor({ code: 'X' }), false)
})

/* ---------------------------------------------------------------- guards */

test('strings: English only, every key the code asks for exists, and the brief\'s words are there', () => {
  assert.equal(t('activity.title'), 'Your activity'); assert.equal(t('activity.unavailable'), 'This post is no longer available'); assert.equal(t('activity.loadFailed'), 'Couldn\u2019t load. Try again.')
  assert.equal(t('activity.doneSkipped', { done: 2, skipped: 1 }), '2 done, 1 skipped'); assert.equal(t('activity.selected', { count: 3 }), '3 selected')
  assert.equal(t('activity.nope'), '', 'an unknown key gives nothing, never a raw key')
  assert.equal(activityPlural('activity.deletedN', 1), 'activity.deletedN_one'); assert.equal(activityPlural('activity.deletedN', 0), 'activity.deletedN_other')
  for (const v of Object.values(ACTIVITY_MANAGE_STRINGS)) assert.doesNotMatch(v, /[\u0600-\u06FF\u0750-\u077F]/, 'no Arabic-script drafts (owner rule)')
  const used = new Set()
  for (const f of ['src/components/activity/ManageFilters.jsx', 'src/components/activity/ManageRow.jsx', 'src/components/activity/ManagePanel.jsx', 'src/components/activity/CommentEditDialog.jsx', 'src/pages/ActivityManagePage.jsx', 'src/lib/activityManage/flow.js', 'src/lib/activityManage/bulk.js', 'src/lib/activityManage/labels.js'])
    for (const m of src(f).matchAll(/['`](activity\.[A-Za-z0-9_.]+)['`]/g)) used.add(m[1])
  const missing = [...used].filter(k => !(k in ACTIVITY_MANAGE_STRINGS) && !(`${k}_one` in ACTIVITY_MANAGE_STRINGS) && !k.endsWith('.'))
  assert.deepEqual(missing.filter(k => !/\$\{/.test(k)), [])
})

test('routes: /activity is the manage page, the old history moved to /activity/log, Recently deleted stays', () => {
  const app = src('src/App.jsx')
  assert.match(app, /path="activity" element=\{<ActivityManagePage\/>\}/)
  assert.match(app, /path="activity\/log" element=\{<ActivityPage\/>\}/)
  assert.match(app, /path="activity\/deleted"/)
  assert.match(src('src/pages/ActivityManagePage.jsx'), /to="\/activity\/log"/, 'the manage page links to the log')
  assert.match(src('src/pages/ActivityManagePage.jsx'), /RecentlyDeletedLink/, 'and to Recently deleted')
  assert.match(src('src/api/index.js'), /activityManage,/)
})

test('the confirm uses the one AlertDialog (focus on Cancel) and the one Undo toast; Delete is the destructive variant; nothing logs', () => {
  const rt = src('src/lib/activityManage/runtime.js')
  assert.match(rt, /askAlert/); assert.match(rt, /showUndoToast/)
  assert.match(src('src/components/activity/ManagePanel.jsx'), /variant="destructive"/)
  assert.match(src('src/components/postActions/PostActionsHost.jsx'), /AlertDialogCancel/)
  const files = ['src/api/activityManage.js', 'src/components/activity/ManageFilters.jsx', 'src/components/activity/ManageRow.jsx', 'src/components/activity/ManagePanel.jsx', 'src/components/activity/CommentEditDialog.jsx', 'src/pages/ActivityManagePage.jsx', 'src/mock/handlers/manage.js',
    ...['bulk', 'filters', 'flow', 'labels', 'list', 'runtime', 'selection', 'undoQueue', 'useManageList'].map(n => `src/lib/activityManage/${n}.js`), 'src/lib/activityManageStrings.js']
  for (const f of files) assert.doesNotMatch(src(f).replace(/\/\*[\s\S]*?\*\//g, ''), /console\.(log|info|warn|error|debug)/, f)
})

test('no yellow, no palette colours, logical sides only in the new screens', () => {
  const files = ['src/components/activity/ManageFilters.jsx', 'src/components/activity/ManageRow.jsx', 'src/components/activity/ManagePanel.jsx', 'src/components/activity/CommentEditDialog.jsx', 'src/pages/ActivityManagePage.jsx']
  for (const f of files) {
    const s = src(f).replace(/\/\*[\s\S]*?\*\//g, '')
    assert.doesNotMatch(s, /yellow|amber|gold|#[0-9a-fA-F]{3,8}\b|warn(?:ing)?-/i, f)
    assert.doesNotMatch(s, /(?<![\w-])(?:ml|mr|pl|pr|left|right)-(?:\d|\[|px|auto)|text-(?:left|right)\b/, `${f}: physical sides`)
    assert.doesNotMatch(s, /letter-spacing|tracking-/, `${f}: zero letter spacing`)
  }
})

test('the mock handlers answer the same shapes and honour the cursor, the filters, the 100 cap and Undo', async () => {
  const { routes } = await import('../src/mock/handlers/manage.js')
  const db = {}
  const go = (m, path, ctx = {}) => { const r = routes.find(x => x.m === m && x.p.test(path)); assert.ok(r, `${m} ${path}`); return r.fn(db, { query: {}, ...ctx }) }
  const base = '/api/v1/users/me/activity/manage'
  const sum = go('GET', `${base}/summary`)
  assert.ok(sum.counts.posts > 30 && sum.counts.comments > 30 && sum.counts.likes > 30)
  const p1 = go('GET', `${base}/posts`, { query: { limit: 30 } })
  assert.equal(p1.items.length, 30); assert.ok(p1.nextCursor)
  const p2 = go('GET', `${base}/posts`, { query: { limit: 30, cursor: p1.nextCursor } })
  assert.equal(new Set([...p1.items, ...p2.items].map(x => x.id)).size, p1.items.length + p2.items.length, 'no duplicates')
  const asc = go('GET', `${base}/posts`, { query: { sort: 'asc' } })
  assert.ok(Date.parse(asc.items[0].at) <= Date.parse(asc.items.at(-1).at))
  assert.ok(go('GET', `${base}/posts`, { query: { type: 'story' } }).items.every(x => x.kind === 'story'))
  assert.throws(() => go('GET', `${base}/posts`, { query: { type: 'reply' } }))
  const del = go('POST', `${base}/posts/delete`, { body: { ids: [p1.items[0].id, 'nope'] } })
  assert.equal(del.done, 1); assert.equal(del.skipped, 1)
  assert.equal(go('POST', `${base}/posts/restore`, { body: { ids: del.restorableIds } }).done, 1)
  assert.throws(() => go('POST', `${base}/posts/delete`, { body: { ids: Array.from({ length: 101 }, (_, i) => `x${i}`) } }))
  const likes = go('GET', `${base}/likes`).items
  const rm = go('POST', `${base}/likes/remove`, { body: { items: [{ id: likes[0].id, kind: likes[0].kind }] } })
  assert.equal(rm.done, 1)
  assert.equal(go('POST', `${base}/likes/restore`, { body: { items: rm.doneItems } }).done, 1)
  assert.ok(go('GET', `${base}/likes`).items.some(x => x.id === likes[0].id && x.at === likes[0].at), 'the original like time came back')
  assert.ok(go('GET', `${base}/comments`).items.some(x => x.available === false), 'the fixture has an unavailable row')
})

test('a post the server says cannot be deleted (held by moderators) gets no Delete in its menu', async () => {
  const { rowMenuPlan } = await import('../src/lib/activityManage/bulk.js')
  const { manageItemFrom } = await import('../src/api/activityManage.js')
  const held = manageItemFrom({ tab: 'posts', id: 'p1', kind: 'post', at: '2026-12-30T10:00:00Z', available: true, reviewState: 'under_review', canDelete: false, canEdit: true })
  assert.equal(held.canDelete, false)
  assert.ok(!rowMenuPlan(held).some(x => x.id === 'delete'))
  const normal = manageItemFrom({ tab: 'posts', id: 'p2', kind: 'post', at: '2026-12-30T10:00:00Z', available: true, canDelete: true })
  assert.ok(rowMenuPlan(normal).some(x => x.id === 'delete'))
})
