// Adapters against REAL response shapes captured from the live backend on 2026-12-22 (contract v1.1), ids / tokens / media keys
// scrubbed (tests/fixtures/nsc-live/*.json). If the server changes a shape, these fail before a screen does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { itemFrom } from '../src/api/notificationsV2.js'
import { notifFrom } from '../src/api/notifications.js'
import { optionsFrom, shareCardFrom, linkFrom } from '../src/api/share.js'
import { msgFrom } from '../src/api/chat.js'
import { sentSummary } from '../src/lib/notify/sharePerms.js'
import { destinationOf } from '../src/lib/notify/links.js'

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/nsc-live/${n}.json`, import.meta.url), 'utf8'))
const byType = (t) => fx('inbox_items').items.find(i => i.type === t)

test('live inbox: an aggregated row keeps the server sentence, its actors and its count', () => {
  const n = itemFrom(byType('POST_REACTED'))
  assert.match(n.text, /liked your post/)
  assert.ok(n.actorCount > 1 && n.aggregateCount === n.actorCount)
  assert.ok(n.actors.length >= 1 && n.actors.length <= 3 && n.actors[0].full)
  assert.equal(n.unread, true)
  assert.equal(n.typeKey, 'social.like')
  assert.equal(n.priority, 'P2')
  assert.equal(n.seen, false)
  assert.equal(n.thumbnailUrl, null)
  assert.equal(n.actionable, null)
})
test('live inbox: routes are mapped onto the web router, an unmapped one falls back to null (never Home)', () => {
  assert.match(itemFrom(byType('QUESTION_NEW')).deepLink, /^\/qna\//)
  assert.match(itemFrom(byType('POST_COMMENTED')).deepLink, /^\/posts\//)
  assert.equal(itemFrom(byType('POST_COMMENT_REPLIED')).deepLink, null)
  assert.equal(itemFrom(byType('TRENDING_DIGEST')).route, null)
})
test('live inbox: a follower row carries a FOLLOW_BACK action for the actor', () => {
  const n = itemFrom(fx('inbox_items').items.find(i => i.type === 'NEW_FOLLOWER'))
  assert.equal(n.actionable.kind, 'FOLLOW_BACK')
  assert.match(n.actionable.targetUserId, /^0{8}-/)
  assert.match(n.text, /started following you/)
})
test('live inbox: unseen / unread counts are numbers', () => {
  const c = fx('counts')
  assert.equal(typeof c.unseen, 'number'); assert.equal(typeof c.unread, 'number')
  assert.ok(c.unread >= c.unseen)
})
test('SSE notification: the legacy flat map has `notificationId` and no isRead — a live, unread row with an id', () => {
  const live = { notificationId: '00000000-0000-4000-8000-0000000000aa', type: 'SHARE_RECEIVED', title: 'Shared', body: 'x', aggregateCount: 1, createdAt: '2026-12-22T10:00:00Z', typeKey: 'share.received', coalesced: true }
  const n = notifFrom(live)
  assert.equal(n.id, live.notificationId)
  assert.equal(n.unread, true)
  assert.equal(notifFrom({ ...live, isRead: true }).unread, false)
})
test('live settings: ten categories, Security locked, prefs without pausedUntil when not paused', () => {
  const s = fx('settings')
  assert.equal(s.categories.length, 10)
  const sec = s.categories.find(c => c.category === 'SECURITY')
  assert.deepEqual([sec.locked, sec.push, sec.inbox], [true, true, true])
  assert.ok(['ALWAYS', 'WHEN_UNLOCKED', 'NEVER'].includes(s.prefs.previewMode))
  assert.equal(s.prefs.pausedUntil, undefined)
  assert.equal(s.categories.find(c => c.category === 'LIKES').push, false)
  assert.match(fx('pause').pausedUntil, /^\d{4}-\d{2}-\d{2}T/)          // pause 1H answers the instant
  assert.deepEqual(fx('pause_off'), {})                                   // pause OFF answers an empty object (nulls are omitted)
  assert.equal(fx('locked_error').code, 'NOTIFICATION_CATEGORY_LOCKED')
})
test('live share options: sendInApp / copyLink map to the view names; a missing item is shareable:false with a reason', () => {
  const o = optionsFrom(fx('share_options_post'))
  assert.deepEqual([o.shareable, o.send, o.copy, o.system, o.story, o.qr, o.save, o.max], [true, true, true, true, true, false, false, 10])
  const m = optionsFrom(fx('share_options_missing'))
  assert.deepEqual([m.shareable, m.send, m.copy, m.reason], [false, false, false, 'NOT_FOUND'])
})
test('live suggestions: people carry a rank and canReceive; media paths are relative to the API', () => {
  const s = fx('share_suggestions')
  assert.equal(s.people.length, 2)
  assert.equal(s.people[0].kind, 'SEARCH'); assert.equal(s.people[0].canReceive, true)
  assert.match(s.people[0].profileImage, /^\/api\/v1\/media\//)
})
test('live send: REQUEST counts as delivered ("Sent to 2 of 2"); a replayed key returns the same results', () => {
  const a = fx('share_send'), b = fx('share_send_replayed')
  assert.equal(a.replayed, false); assert.equal(b.replayed, true)
  assert.equal(b.shareId, a.shareId)
  assert.deepEqual(b.results, a.results)
  assert.ok(a.results.every(r => r.status === 'REQUEST' && r.conversationId))
  const s = sentSummary(a.results)
  assert.deepEqual([s.sent, s.total, s.failed.length], [2, 2, 0])
  assert.equal(fx('share_send_nokey_error').code, 'SHARE_IDEMPOTENCY_KEY_REQUIRED')
})
test('live link: a token and a url ending in it; resolve gives the app route and a public summary without an aspect ratio', () => {
  const l = fx('share_link')
  assert.match(l.token, /^[A-Za-z0-9]{10}$/); assert.ok(l.url.endsWith(`/p/${l.token}`))
  const r = linkFrom(fx('link_resolve'))
  assert.equal(r.available, true)
  assert.match(destinationOf(r), /^\/posts\//)
  assert.ok(r.summary.authorFullName && r.summary.caption)
  assert.equal(r.summary.aspectRatio, null)
  assert.ok(r.summary.thumbnailUrl.includes('/media/'))
  assert.equal(fx('link_unknown_error').code, 'LINK_NOT_FOUND')
})
test('live chat SHARE message: type SHARE, body = the optional note, the card is built from the reference', () => {
  const m = msgFrom(fx('chat_share_message'))
  assert.equal(m.type, 'SHARE')
  assert.equal(m.body, 'Web adapter check')
  assert.equal(m.share.contentType, 'POST'); assert.equal(m.share.available, true)
  assert.ok(m.share.author.full); assert.match(m.share.route, /^\/posts\//)
  assert.ok(m.share.thumbnailUrl)
  assert.equal(m.share.aspectRatio, null)
})
test('shareCardFrom: an unavailable card carries nothing but the reason', () => {
  assert.deepEqual(shareCardFrom({ contentType: 'REEL', contentId: 'x', available: false, unavailableReason: 'NOT_VISIBLE' }),
    { contentType: 'REEL', contentId: 'x', available: false, reason: 'NOT_VISIBLE' })
})
