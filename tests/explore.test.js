// Explore page — the pure logic: tile mapping, the hole-free mosaic planner, topic / URL state, preview and label rules,
// keyboard neighbours, and the strings. (The page itself is checked in a real browser by tests/visual.)
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  KIND, tileFromStory, tileFromReelCard, tileFromPostView, tilesFromItems, tileScore,
  colsForWidth, planBands, chunkCells, occupancy, BAND_MAX_TILES,
  parseTopic, withTopic, isSearchMode, compact, clock, mayPreview, tileLabel, neighbour,
} from '../src/lib/exploreTiles.js'
import { EN, DRAFTS, tx } from '../src/lib/exploreStrings.js'

const abs = (u) => `https://cdn.test${u}`
const mk = (i, video = false, portrait = false, score = i) => ({ id: String(i), key: `p:${i}`, video, portrait, score, kind: video ? KIND.REEL : KIND.PHOTO })

/* ---------------------------------------------------------- tiles from the feed */

test('a photo post becomes a PHOTO tile with its real shape, placeholders and focal point', () => {
  const t = tileFromStory({ post: {
    id: 'p1', postType: 'POST', createdAt: '2026-12-01T00:00:00Z',
    author: { id: 'u1', username: 'sara.k', displayName: 'Sara', avatarUrl: '/a.jpg' },
    media: [{ type: 'IMAGE', url: '/m.jpg', width: 3000, height: 4000, aspectRatio: 0.75, thumbhash: 'TH', dominantColor: '#3b5b7a', focal: { x: 0.2, y: 0.7 }, altText: 'A page' }],
    counts: { reactions: 12, comments: 3, views: 500 },
  } }, abs)
  assert.equal(t.kind, KIND.PHOTO)
  assert.equal(t.href, '/posts/p1')
  assert.equal(t.ratio, 0.75)
  assert.equal(t.image.url, 'https://cdn.test/m.jpg')
  assert.equal(t.image.thumbhash, 'TH')
  assert.deepEqual(t.image.focal, { x: 0.2, y: 0.7 })
  assert.equal(t.image.alt, 'A page')
  assert.equal(t.author.avatar, 'https://cdn.test/a.jpg')
  assert.equal(t.video, false)
})

test('a reel post is a REEL tile linking to the reel viewer; a video uses its poster', () => {
  const t = tileFromStory({ post: { id: 'r9', postType: 'REEL', author: {}, counts: { views: 9000 },
    media: [{ type: 'VIDEO', url: '/v.mp4', posterUrl: '/p.jpg', durationMs: 21000, width: 1080, height: 1920 }] } }, abs)
  assert.equal(t.kind, KIND.REEL)
  assert.equal(t.href, '/reels/r9')
  assert.equal(t.image.url, 'https://cdn.test/p.jpg')
  assert.equal(t.videoUrl, 'https://cdn.test/v.mp4')
  assert.equal(t.durationMs, 21000)
  assert.equal(t.portrait, true)
  assert.equal(t.video, true)
})

test('several images make an ALBUM with a count; text-only posts and cards without media are not tiles', () => {
  const album = tileFromStory({ post: { id: 'a', media: [{ type: 'IMAGE', url: '/1' }, { type: 'IMAGE', url: '/2' }, { type: 'IMAGE', url: '/3' }], author: {}, counts: {} } })
  assert.equal(album.kind, KIND.ALBUM)
  assert.equal(album.albumCount, 3)
  assert.equal(tileFromStory({ post: { id: 't', media: [], author: {}, counts: {} } }), null)
  assert.equal(tileFromStory({ post: { id: 'q', entityType: 'QUESTION', author: {}, counts: {} } }), null)
  assert.equal(tileFromStory(null), null)
})

test('a hidden like count never leaks into a tile', () => {
  const t = tileFromStory({ post: { id: 'h', likeCountHidden: true, media: [{ type: 'IMAGE', url: '/x' }], author: {}, counts: { reactions: 999, comments: 2 } } })
  assert.equal(t.counts.likes, 0)
  assert.equal(t.likesHidden, true)
})

