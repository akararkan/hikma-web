// Comment order: three orders, default Most relevant, remembered per surface; what each server is asked for; the
// client-side comparator (research comments); the viewer's own new comments survive a re-order.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COMMENT_ORDERS, DEFAULT_COMMENT_ORDER, COMMENT_SURFACES, COMMENT_ORDER_LABELS, commentOrderKey, normalizeCommentOrder,
  readCommentOrder, rememberCommentOrder, sortRequest, commentComparator, sortComments, keepOwnComments, appendCommentPage,
} from '../src/lib/commentSort.js'

const memory = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m } }
const row = (id, createdAt, likes = 0, replyCount = 0) => ({ id, createdAt, likes, replyCount })
const ids = (list) => list.map(c => c.id).join(' ')

test('three orders, Most relevant first and default; English labels', () => {
  assert.deepEqual([...COMMENT_ORDERS], ['relevant', 'newest', 'oldest'])
  assert.equal(DEFAULT_COMMENT_ORDER, 'relevant')
  assert.deepEqual(COMMENT_ORDERS.map(o => COMMENT_ORDER_LABELS[o]), ['Most relevant', 'Newest', 'Oldest'])
})

test('normalize: known names in any case, the servers\' "top", everything else → Most relevant', () => {
  assert.equal(normalizeCommentOrder('newest'), 'newest')
  assert.equal(normalizeCommentOrder(' OLDEST '), 'oldest')
  assert.equal(normalizeCommentOrder('top'), 'relevant')
  for (const v of ['', null, undefined, 'junk', 42, 'createdAt,desc']) assert.equal(normalizeCommentOrder(v), 'relevant')
})

test('the choice is remembered per surface and nothing else is touched', () => {
  const st = memory()
  for (const s of COMMENT_SURFACES) assert.equal(readCommentOrder(s, st), 'relevant')
  assert.equal(rememberCommentOrder('posts', 'newest', st), 'newest')
  assert.equal(rememberCommentOrder('research', 'oldest', st), 'oldest')
  assert.equal(readCommentOrder('posts', st), 'newest')
  assert.equal(readCommentOrder('research', st), 'oldest')
  assert.equal(readCommentOrder('qna', st), 'relevant')
  assert.equal(readCommentOrder('reels', st), 'relevant')
  assert.deepEqual([...st._m.keys()].sort(), [commentOrderKey('posts'), commentOrderKey('research')].sort())
  assert.equal(rememberCommentOrder('qna', 'nonsense', st), 'relevant')           // junk is never stored as junk
  st.setItem(commentOrderKey('reels'), 'sideways'); assert.equal(readCommentOrder('reels', st), 'relevant')
})

test('a storage that throws falls back to the default without throwing', () => {
  const broken = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  assert.equal(readCommentOrder('posts', broken), 'relevant')
  assert.equal(rememberCommentOrder('posts', 'oldest', broken), 'oldest')
})

test('wire names: posts relevant|newest|oldest, Q&A top|newest|oldest', () => {
  assert.deepEqual(COMMENT_ORDERS.map(o => sortRequest('posts', o)), [
    { server: true, param: 'relevant', via: null }, { server: true, param: 'newest', via: null }, { server: true, param: 'oldest', via: null },
  ])
  assert.deepEqual(COMMENT_ORDERS.map(o => sortRequest('qna', o).param), ['top', 'newest', 'oldest'])
  assert.ok(COMMENT_ORDERS.every(o => sortRequest('qna', o).server))
})

test('wire names: reels top|newest on the reel route, oldest through the post route', () => {
  assert.deepEqual(sortRequest('reels', 'relevant'), { server: true, param: 'top', via: null })
  assert.deepEqual(sortRequest('reels', 'newest'), { server: true, param: 'newest', via: null })
  assert.deepEqual(sortRequest('reels', 'oldest'), { server: true, param: 'oldest', via: 'posts' })
})

