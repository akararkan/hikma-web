// Search attribution (post-click signals). Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSearchAttribution } from '../src/lib/searchAttribution.js'

const memStore = () => { const m = new Map(); return { get: k => m.get(k) ?? null, set: (k, v) => m.set(k, v) } }

test('only items opened from search report, each event at most once per click', () => {
  const sent = []
  const a = createSearchAttribution({ store: memStore(), sink: e => sent.push(e), now: () => 1000 })
  assert.equal(a.report('p1', 'WATCH_COMPLETE', 12000), false)          // never clicked from search
  a.remember({ queryId: 'q1', contentType: 'POST', contentId: 'p1', position: 3 })
  assert.equal(a.report('p1', 'WATCH_COMPLETE', 12000), true)
  assert.equal(a.report('p1', 'WATCH_COMPLETE', 15000), false)          // once
  assert.equal(a.report('p1', 'SAVE'), true)
  assert.deepEqual(sent, [
    { queryId: 'q1', contentType: 'POST', contentId: 'p1', position: 3, event: 'WATCH_COMPLETE', dwellMs: 12000 },
    { queryId: 'q1', contentType: 'POST', contentId: 'p1', position: 3, event: 'SAVE' },
  ])
})

test('a click expires after 30 minutes; a new click on the same item replaces the old one', () => {
  let t = 0
  const sent = []
  const a = createSearchAttribution({ store: memStore(), sink: e => sent.push(e), now: () => t })
  a.remember({ queryId: 'q1', contentType: 'REEL', contentId: 'r1', position: 0 })
  t = 31 * 60 * 1000
  assert.equal(a.origin('r1'), null)
  assert.equal(a.report('r1', 'WATCH_COMPLETE'), false)
  a.remember({ queryId: 'q2', contentType: 'REEL', contentId: 'r1', position: 1 })
  assert.equal(a.report('r1', 'WATCH_COMPLETE'), true)
  assert.equal(sent[0].queryId, 'q2')
  assert.equal(sent[0].contentType, 'REEL')
})

test('unknown content types are sent as POST; missing ids are ignored; broken storage never throws', () => {
  const sent = []
  const broken = { get: () => '{not json', set: () => { throw new Error('quota') } }
  const a = createSearchAttribution({ store: broken, sink: e => sent.push(e), now: () => 0 })
  a.remember({ queryId: null, contentId: 'x' })
  assert.equal(a.origin('x'), null)
  const b = createSearchAttribution({ store: memStore(), sink: e => sent.push(e), now: () => 0 })
  b.remember({ queryId: 'q', contentType: 'WEIRD', contentId: 7, position: 'n/a' })
  b.report(7, 'SHARE')
  assert.deepEqual(sent.at(-1), { queryId: 'q', contentType: 'POST', contentId: '7', position: 0, event: 'SHARE' })
})