test('a REELS_UNIT expands into reel tiles from the Reels-engine cards', () => {
  const out = tileFromStory({ kind: 'REELS_UNIT', reels: [
    { reelId: 'r1', creator: { id: 'c', displayName: 'C', handle: 'c.h' }, video: { url: '/a.mp4', posterUrl: '/a.jpg', durationMs: 9000 }, counts: { views: 10, likes: 2, comments: 1 } },
    { reelId: 'r2', creator: {}, video: {}, counts: {} },
  ] }, abs)
  assert.equal(out.length, 1)                       // the second has nothing to show
  assert.equal(out[0].href, '/reels/r1')
  assert.equal(out[0].author.username, 'c.h')
  assert.equal(tileFromReelCard({ reelId: 'x', video: { url: '/v.mp4' } }).kind, KIND.REEL)
})

test('tilesFromItems flattens, drops duplicates across pages and keeps the order', () => {
  const seen = new Set()
  const page = (ids) => ids.map(id => ({ post: { id, media: [{ type: 'IMAGE', url: `/${id}` }], author: {}, counts: {} } }))
  const a = tilesFromItems(page(['1', '2', '3']), abs, seen)
  const b = tilesFromItems(page(['3', '4']), abs, seen)
  assert.deepEqual(a.map(t => t.id), ['1', '2', '3'])
  assert.deepEqual(b.map(t => t.id), ['4'])
})

test('legacy post views (older servers) map to tiles too', () => {
  const t = tileFromPostView({ id: 'l1', postType: 'REEL', videoUrl: '/v.mp4', mediaUrl: '/p.jpg', views: 40 })
  assert.equal(t.kind, KIND.REEL)
  assert.equal(t.href, '/reels/l1')
  assert.equal(tileFromPostView({ id: 'l2' }), null)
})

test('the featured slot goes by views first, then engagement', () => {
  assert.ok(tileScore({ counts: { views: 1000, likes: 0, comments: 0 } }) > tileScore({ counts: { views: 10, likes: 50, comments: 5 } }))
})

/* ---------------------------------------------------------- the mosaic planner */

test('columns: 2 on phones, then 3 / 4 / 5 as the container grows', () => {
  assert.equal(colsForWidth(320), 2)
  assert.equal(colsForWidth(539), 2)
  assert.equal(colsForWidth(540), 3)
  assert.equal(colsForWidth(800), 4)
  assert.equal(colsForWidth(1040), 5)
  assert.equal(colsForWidth(2000), 5)
})

test('the planner never leaves a hole, never overlaps, and places every tile exactly once (2–5 columns, many mixes)', () => {
  let cases = 0
  for (const cols of [2, 3, 4, 5]) for (const n of [1, 5, 12, 20, 33, 47, 60, 95, 140, 333]) for (const mode of [0, 1, 2, 3]) {
    const tiles = Array.from({ length: n }, (_, i) => mk(i, mode === 0 ? i % 3 === 0 : mode !== 1, mode === 0 ? i % 4 === 0 : mode === 1 ? false : mode === 2 ? i % 2 === 0 : true))
    for (const final of [false, true]) {
      cases += 1
      const r = planBands(tiles, cols, { final })
      const o = occupancy(r.cells, cols)
      const last = o.rows - 1
      assert.ok(o.holes.every(([row]) => row === last), `holes only in the final partial row (cols ${cols}, n ${n}, mode ${mode}, final ${final})`)
      if (!final) assert.equal(o.holes.length, 0, 'a non-final plan is rectangular')
      assert.equal(o.overlaps, 0)
      assert.equal(new Set(r.cells.map(c => c.tile.id)).size, r.cells.length, 'no tile twice')
      assert.equal(r.cells.length, r.used)
      if (final) assert.equal(r.rest.length, 0, 'the last page places everything')
    }
  }
  assert.equal(cases, 320)
})

test('without more pages coming, tiles that cannot fill a band wait (a non-final plan keeps the lookahead)', () => {
  const tiles = Array.from({ length: BAND_MAX_TILES + 2 }, (_, i) => mk(i))
  const r = planBands(tiles, 3, { final: false })
  assert.equal(r.cells.length, 0)
  assert.equal(r.rest.length, tiles.length)
})

