// Reels tabs: only Latest + Following; stale names fall back to Latest; the choice is remembered; Latest is newest first.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REEL_TABS, DEFAULT_REEL_TAB, REEL_TAB_KEY, normalizeReelTab, initialReelTab, rememberReelTab, reelTabLabel,
  tabNeedsSignIn, newestFirst, mergeNewestFirst, utcDay, nextDay,
} from '../src/lib/reelTabs.js'

const memory = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m } }

test('exactly two tabs: For you and Following, default For you (Latest is not a tab)', () => {
  assert.deepEqual([...REEL_TABS], ['FOR_YOU', 'FOLLOWING'])
  assert.equal(DEFAULT_REEL_TAB, 'FOR_YOU')
  assert.deepEqual(REEL_TABS.map(reelTabLabel), ['For you', 'Following'])
  assert.ok(!REEL_TABS.includes('LATEST'))
})

test('normalize: following in any spelling, everything else (latest, friends, junk) → For you', () => {
  for (const v of ['FOLLOWING', 'following', ' Following ', 'Following']) assert.equal(normalizeReelTab(v), 'FOLLOWING')
  for (const v of ['FOR_YOU', 'for-you', 'For you', 'LATEST', 'latest', 'FRIENDS', 'friends', '', null, undefined, 'junk', 42]) assert.equal(normalizeReelTab(v), 'FOR_YOU')
})

test('deep link: an explicit name wins; an old Latest / Friends link falls back to For you, not to the remembered tab', () => {
  const st = memory(); st.setItem(REEL_TAB_KEY, 'FOLLOWING')
  assert.equal(initialReelTab('following', st), 'FOLLOWING')
  assert.equal(initialReelTab('latest', st), 'FOR_YOU')
  assert.equal(initialReelTab('friends', st), 'FOR_YOU')
  assert.equal(initialReelTab(undefined, st), 'FOLLOWING')       // nothing requested → what the reader chose last
  assert.equal(initialReelTab('', st), 'FOLLOWING')
})

test('the selection is remembered; a stale stored value (LATEST, FRIENDS) becomes For you', () => {
  const st = memory()
  assert.equal(initialReelTab(undefined, st), 'FOR_YOU')
  rememberReelTab('FOLLOWING', st)
  assert.equal(st._m.get(REEL_TAB_KEY), 'FOLLOWING')
  assert.equal(initialReelTab(undefined, st), 'FOLLOWING')
  for (const stale of ['FRIENDS', 'LATEST']) { st._m.set(REEL_TAB_KEY, stale); assert.equal(initialReelTab(undefined, st), 'FOR_YOU', stale) }
  rememberReelTab('LATEST', st)
  assert.equal(st._m.get(REEL_TAB_KEY), 'FOR_YOU')
})

test('storage that throws (private mode) never breaks the tab choice', () => {
  const bad = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  assert.equal(initialReelTab(undefined, bad), 'FOR_YOU')
  assert.doesNotThrow(() => rememberReelTab('FOLLOWING', bad))
})

test('only Following needs a signed-in reader', () => {
  assert.equal(tabNeedsSignIn('FOLLOWING'), true)
  assert.equal(tabNeedsSignIn('LATEST'), false)
  assert.equal(tabNeedsSignIn('for-you'), false)
})

test('Latest is newest first, stable, undated rows last', () => {
  const rows = [
    { id: 'a', createdAt: '2026-12-18T10:00:00Z' },
    { id: 'b', publishedAt: '2026-12-20T09:00:00Z' },
    { id: 'c' },
    { id: 'd', createdAt: '2026-12-20T09:00:00Z' },     // same instant as b → keeps its position after b
    { id: 'e', createdAt: '2026-12-19T00:00:00Z' },
    { id: 'f' },
  ]
  assert.deepEqual(newestFirst(rows).map(r => r.id), ['b', 'd', 'e', 'a', 'c', 'f'])
  assert.deepEqual(newestFirst(null), [])
})

test('merging a page never repeats an id and keeps newest first', () => {
  const have = [{ id: '1', createdAt: '2026-12-20T00:00:00Z' }, { id: '2', createdAt: '2026-12-19T00:00:00Z' }]
  const page = [{ id: '2', createdAt: '2026-12-19T00:00:00Z' }, { id: '3', createdAt: '2026-12-18T00:00:00Z' }]
  assert.deepEqual(mergeNewestFirst(have, page).map(r => r.id), ['1', '2', '3'])
})

test('day buckets walk backwards in UTC and stop at the limit', () => {
  const today = Date.parse('2026-12-20T23:59:00Z')
  assert.equal(utcDay(today, 0), '2026-12-20')
  assert.equal(utcDay(today, 1), '2026-12-19')
  assert.equal(utcDay(today, 20), '2026-11-30')
  assert.equal(nextDay('2026-12-20', today, 60), '2026-12-19')
  assert.equal(nextDay('2026-12-19', today, 1), null)          // 2026-12-18 is 2 days back > limit 1
  assert.equal(nextDay('not-a-day', today), null)
  // month and year boundaries
  assert.equal(nextDay('2027-01-01', Date.parse('2027-01-01T00:00:00Z')), '2026-12-31')
})
