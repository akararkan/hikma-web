// Notification text/filters/sections, route table, share permission matrix, link helpers. Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import { aggregateText, aggKindOf, filterOf, typesForFilter, sectionOf, groupSections, relTime, rowLabel, FILTER_KEYS } from '../src/lib/notify/text.js'
import { webRoute, highlightOf } from '../src/lib/notify/routes.js'
import { shareOptions, sentSummary, MAX_RECIPIENTS } from '../src/lib/notify/sharePerms.js'
import { parseLinkPath, isLinkToken, linkUrl, openInAppUrl, destinationOf } from '../src/lib/notify/links.js'

const strip = (s) => s.replace(/[⁦-⁩]/g, '')

test('aggregateText (en): 1 · 2 · 3+ actors, "others" is plural-aware', () => {
  assert.equal(strip(aggregateText('like', ['Aryan'], 1)), 'Aryan liked your post')
  assert.equal(strip(aggregateText('like', ['Aryan', 'Dilan'], 2)), 'Aryan and Dilan liked your post')
  assert.equal(strip(aggregateText('like', ['Aryan', 'Dilan', 'X'], 3)), 'Aryan, Dilan and 1 other liked your post')
  assert.equal(strip(aggregateText('like', ['Aryan', 'Dilan', 'X'], 7)), 'Aryan, Dilan and 5 others liked your post')
  assert.equal(strip(aggregateText('follow', ['Aryan', 'Dilan', 'X'], 9)), 'Aryan and 8 others started following you')
  assert.equal(strip(aggregateText('comment', ['Aryan'], 1)), 'Aryan commented on your post')
  assert.equal(strip(aggregateText('react', ['Aryan', 'Dilan'], 2)), 'Aryan and Dilan reacted to your story')
})
test('aggregateText: Arabic plural forms follow the count of OTHERS', () => {
  assert.match(strip(aggregateText('like', ['A', 'B', 'C'], 3, 'ar')), /وشخص آخر/)
  assert.match(strip(aggregateText('like', ['A', 'B', 'C'], 4, 'ar')), /وشخصان آخران/)
  assert.match(strip(aggregateText('like', ['A', 'B', 'C'], 8, 'ar')), /6 آخرين/)
  assert.match(strip(aggregateText('like', ['A', 'B', 'C'], 52, 'ar')), /50 آخر/)
})
test('aggregateText: a count with one known name still reads sensibly, zero names does not throw', () => {
  assert.ok(aggregateText('like', ['Aryan'], 5).includes('Aryan'))
  assert.equal(typeof aggregateText('like', [], 0), 'string')
})
test('aggKindOf maps the API types, unknown → null', () => {
  assert.equal(aggKindOf('POST_REACTED'), 'like')
  assert.equal(aggKindOf('NEW_FOLLOWER'), 'follow')
  assert.equal(aggKindOf('SYSTEM_MESSAGE'), null)
})
test('filters: every chip has types, unknown types are only under All', () => {
  assert.equal(filterOf('NEW_FOLLOWER'), 'followers')
  assert.equal(filterOf('POST_SHARED'), 'shares')
  assert.equal(filterOf('POST_COMMENTED'), 'interactions')
  assert.equal(filterOf('SYSTEM_MESSAGE'), 'uploads')
  assert.equal(filterOf('TRENDING_DIGEST'), null)
  for (const k of FILTER_KEYS.filter(k => k !== 'all')) assert.ok(typesForFilter(k).length > 0)
  assert.equal(typesForFilter('all'), undefined)
})
test('sections: unread first, then Today / This week / Earlier', () => {
  const NOW = new Date(2026, 11, 22, 15).getTime()
  const iso = (d, h = 9) => new Date(2026, 11, d, h).toISOString()
  assert.equal(sectionOf({ unread: true, createdAt: iso(1) }, NOW), 'new')
  assert.equal(sectionOf({ unread: false, createdAt: iso(22) }, NOW), 'today')
  assert.equal(sectionOf({ unread: false, createdAt: iso(20) }, NOW), 'week')
  assert.equal(sectionOf({ unread: false, createdAt: iso(10) }, NOW), 'earlier')
  assert.equal(sectionOf({ unread: false, createdAt: 'nope' }, NOW), 'earlier')
  const rows = [{ id: 1, unread: true, createdAt: iso(22) }, { id: 2, unread: false, createdAt: iso(22) }, { id: 3, unread: false, createdAt: iso(2) }]
  assert.deepEqual(groupSections(rows, NOW).map(([k, r]) => [k, r.length]), [['new', 1], ['today', 1], ['earlier', 1]])
})
test('relTime: now · 5m · 3h · 2d · a date', () => {
  const NOW = Date.UTC(2026, 11, 22, 12)
  assert.equal(relTime(NOW - 20e3, { now: NOW }), 'now')
  assert.equal(relTime(NOW - 5 * 60e3, { now: NOW }), '5m')
  assert.equal(relTime(NOW - 3 * 3600e3, { now: NOW }), '3h')
  assert.equal(relTime(NOW - 2 * 86400e3, { now: NOW }), '2d')
  assert.match(relTime(NOW - 20 * 86400e3, { now: NOW }), /Dec|Nov/)
  assert.equal(relTime('garbage', { now: NOW }), '')
  assert.match(relTime(NOW - 3 * 3600e3, { now: NOW, lang: 'ar', digits: 'arab' }), /٣/)
})
test('rowLabel composes one screen-reader label', () => {
  assert.equal(rowLabel('Aryan liked your post', '5m', true), 'Aryan liked your post, 5m, unread')
  assert.equal(rowLabel('Aryan liked your post', '5m', false), 'Aryan liked your post, 5m, read')
})