test('the featured cell is the most popular video; a tall cell takes a portrait video', () => {
  const tiles = Array.from({ length: 40 }, (_, i) => mk(i, i % 5 === 0, i % 5 === 0, i))
  tiles[10] = { ...mk(10, true, false, 9999) }          // landscape video with the best score
  const r = planBands(tiles, 3, { final: true })
  const feat = r.cells.find(c => c.shape === 'F')
  assert.equal(feat.tile.id, '10')
  const tall = r.cells.find(c => c.shape === 'T')
  assert.ok(tall.tile.portrait)
})

test('with no video in reach the featured and tall slots fall back to square blocks of the SAME width', () => {
  const tiles = Array.from({ length: 60 }, (_, i) => mk(i, false, false))
  const r = planBands(tiles, 3, { final: false })
  assert.equal(r.cells.filter(c => c.shape !== 'S').length, 0)
  const o = occupancy(r.cells, 3)
  assert.equal(o.holes.length, 0)
})

test('chunks split on whole rows and keep their own row numbers (windowing needs exact heights)', () => {
  const tiles = Array.from({ length: 90 }, (_, i) => mk(i, i % 4 === 0, i % 4 === 0))
  const plan = planBands(tiles, 4, { final: true })
  const chunks = chunkCells(plan, 6)
  assert.ok(chunks.length > 1)
  for (const ch of chunks.slice(0, -1)) assert.equal(ch.rows, 6)
  for (const ch of chunks) for (const c of ch.cells) assert.ok(c.row >= 0 && c.row + c.rows <= ch.rows)
  assert.equal(chunks.reduce((n, c) => n + c.cells.length, 0), plan.cells.length)
})

/* ---------------------------------------------------------- URL + topic state */

test('?topic= keeps only a numeric id; "All" clears it; other params survive', () => {
  assert.equal(parseTopic(new URLSearchParams('topic=12')), '12')
  assert.equal(parseTopic(new URLSearchParams('topic=abc')), null)
  assert.equal(parseTopic(new URLSearchParams('topic=12;drop')), null)
  assert.equal(parseTopic(new URLSearchParams('')), null)
  assert.deepEqual(withTopic(new URLSearchParams('topic=3'), null), {})
  assert.deepEqual(withTopic(new URLSearchParams('type=POST&topic=3'), '7'), { type: 'POST', topic: '7' })
})

test('the discovery grid shows unless the URL asks for a search', () => {
  assert.equal(isSearchMode(new URLSearchParams('')), false)
  assert.equal(isSearchMode(new URLSearchParams('topic=4')), false)
  assert.equal(isSearchMode(new URLSearchParams('q=fiqh')), true)
  assert.equal(isSearchMode(new URLSearchParams('q=%20%20')), false)
  assert.equal(isSearchMode(new URLSearchParams('type=REEL')), true)
  assert.equal(isSearchMode(new URLSearchParams('sound=9')), true)
})

/* ---------------------------------------------------------- numbers, previews, labels, keys */

test('counts truncate, never round up; durations are m:ss', () => {
  assert.equal(compact(999), '999')
  assert.equal(compact(1999), '1.9K')
  assert.equal(compact(12999), '12K')
  assert.equal(compact(1_999_999), '1.9M')
  assert.equal(compact(-5), '0')
  assert.equal(clock(65000), '1:05')
  assert.equal(clock(9000), '0:09')
})

test('a muted preview needs a video file, and never plays under reduced motion or Data Saver', () => {
  const t = { video: true, videoUrl: 'https://cdn/x.mp4' }
  assert.equal(mayPreview(t), true)
  assert.equal(mayPreview(t, { reducedMotion: true }), false)
  assert.equal(mayPreview(t, { saveData: true }), false)
  assert.equal(mayPreview({ video: true, videoUrl: 'https://cdn/x.m3u8' }), false)   // HLS: the poster stays
  assert.equal(mayPreview({ video: false, videoUrl: 'https://cdn/x.mp4' }), false)
  assert.equal(mayPreview(null), false)
})

