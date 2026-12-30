// Home feed tabs (docs/feed-tabs): exactly For you + Following; stale names → For you; an empty page with a cursor is not an empty feed;
// the Reels viewer shows For you (engine, latest fallback) + Following. No DOM, no network.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FEED_TABS, DEFAULT_FEED_TAB, FEED_MODE_OF_TAB, normalizeFeedTab, initialFeedTab, readFilled } from '../src/lib/feedTabs.js'

const src = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('Home has exactly two tabs, For you first, each reading its own endpoint mode', () => {
  assert.deepEqual([...FEED_TABS], ['FOR_YOU', 'FOLLOWING'])
  assert.equal(DEFAULT_FEED_TAB, 'FOR_YOU')
  assert.deepEqual({ ...FEED_MODE_OF_TAB }, { FOR_YOU: 'for-you', FOLLOWING: 'latest' })
  const page = src('src/pages/FeedPage.jsx')
  const tabs = page.slice(page.indexOf('const TABS = ['), page.indexOf(']\n', page.indexOf('const TABS = [')))
  assert.equal((tabs.match(/\['[A-Z_]+',/g) || []).length, 2)
  for (const gone of ['FRIENDS', 'TRENDING', 'RESEARCH', 'QUESTIONS']) assert.ok(!tabs.includes(`'${gone}'`), gone)
  assert.doesNotMatch(page, /TrendingScopePicker|trendScope/)
})

test('a stale or unknown tab name (old link, typo, a removed tab) opens For you', () => {
  for (const v of ['FRIENDS', 'trending', 'Research', 'questions', 'latest', '', null, undefined, 'junk', 7]) assert.equal(normalizeFeedTab(v), 'FOR_YOU', String(v))
  for (const v of ['FOLLOWING', 'following', ' Following ']) assert.equal(normalizeFeedTab(v), 'FOLLOWING')
  assert.equal(initialFeedTab('?tab=following'), 'FOLLOWING')
  assert.equal(initialFeedTab('?tab=trending'), 'FOR_YOU')
  assert.equal(initialFeedTab(''), 'FOR_YOU')
  assert.equal(initialFeedTab('?x=1'), 'FOR_YOU')
})

test('empty states: For you "Your feed is quiet", Following says to follow people; both offer Try again', () => {
  const page = src('src/pages/FeedPage.jsx')
  assert.match(page, /FOR_YOU: \['Your feed is quiet'/)
  assert.match(page, /FOLLOWING: \['Nothing from people you follow yet', 'Follow people to fill this tab\.'\]/)
  assert.match(page, /action=\{<Button type="button" variant="secondary" onClick=\{load\}>Try again<\/Button>\}\/>\s*\)/)
  assert.match(page, /Couldn’t load the feed/)                       // a failed first page: the retry state, never a blank list
})

test('an empty page WITH a cursor means "keep reading" (the server filtered that whole window), up to a cap', async () => {
  const pages = [
    { items: [], nextCursor: 'c1', sessionId: 's' },
    { items: [], nextCursor: 'c2', sessionId: 's' },
    { items: [{ id: 'a' }], nextCursor: 'c3', sessionId: 's' },
  ]
  const asked = []
  const seen = []
  const res = await readFilled(async (c) => { asked.push(c); return pages[asked.length - 1] }, null, { onPage: (r) => seen.push(r.nextCursor) })
  assert.deepEqual(asked, [null, 'c1', 'c2']); assert.deepEqual(res.items, [{ id: 'a' }]); assert.equal(res.nextCursor, 'c3')
  assert.deepEqual(seen, ['c1', 'c2', 'c3'])
  // a page with rows stops at once; a null cursor stops at once (a true end)
  let n = 0
  assert.equal((await readFilled(async () => { n++; return { items: [{ id: 1 }], nextCursor: 'x' } })).items.length, 1); assert.equal(n, 1)
  n = 0
  assert.deepEqual((await readFilled(async () => { n++; return { items: [], nextCursor: null } })).items, []); assert.equal(n, 1)
  // never an endless walk
  n = 0
  const stuck = await readFilled(async () => { n++; return { items: [], nextCursor: 'again' } }, null, { maxHops: 3 })
  assert.equal(n, 4); assert.deepEqual(stuck.items, [])
  // an error propagates (the retry state)
  await assert.rejects(readFilled(async () => { throw new Error('x') }), /x/)
})

test('the Home page walks empty pages on load AND on load-more, ignores a late answer of another tab, and drops the old Trending picker', () => {
  const page = src('src/pages/FeedPage.jsx')
  assert.equal((page.match(/readFilled\(read,/g) || []).length, 2)
  assert.match(page, /seq === loadSeq\.current/); assert.match(page, /if \(!live\(\)\) return; apply\(res, true\)/)
})

test('Reels viewer: tabs are For you + Following; For you falls back to the newest public reels; LATEST is no tab', () => {
  const r = src('src/components/Reels.jsx')
  assert.match(r, /\[\['FOR_YOU', reelText\('tabForYou', lang\)\], \['FOLLOWING', reelText\('tabFollowing', lang\)\]\]/)
  assert.doesNotMatch(r, /tab === 'LATEST'|\['LATEST',/)
  const forYou = r.slice(r.indexOf('api.reels.feedV2({ batch: 10 })'))
  assert.ok(forYou.indexOf('loadLatestPage(null)') > 0 && forYou.indexOf('loadLatestPage(null)') < forYou.indexOf('api.reels.forYou()'), 'latest is tried before the older reads')
  assert.match(r, /readFailed/)                                       // engine failure + nothing found → Retry, not "No reels yet"
  assert.match(r, /guest \? 'FOR_YOU'/)
  assert.match(src('src/pages/ReelsPage.jsx'), /for-you\|following/)
  assert.match(src('src/lib/reelStrings.js'), /tabForYou: 'For you'/)
})
