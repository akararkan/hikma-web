// layoutMessages (spec §16.1), day pills (§16.2), status (§16.3) and emoji-only (§15.2). Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import { layoutMessages, localDayKey, GROUP_GAP_MS } from '../src/lib/chat/layoutMessages.js'
import { dayPillLabel, exactTime } from '../src/lib/chat/dates.js'
import { messageStatus, emojiOnlyCount } from '../src/lib/chat/status.js'

const MIN = 60 * 1000
const T0 = Date.UTC(2026, 11, 22, 10, 0, 0)
const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10)     // UTC day key: deterministic in tests
const u = (id, senderId, at, kind = 'user') => ({ id, senderId, createdAt: at, kind })
const O = (extra = {}) => ({ meId: 'me', isGroup: false, groupGapMs: GROUP_GAP_MS, dayKey, ...extra })
const pick = (rows) => rows.map(r => r.position).join(',')

// [name, messages, options, expected positions, expected extras (per row) or null]
const CASES = [
  ['empty list', [], {}, '', null],
  ['one message is single', [u('1', 'a', T0)], {}, 'single', null],
  ['two from one sender within the gap = first,last', [u('1', 'a', T0), u('2', 'a', T0 + MIN)], {}, 'first,last', null],
  ['three in a stack = first,middle,last', [u('1', 'a', T0), u('2', 'a', T0 + MIN), u('3', 'a', T0 + 2 * MIN)], {}, 'first,middle,last', null],
  ['four in a stack', [u('1', 'a', T0), u('2', 'a', T0 + MIN), u('3', 'a', T0 + 2 * MIN), u('4', 'a', T0 + 3 * MIN)], {}, 'first,middle,middle,last', null],
  ['different senders never join', [u('1', 'a', T0), u('2', 'b', T0 + MIN)], {}, 'single,single', null],
  ['alternating senders', [u('1', 'a', T0), u('2', 'b', T0 + MIN), u('3', 'a', T0 + 2 * MIN)], {}, 'single,single,single', null],
  ['gap exactly at the limit still joins', [u('1', 'a', T0), u('2', 'a', T0 + GROUP_GAP_MS)], {}, 'first,last', null],
  ['gap one ms over the limit splits', [u('1', 'a', T0), u('2', 'a', T0 + GROUP_GAP_MS + 1)], {}, 'single,single', null],
  ['the gap is measured between neighbours, not from the first', [u('1', 'a', T0), u('2', 'a', T0 + 4 * MIN), u('3', 'a', T0 + 8 * MIN)], {}, 'first,middle,last', null],
  ['a long gap in the middle splits two stacks', [u('1', 'a', T0), u('2', 'a', T0 + MIN), u('3', 'a', T0 + 30 * MIN), u('4', 'a', T0 + 31 * MIN)], {}, 'first,last,first,last', null],
  ['custom groupGapMs (1 minute)', [u('1', 'a', T0), u('2', 'a', T0 + 2 * MIN)], { groupGapMs: MIN }, 'single,single', null],
  ['day change splits a stack even within the gap', [u('1', 'a', Date.UTC(2026, 11, 22, 23, 59, 0)), u('2', 'a', Date.UTC(2026, 11, 23, 0, 1, 0))], {}, 'single,single', null],
  ['a system message in the middle breaks the stack', [u('1', 'a', T0), u('2', 'a', T0 + MIN, 'system'), u('3', 'a', T0 + 2 * MIN)], {}, 'single,single,single', null],
  ['two system messages are never grouped', [u('1', 'a', T0, 'system'), u('2', 'a', T0 + MIN, 'system')], {}, 'single,single', null],
  ['my own messages group like anyone else\'s', [u('1', 'me', T0), u('2', 'me', T0 + MIN)], {}, 'first,last', null],
]
for (const [name, msgs, opt, want] of CASES) {
  test(`layoutMessages positions: ${name}`, () => { assert.equal(pick(layoutMessages(msgs, O(opt))), want) })
}

