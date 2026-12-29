// Frame-level seen store: resume at the first unseen frame, the ring only goes dark when the LAST frame is reached.
import test from 'node:test'
import assert from 'node:assert/strict'

// a tiny localStorage shim (the module reads the global)
const NOW = Date.now()
const T = (n) => NOW - 600000 + n          // realistic epoch stamps (the store prunes anything older than a story can live)
const mem = new Map()
globalThis.localStorage = { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) }

const { isStoryUnseen, markStorySeen, isItemSeen, markItemsSeen, resetStorySeen, resetItemSeen } = await import('../src/lib/storySeen.js')

test('frames are remembered by id; unknown frames are unseen', () => {
  resetStorySeen(); resetItemSeen()
  assert.equal(isItemSeen('s1'), false)
  markItemsSeen('u1', [{ id: 's1', createdAtMs: T(1000) }])
  assert.equal(isItemSeen('s1'), true)
  assert.equal(isItemSeen('s2'), false)
  assert.equal(isItemSeen(null), false)
})

test('the ring stays lit until the LAST frame is seen (stamp = furthest frame, not the newest)', () => {
  resetStorySeen(); resetItemSeen()
  const t = [T(1000), T(2000), T(3000)]
  assert.equal(isStoryUnseen('u1', T(3000)), true)                       // never opened
  markItemsSeen('u1', [{ id: 'a', createdAtMs: t[0] }])
  assert.equal(isStoryUnseen('u1', T(3000)), true)                       // saw 1 of 3 → still lit
  markItemsSeen('u1', [{ id: 'b', createdAtMs: t[1] }])
  assert.equal(isStoryUnseen('u1', T(3000)), true)                       // 2 of 3 → still lit
  markItemsSeen('u1', [{ id: 'c', createdAtMs: t[2] }])
  assert.equal(isStoryUnseen('u1', T(3000)), false)                      // all seen → dark
})

test('a newer frame relights a ring that was dark', () => {
  resetStorySeen(); resetItemSeen()
  markItemsSeen('u1', [{ id: 'a', createdAtMs: T(1000) }])
  assert.equal(isStoryUnseen('u1', T(1000)), false)
  assert.equal(isStoryUnseen('u1', T(5000)), true)
})

test('the stamp never moves backwards when an older frame is replayed', () => {
  resetStorySeen(); resetItemSeen()
  markItemsSeen('u1', [{ id: 'c', createdAtMs: T(3000) }])
  markItemsSeen('u1', [{ id: 'a', createdAtMs: T(1000) }])
  assert.equal(isStoryUnseen('u1', T(3000)), false)
})

test('empty or malformed input does nothing', () => {
  resetStorySeen(); resetItemSeen()
  markItemsSeen('u1', [])
  markItemsSeen('u1', [null, {}, { id: null }])
  assert.equal(isStoryUnseen('u1', T(1000)), true)
})

test('author-level marking still works as before', () => {
  resetStorySeen(); resetItemSeen()
  markStorySeen('u9', T(5000))
  assert.equal(isStoryUnseen('u9', T(5000)), false)
  assert.equal(isStoryUnseen('u9', T(6000)), true)
})