/* ---------- routes ---------- */
test('webRoute: the spec route table (§9.1) lands on this router', () => {
  assert.equal(webRoute('/chat/conv_8841?m=m_99211'), '/chat/conv_8841?m=m_99211')
  assert.equal(webRoute('/chat/requests'), '/chat/requests')
  assert.equal(webRoute('/post/918?comment=5'), '/posts/918?comment=5')
  assert.equal(webRoute('/reel/5521'), '/reels/5521')
  assert.equal(webRoute('/profile/77'), '/u/77')
  assert.equal(webRoute('/followers'), '/follow-requests')
  assert.equal(webRoute('/follow-requests'), '/follow-requests')
  assert.equal(webRoute('/story/9'), '/stories/9')
  assert.equal(webRoute('/create/uploads/job-1'), '/create/uploads')
  assert.equal(webRoute('/settings/security'), '/settings/security')
  assert.equal(webRoute('/users/me/followers'), '/profile')
  assert.equal(webRoute('/users/abc'), '/u/abc')
  assert.equal(webRoute('/researches/4'), '/research/4')
  assert.equal(webRoute('/questions/9'), '/qna/9')
  assert.equal(webRoute('/answers/9'), null)
})
test('webRoute: unknown, hostile and absolute inputs', () => {
  assert.equal(webRoute('/nope/1'), null)
  assert.equal(webRoute(''), null)
  assert.equal(webRoute(null), null)
  assert.equal(webRoute('//evil.example/x'), null)
  assert.equal(webRoute('javascript:alert(1)'), null)
  assert.equal(webRoute('https://nibras.example/post/5'), '/posts/5')
  assert.equal(webRoute('https://nibras.example/evil'), null)
})
test('highlightOf reads ?m= and ?comment=', () => {
  assert.equal(highlightOf('?m=99'), '99')
  assert.equal(highlightOf('?comment=5'), '5')
  assert.equal(highlightOf(''), null)
})

/* ---------- share matrix (§10.1) ---------- */
const ON = { send: true, copy: true, system: true, qr: true }
test('share matrix: public post and reel', () => {
  for (const type of ['POST', 'REEL']) {
    const o = shareOptions({ type, visibility: 'PUBLIC' })
    assert.ok(o.send && o.copy && o.system && o.qr && o.story)
    assert.equal(o.save, false)                                              // save follows the owner setting
    assert.equal(shareOptions({ type, allowSave: true }).save, true)
    assert.equal(shareOptions({ type, allowReshare: false }).story, false)
  }
})
test('share matrix: friends-only = in-app only, no link, no system, no QR, no story', () => {
  const o = shareOptions({ type: 'POST', visibility: 'FRIENDS' })
  assert.deepEqual([o.send, o.copy, o.system, o.qr, o.story, o.save], [true, false, false, false, false, false])
  assert.equal(o.reason, 'friends_only')
})
test('share matrix: pending or rejected content offers nothing', () => {
  for (const type of ['POST', 'REEL', 'STORY', 'PROFILE']) {
    const o = shareOptions({ type, approved: false, mine: true })
    assert.deepEqual([o.send, o.copy, o.system, o.qr, o.story, o.save], [false, false, false, false, false, false])
    assert.equal(o.reason, 'pending')
  }
})
test('share matrix: the owner can switch sharing off; private items are never offered', () => {
  assert.equal(shareOptions({ type: 'POST', allowShare: false }).send, false)
  assert.equal(shareOptions({ type: 'POST', allowShare: false }).reason, 'not_allowed')
  assert.equal(shareOptions({ type: 'REEL', visibility: 'PRIVATE' }).send, false)
})
test('share matrix: stories go to chats only, and only when mine or allowed', () => {
  const mine = shareOptions({ type: 'STORY', mine: true })
  assert.deepEqual([mine.send, mine.copy, mine.system, mine.qr, mine.story], [true, false, false, false, false])
  assert.equal(shareOptions({ type: 'STORY' }).send, false)
  assert.equal(shareOptions({ type: 'STORY', storyAllowsShare: true }).send, true)
})
test('share matrix: profile and tag pages share by link, QR for profiles only; messages are forwarded, not shared', () => {
  const p = shareOptions({ type: 'PROFILE' })
  assert.ok(p.send && p.copy && p.system && p.qr && !p.story)
  const t = shareOptions({ type: 'TAG' })
  assert.ok(t.send && t.copy && t.system && !t.qr)
  const m = shareOptions({ type: 'MESSAGE' })
  assert.deepEqual([m.send, m.copy, m.system, m.qr, m.story, m.save], [false, false, false, false, false, false])
  assert.equal(m.reason, 'forward')
})
test('sentSummary: "Sent to 2 of 3"; limit is 10', () => {
  const s = sentSummary([{ status: 'SENT' }, { status: 'REQUESTED' }, { status: 'BLOCKED' }])
  assert.deepEqual([s.sent, s.total, s.failed.length], [2, 3, 1])
  assert.equal(MAX_RECIPIENTS, 10)
  assert.deepEqual(ON.send, true)
})

