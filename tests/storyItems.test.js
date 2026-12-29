// Story wire shapes → player items: contract + legacy, ordering, first-unseen, tray rows, ring rule, reactions.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  REACTIONS, reactionEmoji, reactionName, gradientFor, normalizeType, mapContractItem, mapLegacyRow, normalizePlayback,
  authorView, normalizeTray, ringUnseen, warmTargets, seenIds, frameBackground,
} from '../src/lib/storyItems.js'

const h = {
  assetUrl: (u) => (u.startsWith('http') ? u : `https://cdn.test${u}`),
  pickImage: (variants, fallback) => variants.feed || fallback,
  thumbHashToDataURL: (t) => (t ? `data:ph/${t}` : null),
  timeAgo: () => '2h',
  isSeen: (id) => id === 'seen1',
}

test('six reactions map name ⇄ emoji', () => {
  assert.equal(REACTIONS.length, 6)
  assert.equal(reactionEmoji('FIRE'), '🔥')
  assert.equal(reactionEmoji('heart'), '❤️')
  assert.equal(reactionName('👏'), 'CLAP')
  assert.equal(reactionName('🙂'), null)
  assert.equal(reactionEmoji('NOPE'), null)
})

test('type normalisation: media decides IMAGE/VIDEO, text cards stay TEXT, LINKED_* fall back sensibly', () => {
  assert.equal(normalizeType('VIDEO', true), 'VIDEO')
  assert.equal(normalizeType('VIDEO', false), 'TEXT')
  assert.equal(normalizeType('IMAGE', true), 'IMAGE')
  assert.equal(normalizeType('TEXT', true), 'TEXT')
  assert.equal(normalizeType('LINKED_REEL', true), 'IMAGE')
  assert.equal(normalizeType('LINKED_POST', false), 'TEXT')
  assert.equal(normalizeType(undefined, false), 'TEXT')
})