test('the screen-reader label names the kind, the creator, the views and the length', () => {
  const t = (key, p = {}) => tx(key, p, 'en').replace(/[⁨⁩]/g, '')
  const reel = { kind: KIND.REEL, author: { username: 'sara.k', name: 'Sara' }, counts: { views: 12400, likes: 0 }, durationMs: 205000, albumCount: 0 }
  assert.equal(tileLabel(reel, t), 'Reel by @sara.k, 12K views, 3:25')
  const album = { kind: KIND.ALBUM, author: { username: '', name: 'Omar' }, counts: { views: 0, likes: 1500 }, durationMs: null, albumCount: 4 }
  assert.equal(tileLabel(album, t), 'Photos by Omar, 1.5K likes, 4 photos')
})

test('arrow keys move to the nearest tile in that direction, mirrored in right-to-left', () => {
  const cells = [
    { col: 0, row: 0, cols: 1, rows: 2 }, { col: 1, row: 0, cols: 1, rows: 1 }, { col: 2, row: 0, cols: 1, rows: 1 },
    { col: 1, row: 1, cols: 1, rows: 1 }, { col: 2, row: 1, cols: 1, rows: 1 },
  ]
  assert.equal(neighbour(cells, 0, 'right'), 1)
  assert.equal(neighbour(cells, 1, 'right'), 2)
  assert.equal(neighbour(cells, 1, 'down'), 3)
  assert.equal(neighbour(cells, 3, 'up'), 1)
  assert.equal(neighbour(cells, 0, 'left'), 0)               // nothing to the left: stay
  assert.equal(neighbour(cells, 1, 'right', true), 0)        // RTL: "right" moves toward the start
  assert.equal(neighbour(cells, 3, 'left', true), 4)
})

/* ---------------------------------------------------------- strings */

test('every draft key exists in English, and no draft is empty', () => {
  for (const [lang, table] of Object.entries(DRAFTS)) {
    for (const [k, v] of Object.entries(table)) {
      assert.ok(k in EN, `${lang}: ${k} has no English source`)
      assert.ok(typeof v === 'object' ? Object.keys(v).length > 0 : String(v).trim().length > 0, `${lang}: ${k} is empty`)
    }
  }
})

test('a key with no draft falls back to English, an unknown key returns itself, names are isolated, counts are not', () => {
  assert.equal(tx('explore.cards.title', {}, 'ckb'), DRAFTS.ckb['explore.cards.title'])
  assert.equal(tx('explore.cards.title', {}, 'en'), EN['explore.cards.title'])
  const saved = DRAFTS.kmr['explore.stat.comments']
  delete DRAFTS.kmr['explore.stat.comments']                                   // a key without a draft → English, never a guess
  try { assert.equal(tx('explore.stat.comments', { n: '4' }, 'kmr'), '4 comments') } finally { DRAFTS.kmr['explore.stat.comments'] = saved }
  assert.equal(tx('explore.nope', {}, 'en'), 'explore.nope')
  assert.ok(tx('explore.label.reel', { who: '@sara.k' }, 'ar').includes('⁨@sara.k⁩'))
  assert.equal(tx('explore.label.views', { n: '12K' }, 'en'), '12K views')
})

test('plural answers: English one / other, Arabic uses the six forms', () => {
  assert.equal(tx('explore.cards.answers', { count: 1 }, 'en'), '1 answer')
  assert.equal(tx('explore.cards.answers', { count: 5 }, 'en'), '5 answers')
  assert.equal(tx('explore.cards.answers', { count: 2 }, 'ar'), 'إجابتان')
  assert.equal(tx('explore.cards.answers', { count: 3 }, 'ar'), '3 إجابات')
  assert.equal(tx('explore.cards.answers', { count: 11 }, 'ar'), '11 إجابة')
})

test('no Explore string says "scholar" or "researcher" as an account type', () => {
  const all = [...Object.values(EN), ...Object.values(DRAFTS).flatMap(t => Object.values(t))].map(v => (typeof v === 'object' ? Object.values(v).join(' ') : v)).join(' ').toLowerCase()
  assert.ok(!/scholar|عالم|باحث/.test(all.replace('explore.cards.research', '')), 'no account-type words')
})