test('wire names: research asks its server for all three orders', () => {
  for (const o of COMMENT_ORDERS) {
    assert.equal(sortRequest('research', o).param, o)
    assert.equal(sortRequest('research', o).server, true)
    assert.equal(sortRequest('research', o).via, null)
  }
})

test('an unknown surface or order asks like a post in the default order', () => {
  assert.deepEqual(sortRequest('nowhere', 'junk'), { server: true, param: 'relevant', via: null })
})

const LIST = [
  row('b', '2026-12-02T10:00:00Z', 1, 0),
  row('a', '2026-12-01T10:00:00Z', 5, 0),
  row('d', '2026-12-04T10:00:00Z', 1, 3),
  row('c', '2026-12-03T10:00:00Z', 1, 3),
  row('e', '2026-12-05T10:00:00Z', 0, 0),
]

test('newest and oldest go by the timestamp', () => {
  assert.equal(ids(sortComments(LIST, 'newest')), 'e d c b a')
  assert.equal(ids(sortComments(LIST, 'oldest')), 'a b c d e')
})

test('most relevant: likes, then replies, then newest', () => {
  assert.equal(ids(sortComments(LIST, 'relevant')), 'a d c b e')
})

test('the comparator is total: equal rows end on the id, missing numbers and dates count as zero', () => {
  const same = [row('z', '2026-12-01T10:00:00Z'), row('y', '2026-12-01T10:00:00Z'), row('x', '2026-12-01T10:00:00Z')]
  for (const o of COMMENT_ORDERS) assert.equal(ids(sortComments(same, o)), 'x y z')
  const odd = [{ id: 'n' }, row('m', '2026-12-01T10:00:00Z', 2)]
  assert.equal(ids(sortComments(odd, 'relevant')), 'm n')
  assert.equal(ids(sortComments(odd, 'oldest')), 'n m')
  assert.equal(commentComparator('junk')(LIST[1], LIST[0]) < 0, true)              // junk order = most relevant
})

test('sorting returns a copy and leaves the given list alone', () => {
  const before = ids(LIST)
  const out = sortComments(LIST, 'oldest')
  assert.notEqual(out, LIST)
  assert.equal(ids(LIST), before)
  assert.deepEqual(sortComments(null, 'newest'), [])
})

test('the viewer\'s own new comments and rows still sending lead in every order, in the order they had', () => {
  const list = [...LIST, row('tmp-1', null), row('mine', '2026-11-01T10:00:00Z')]
  const own = new Set(['mine'])
  assert.equal(ids(sortComments(list, 'newest', { own })), 'tmp-1 mine e d c b a')
  assert.equal(ids(sortComments(list, 'oldest', { own })), 'tmp-1 mine a b c d e')
  assert.equal(ids(sortComments(list, 'relevant', { own })), 'tmp-1 mine a d c b e')
})

test('a refetched first page keeps own comments it does not contain, without repeating the ones it does', () => {
  const prev = [row('a'), row('mine'), row('tmp-9'), row('other')]
  const own = new Set(['mine'])
  assert.equal(ids(keepOwnComments([row('x'), row('y')], prev, own, 'end')), 'x y mine tmp-9')
  assert.equal(ids(keepOwnComments([row('x'), row('y')], prev, own, 'start')), 'mine tmp-9 x y')
  assert.equal(ids(keepOwnComments([row('mine'), row('x')], prev, own, 'end')), 'mine x tmp-9')
  const fetched = [row('x')]
  assert.equal(keepOwnComments(fetched, prev, new Set(), 'end').length, 2)          // the tmp row only
  assert.equal(keepOwnComments(fetched, null, own), fetched)                        // nothing to keep → the page itself
  assert.deepEqual(keepOwnComments(null, null, own), [])
})

test('a later page is appended without duplicates', () => {
  assert.equal(ids(appendCommentPage([row('a'), row('b')], [row('b'), row('c')])), 'a b c')
  assert.equal(ids(appendCommentPage(null, [row('a')])), 'a')
  assert.equal(ids(appendCommentPage([row('a')], null)), 'a')
})