test('layoutMessages: one row per message, same order, same message object', () => {
  const msgs = [u('1', 'a', T0), u('2', 'b', T0 + MIN), u('3', 'a', T0 + 2 * MIN)]
  const rows = layoutMessages(msgs, O())
  assert.equal(rows.length, 3)
  rows.forEach((r, i) => assert.equal(r.message, msgs[i]))
})

test('showTime: only the last of a stack (and singles) of USER messages', () => {
  const rows = layoutMessages([u('1', 'a', T0), u('2', 'a', T0 + MIN), u('3', 'a', T0 + 2 * MIN), u('4', 'b', T0 + 3 * MIN), u('5', 'x', T0 + 4 * MIN, 'system')], O())
  assert.deepEqual(rows.map(r => r.showTime), [false, false, true, true, false])
})

test('showDateSeparator: first message and every day change', () => {
  const d1 = Date.UTC(2026, 11, 22, 10), d2 = Date.UTC(2026, 11, 23, 10), d3 = Date.UTC(2026, 11, 23, 11)
  const rows = layoutMessages([u('1', 'a', d1), u('2', 'a', d1 + MIN), u('3', 'a', d2), u('4', 'b', d3)], O())
  assert.deepEqual(rows.map(r => r.showDateSeparator), [true, false, true, false])
})

test('showDateSeparator uses the injected dayKey — midnight in the reader\'s zone, not UTC', () => {
  const east = (ms) => new Date(ms + 3 * 3600e3).toISOString().slice(0, 10)       // a fixed UTC+3 reader (Erbil / Istanbul)
  const a = Date.UTC(2026, 11, 22, 20, 59), b = Date.UTC(2026, 11, 22, 21, 1)      // 23:59 and 00:01 local
  assert.deepEqual(layoutMessages([u('1', 'x', a), u('2', 'x', b)], O({ dayKey: east })).map(r => r.showDateSeparator), [true, true])
  assert.deepEqual(layoutMessages([u('1', 'x', a), u('2', 'x', b)], O()).map(r => r.showDateSeparator), [true, false])
})

test('group chat: sender name on the first RECEIVED message of a stack, avatar on the last', () => {
  const rows = layoutMessages([u('1', 'a', T0), u('2', 'a', T0 + MIN), u('3', 'a', T0 + 2 * MIN)], O({ isGroup: true }))
  assert.deepEqual(rows.map(r => r.showSenderName), [true, false, false])
  assert.deepEqual(rows.map(r => r.showAvatar), [false, false, true])
})

test('group chat: a single received message shows both name and avatar', () => {
  const [r] = layoutMessages([u('1', 'a', T0)], O({ isGroup: true }))
  assert.equal(r.showSenderName, true)
  assert.equal(r.showAvatar, true)
})

test('1-to-1 chats: no names, no avatars', () => {
  const rows = layoutMessages([u('1', 'a', T0), u('2', 'a', T0 + MIN), u('3', 'b', T0 + 2 * MIN)], O({ isGroup: false }))
  assert.ok(rows.every(r => !r.showSenderName && !r.showAvatar))
})

test('group chat: my own messages never show a name or an avatar', () => {
  const rows = layoutMessages([u('1', 'me', T0), u('2', 'me', T0 + MIN)], O({ isGroup: true }))
  assert.ok(rows.every(r => !r.showSenderName && !r.showAvatar))
})

test('group chat: system messages never show a name or an avatar, and no time', () => {
  const [r] = layoutMessages([u('1', 'a', T0, 'system')], O({ isGroup: true }))
  assert.equal(r.showSenderName, false)
  assert.equal(r.showAvatar, false)
  assert.equal(r.showTime, false)
})

test('localDayKey formats the local calendar day', () => {
  assert.equal(localDayKey(new Date(2026, 11, 22, 23, 59).getTime()), '2026-12-22')
  assert.equal(localDayKey(NaN), '')
})