test('gradients are deterministic and brand blue only (no yellow hues)', () => {
  assert.equal(gradientFor('abc'), gradientFor('abc'))
  for (const g of ['a', 'bb', 'ccc', 'dddd', 'eeeee', 'ffffff']) assert.doesNotMatch(gradientFor(g), /#(?:f|e)[0-9a-f]{1}[0-9a-f]{1}[0-4]/i)
})

test('contract item: media, duration, flags, moderation mapping', () => {
  const it = mapContractItem({
    id: 's1', authorId: 'u1', type: 'VIDEO', media: { url: '/m/1.mp4', hlsUrl: '/m/1.m3u8', posterUrl: '/m/1.jpg', width: 1080, height: 1920 },
    durationMs: 14200, createdAt: '2026-12-20T10:00:00Z', seen: false, canReply: false, replyPolicy: 'FRIENDS',
    visibility: 'CLOSE_FRIENDS', moderation: 'UNDER_REVIEW', counts: { views: 3, reactions: 1, replies: 0 }, viewerReaction: 'HEART',
  }, h)
  assert.equal(it.type, 'VIDEO')
  assert.equal(it.mediaUrl, 'https://cdn.test/m/1.mp4')
  assert.equal(it.hlsUrl, 'https://cdn.test/m/1.m3u8')
  assert.equal(it.posterUrl, 'https://cdn.test/m/1.jpg')
  assert.equal(it.durationMs, 14200)
  assert.equal(it.canReply, false)
  assert.equal(it.closeFriendsOnly, true)
  assert.equal(it.moderationStatus, 'IN_REVIEW')
  assert.equal(it.viewerReaction, 'HEART')
  assert.equal(it.time, '2h')
})

test('contract image: prefers the optimized variant, paints the ThumbHash + colour under it', () => {
  const it = mapContractItem({ id: 's2', authorId: 'u1', type: 'IMAGE', media: { url: '/m/2.jpg', variants: { feed: '/m/2-feed.webp' }, thumbhash: 'TH', dominantColor: '#3b5b7a' }, createdAt: '2026-12-20T10:00:00Z' }, h)
  assert.equal(it.mediaUrl, 'https://cdn.test/m/2-feed.webp')
  assert.match(it.bg, /data:ph\/TH/)
  assert.match(it.bg, /#3b5b7a/)
})

test('a text card has no media, uses a brand plate and the text', () => {
  const it = mapContractItem({ id: 't1', authorId: 'u1', type: 'TEXT', text: 'مرحبا', createdAt: '2026-12-20T10:00:00Z' }, h)
  assert.equal(it.type, 'TEXT')
  assert.equal(it.hasMedia, false)
  assert.equal(it.text, 'مرحبا')
  assert.match(it.bg, /linear-gradient/)
})

test('legacy row: maps the old entity, seen comes from the local record', () => {
  const a = mapLegacyRow({ storyId: 'seen1', authorId: 'u1', storyType: 'IMAGE', mediaUrl: '/m/a.jpg', createdAt: '2026-12-20T09:00:00Z' }, h)
  const b = mapLegacyRow({ storyId: 'new1', authorId: 'u1', storyType: 'VIDEO', mediaUrl: '/m/b.mp4', thumbnailUrl: '/m/b.jpg', createdAt: '2026-12-20T10:00:00Z', moderationStatus: 'PENDING' }, h)
  assert.equal(a.seen, true)
  assert.equal(b.seen, false)
  assert.equal(b.type, 'VIDEO')
  assert.equal(b.moderationStatus, 'PENDING')
  assert.equal(b.canReply, true)
})

test('normalizePlayback (contract): time order, server first-unseen index, next/prev author, preload', () => {
  const r = normalizePlayback({
    items: [
      { id: 'b', authorId: 'u1', type: 'IMAGE', media: { url: '/b.jpg' }, createdAt: '2026-12-20T11:00:00Z', seen: false },
      { id: 'a', authorId: 'u1', type: 'IMAGE', media: { url: '/a.jpg' }, createdAt: '2026-12-20T10:00:00Z', seen: true },
    ],
    firstUnseenIndex: 1, nextAuthorId: 'u2', prevAuthorId: null, preload: { nextAuthor: [] }, self: false,
  }, h)
  assert.deepEqual(r.items.map(i => i.id), ['a', 'b'])
  assert.equal(r.firstUnseenIndex, 1)
  assert.equal(r.nextAuthorId, 'u2')
  assert.equal(r.contract, true)
})

test('normalizePlayback (legacy array): sorted oldest first; starts at the first locally-unseen frame', () => {
  const r = normalizePlayback([
    { storyId: 'new1', storyType: 'IMAGE', mediaUrl: '/n.jpg', createdAt: '2026-12-20T11:00:00Z' },
    { storyId: 'seen1', storyType: 'IMAGE', mediaUrl: '/s.jpg', createdAt: '2026-12-20T10:00:00Z' },
  ], h)
  assert.deepEqual(r.items.map(i => i.id), ['seen1', 'new1'])
  assert.equal(r.firstUnseenIndex, 1)
  assert.equal(r.contract, false)
  assert.equal(r.nextAuthorId, null)
})

test('normalizePlayback: an out-of-range server hint falls back to 0; an empty author is an empty list', () => {
  assert.equal(normalizePlayback({ items: [{ id: 'a', type: 'TEXT', text: 'x', createdAt: '2026-12-20T10:00:00Z' }], firstUnseenIndex: 9 }, h).firstUnseenIndex, 0)
  assert.deepEqual(normalizePlayback({ items: [] }, h).items, [])
  assert.deepEqual(normalizePlayback(null, h).items, [])
})

test('author view: initials from the display name, bidi-safe, gradient avatar fallback', () => {
  const a = authorView({ authorId: 'u1', handle: 'sara.k', displayName: 'Sara Khan', avatarUrl: '/a.png', verified: true }, h)
  assert.equal(a.initials, 'SK')
  assert.equal(a.profileImage, 'https://cdn.test/a.png')
  assert.equal(a.verified, true)
  assert.match(a.avc, /gradient/)
  assert.equal(authorView(null), null)
})

test('tray: own entry split out, empty authors dropped, order kept, server unseen flag kept', () => {
  const t = normalizeTray({ items: [
    { self: true, authorId: 'me', handle: 'me', total: 0, hasStories: false },
    { authorId: 'u1', handle: 'a', displayName: 'A', total: 3, unseenCount: 2, hasUnseen: true, latestAt: '2026-12-20T10:00:00Z', closeFriends: true, firstUnseenStoryId: 's9' },
    { authorId: 'u2', handle: 'b', displayName: 'B', total: 1, unseenCount: 0, hasUnseen: false, latestAt: '2026-12-20T09:00:00Z' },
    { authorId: 'u3', handle: 'c', displayName: 'C', total: 0, hasStories: false },
  ] }, h)
  assert.equal(t.mine.authorId, 'me')
  assert.deepEqual(t.rows.map(r => r.authorId), ['u1', 'u2'])
  assert.equal(t.rows[0].serverUnseen, true)
  assert.equal(t.rows[0].closeFriends, true)
  assert.equal(t.rows[1].serverUnseen, false)
  assert.equal(normalizeTray({}, h), null)                // not the contract shape → the caller falls back
})

test('ring rule: unseen needs BOTH the server (when it answered) and this device to say so', () => {
  assert.equal(ringUnseen({ serverUnseen: true }, true), true)
  assert.equal(ringUnseen({ serverUnseen: true }, false), false)   // watched here, the seen POST is still in flight → dark
  assert.equal(ringUnseen({ serverUnseen: false }, true), false)   // watched on another device → dark
  assert.equal(ringUnseen({}, true), true)                          // legacy row: the local record alone decides
  assert.equal(ringUnseen({}, false), false)
})

test('warm targets: images by url, videos by clip + poster, capped', () => {
  const items = [{ type: 'IMAGE', mediaUrl: 'a' }, { type: 'TEXT' }, { type: 'VIDEO', mediaUrl: 'v', hlsUrl: 'm', posterUrl: 'p' }, { type: 'IMAGE', mediaUrl: 'b' }, { type: 'IMAGE', mediaUrl: 'c' }]
  assert.deepEqual(warmTargets(items, 3), [{ kind: 'image', url: 'a' }, { kind: 'video', url: 'm', poster: 'p' }, { kind: 'image', url: 'b' }])
})

test('seen ids: de-duplicated strings, nothing for my own story', () => {
  assert.deepEqual(seenIds([{ id: 1 }, { id: '1' }, { id: 2 }, null], false), ['1', '2'])
  assert.deepEqual(seenIds([{ id: 1 }], true), [])
})

test('frame background without a picture is the brand plate', () => {
  assert.match(frameBackground({ id: 'x', url: null }, h), /linear-gradient/)
})