/* ---------- links ---------- */
test('links: tokens are 8–10 base62; paths parse; ids and junk do not', () => {
  assert.equal(isLinkToken('Ab3dEf9Z'), true)
  assert.equal(isLinkToken('Ab3dEf9Zxy'), true)
  assert.equal(isLinkToken('short'), false)
  assert.equal(isLinkToken('has-dash12'), false)
  assert.equal(isLinkToken('12345678901'), false)
  assert.deepEqual(parseLinkPath('/p/Ab3dEf9Z'), { kind: 'POST', token: 'Ab3dEf9Z' })
  assert.deepEqual(parseLinkPath('/r/Ab3dEf9Z/'), { kind: 'REEL', token: 'Ab3dEf9Z' })
  assert.equal(parseLinkPath('/p/918'), null)                                // a database id is never a link
  assert.equal(parseLinkPath('/posts/Ab3dEf9Z'), null)
  assert.equal(linkUrl('POST', 'Ab3dEf9Z', 'https://nibras.example'), 'https://nibras.example/p/Ab3dEf9Z')
  assert.equal(openInAppUrl('REEL', 'Ab3dEf9Z'), 'ikamobileapp://r/Ab3dEf9Z')
})
test('links: a resolved link lands on the normal route, an unavailable one nowhere', () => {
  assert.equal(destinationOf({ contentType: 'POST', contentId: 5 }), '/posts/5')
  assert.equal(destinationOf({ contentType: 'reel', contentId: 7 }), '/reels/7')
  assert.equal(destinationOf({ contentType: 'PROFILE', contentId: 'u1' }), '/u/u1')
  assert.equal(destinationOf({ contentType: 'POST', contentId: 5, available: false }), null)
  assert.equal(destinationOf(null), null)
  assert.equal(destinationOf({ contentType: 'ODD', contentId: 1 }), null)
})

/* ---------- permission ask (§4) ---------- */
import { shouldAsk, MAX_ASKS, ASK_GAP_DAYS } from '../src/lib/notify/permission.js'
test('permission ask: only at a meaningful moment, only while the browser has not decided', () => {
  const D = 864e5, NOW = Date.UTC(2026, 11, 22)
  assert.equal(shouldAsk('message', { browser: 'default' }, NOW), true)
  assert.equal(shouldAsk('follow', { browser: 'default' }, NOW), true)
  assert.equal(shouldAsk('launch', { browser: 'default' }, NOW), false)           // never at first launch
  assert.equal(shouldAsk('message', { browser: 'granted' }, NOW), false)
  assert.equal(shouldAsk('message', { browser: 'denied' }, NOW), false)
  assert.equal(shouldAsk('message', { browser: 'unsupported' }, NOW), false)
  assert.equal(shouldAsk('message', { browser: 'default', optedOut: true }, NOW), false)
  assert.equal(ASK_GAP_DAYS, 14)
  assert.equal(shouldAsk('message', { browser: 'default', asks: 1, lastAskAt: NOW - 13 * D }, NOW), false)   // "Not now": wait 14 days
  assert.equal(shouldAsk('message', { browser: 'default', asks: 1, lastAskAt: NOW - 14 * D }, NOW), true)
  assert.equal(MAX_ASKS, 3)
  assert.equal(shouldAsk('post', { browser: 'default', asks: 3, lastAskAt: NOW - 90 * D }, NOW), false)      // three times, then stop
})