/* ---------- day pills ---------- */
const NOW = new Date(2026, 11, 22, 15, 0).getTime()
const at = (y, m, d) => new Date(y, m, d, 9, 0).getTime()
test('dayPillLabel: Today, Yesterday, weekday within 6 days, then a date', () => {
  assert.equal(dayPillLabel(at(2026, 11, 22), { now: NOW }), 'Today')
  assert.equal(dayPillLabel(at(2026, 11, 21), { now: NOW }), 'Yesterday')
  assert.equal(dayPillLabel(at(2026, 11, 20), { now: NOW }), 'Sunday')                 // 22 Dec 2026 is a Tuesday
  assert.equal(dayPillLabel(at(2026, 11, 16), { now: NOW }), 'Wednesday')             // 6 days ago
  assert.equal(dayPillLabel(at(2026, 11, 15), { now: NOW }), 'December 15')           // 7 days: a date
  assert.equal(dayPillLabel(at(2025, 11, 15), { now: NOW }), 'December 15, 2025')     // other year carries the year
})
test('dayPillLabel: Arabic / Sorani / Kurmanji words, and Arabic-Indic digits on request', () => {
  assert.equal(dayPillLabel(at(2026, 11, 22), { lang: 'ar', now: NOW }), 'اليوم')
  assert.equal(dayPillLabel(at(2026, 11, 21), { lang: 'ckb', now: NOW }), 'دوێنێ')
  assert.equal(dayPillLabel(at(2026, 11, 22), { lang: 'kmr', now: NOW }), 'Îro')
  assert.match(dayPillLabel(at(2026, 10, 3), { lang: 'ar', digits: 'arab', now: NOW }), /[٠-٩]/)
  assert.doesNotMatch(dayPillLabel(at(2026, 10, 3), { lang: 'ar', digits: 'latn', now: NOW }), /[٠-٩]/)
})
test('dayPillLabel / exactTime: garbage in, empty string out', () => {
  assert.equal(dayPillLabel(NaN), '')
  assert.equal(exactTime(NaN), '')
  assert.ok(exactTime(NOW).length > 0)
})

/* ---------- status ---------- */
test('messageStatus ladder: sending → sent → delivered → read, failed wins, receipts off stays sent', () => {
  assert.equal(messageStatus({ id: '10', pending: true }), 'sending')
  assert.equal(messageStatus({ id: '10', failed: true, pending: true }), 'failed')
  assert.equal(messageStatus({ id: '10' }), 'sent')
  assert.equal(messageStatus({ id: '10' }, { peerDelivered: '10' }), 'delivered')
  assert.equal(messageStatus({ id: '10' }, { peerDelivered: '9' }), 'sent')
  assert.equal(messageStatus({ id: '10' }, { peerDelivered: '12', peerRead: '10' }), 'read')
  assert.equal(messageStatus({ id: '10' }, { peerRead: '9', peerDelivered: '9' }), 'sent')
  assert.equal(messageStatus({ id: '10' }, { peerRead: '12', receiptsOff: true }), 'sent')
})
test('messageStatus compares Snowflake ids numerically, not as strings', () => {
  assert.equal(messageStatus({ id: '9' }, { peerRead: '10' }), 'read')           // '10' < '9' as text
  assert.equal(messageStatus({ id: '123456789012345678' }, { peerRead: '123456789012345679' }), 'read')
})

/* ---------- emoji only ---------- */
test('emojiOnlyCount: 1–3 emoji count, text and 4+ do not', () => {
  assert.equal(emojiOnlyCount('😀'), 1)
  assert.equal(emojiOnlyCount('😀😂'), 2)
  assert.equal(emojiOnlyCount('😀 😂 🤲'), 3)
  assert.equal(emojiOnlyCount('😀😂🤲👍'), 0)
  assert.equal(emojiOnlyCount('hi 😀'), 0)
  assert.equal(emojiOnlyCount(''), 0)
  assert.equal(emojiOnlyCount('👨‍👩‍👧'), 1)                                       // a ZWJ family is ONE emoji
  assert.equal(emojiOnlyCount('🇹🇷'), 1)                                          // a flag is one
  assert.equal(emojiOnlyCount('1'), 0)                                            // a plain digit is text
})
