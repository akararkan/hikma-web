// BF1 chat additions — pure helpers (view once, gone media, drafts merge, scheduling, mentions, events).
// Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  isGoneMedia, goneMediaText, markMediaGone, markViewOnceOpened, viewOnceView, viewOnceErrorStatus,
  canSendViewOnce, mergeDrafts, validateScheduleTime, toLocalInputValue, fromLocalInputValue, mentionBadge,
  withSavedFirst, validateEventForm, VIEW_ONCE_LABEL,
} from '../src/lib/chatExtras.js'
import { eventFrom, eventBody, rsvpChoices, eventCountsLabel, eventPhase, EVENT_SYSTEM_KEYS } from '../src/lib/chatEventsModel.js'

test('gone media: DELETED and BLOCKED refs are placeholders with the right words', () => {
  assert.equal(isGoneMedia({ state: 'DELETED' }), true)
  assert.equal(isGoneMedia({ state: 'BLOCKED' }), true)
  assert.equal(isGoneMedia({ state: 'READY' }), false)
  assert.equal(isGoneMedia(null), false)
  assert.equal(goneMediaText({ state: 'DELETED', kind: 'VOICE' }), 'Voice message deleted')
  assert.equal(goneMediaText({ state: 'DELETED', kind: 'IMAGE' }), 'Photo deleted')
  assert.equal(goneMediaText({ state: 'DELETED', kind: 'FILE' }), 'File deleted')
  assert.equal(goneMediaText({ state: 'BLOCKED', kind: 'IMAGE' }), "This file can't be shown")
})

test('markMediaGone strips every address from the matching ref and keeps identity when nothing matches', () => {
  const media = [{ attachmentId: 'a', url: 'u', storageKey: 'k', thumbnailUrl: 't' }, { attachmentId: 'b', url: 'v' }]
  const next = markMediaGone(media, 'a')
  assert.notEqual(next, media)
  assert.deepEqual(next[0], { attachmentId: 'a', url: null, storageKey: null, thumbnailUrl: null, thumbnailKey: null, state: 'DELETED', gone: true })
  assert.equal(next[1], media[1])
  assert.equal(markMediaGone(media, 'zzz'), media)
  assert.equal(markMediaGone(null, 'a'), null)
})

test('view once: opened marker, per-viewer states, error mapping, send rule', () => {
  const m = [{ attachmentId: 'v', viewOnce: true, viewOnceStatus: 'SENT' }, { attachmentId: 'w', viewOnce: false }]
  assert.equal(markViewOnceOpened(m, 'v')[0].viewOnceStatus, 'OPENED')
  assert.equal(markViewOnceOpened(m, 'w'), m, 'a non-view-once ref is never touched')

  assert.deepEqual(viewOnceView({ kind: 'IMAGE', viewOnceStatus: 'AVAILABLE' }), { state: 'available', canOpen: true, label: 'Open photo · View once' })
  assert.equal(viewOnceView({ kind: 'VOICE' }).label, 'Open voice message · View once')
  assert.equal(viewOnceView({ kind: 'IMAGE', viewOnceStatus: 'OPENED' }).canOpen, false)
  assert.equal(viewOnceView({ kind: 'IMAGE', viewOnceStatus: 'EXPIRED' }).state, 'expired')
  assert.equal(viewOnceView({ kind: 'IMAGE' }, { mine: true }).state, 'sent')
  assert.equal(viewOnceView({ kind: 'IMAGE', viewOnceStatus: 'OPENED' }, { mine: true }).state, 'sent-opened')
  assert.equal(viewOnceView({ kind: 'IMAGE' }, { mine: true }).canOpen, false, 'the sender can never open it')

  assert.equal(viewOnceErrorStatus({ code: 'VIEW_ONCE_ALREADY_OPENED', status: 410 }), 'OPENED')
  assert.equal(viewOnceErrorStatus({ code: 'VIEW_ONCE_EXPIRED', status: 410 }), 'EXPIRED')
  assert.equal(viewOnceErrorStatus({ status: 404 }), 'EXPIRED')
  assert.equal(viewOnceErrorStatus({ status: 0 }), null, 'a network error stays retryable')

  assert.equal(canSendViewOnce([{ kind: 'IMAGE' }]), true)
  assert.equal(canSendViewOnce([{ kind: 'VOICE' }]), true)
  assert.equal(canSendViewOnce([{ kind: 'VIDEO' }]), false)
  assert.equal(canSendViewOnce([{ kind: 'IMAGE' }, { kind: 'IMAGE' }]), false)
  assert.match(VIEW_ONCE_LABEL, /Screenshots can't be prevented/)
})

test('mergeDrafts: newest wins, empty drafts are dropped, the open box always wins', () => {
  const server = [
    { conversationId: 'c1', body: 'server newer', updatedAt: '2026-12-20T10:00:00Z' },
    { conversationId: 'c2', body: 'server older', updatedAt: '2026-12-19T10:00:00Z' },
    { conversationId: 'c3', body: '', empty: true, updatedAt: '2026-12-20T10:00:00Z' },
  ]
  const local = new Map([
    ['c1', { body: 'local older', updatedAt: Date.parse('2026-12-20T09:00:00Z') }],
    ['c2', { body: 'local newer', updatedAt: Date.parse('2026-12-20T09:00:00Z') }],
    ['c4', { body: '   ' }],
  ])
  const out = mergeDrafts(local, server)
  assert.equal(out.get('c1').body, 'server newer')
  assert.equal(out.get('c1').source, 'server')
  assert.equal(out.get('c2').body, 'local newer')
  assert.equal(out.has('c3'), false)
  assert.equal(out.has('c4'), false)
  const open = mergeDrafts(new Map([['c1', { body: 'typing now', updatedAt: Number.MAX_SAFE_INTEGER }]]), server)
  assert.equal(open.get('c1').body, 'typing now')
})

test('send-later: horizon, lead time, local input round trip', () => {
  const now = Date.parse('2026-12-20T12:00:00Z')
  assert.equal(validateScheduleTime('2026-12-20T12:00:30Z', { now }), 'Choose a time at least a minute from now.')
  assert.equal(validateScheduleTime('2026-12-21T12:00:00Z', { now }), null)
  assert.match(validateScheduleTime('2028-01-01T00:00:00Z', { now }), /at most 365 days/)
  assert.equal(validateScheduleTime('nonsense', { now }), 'Choose a date and time.')
  const d = new Date(2026, 11, 24, 9, 5)
  assert.equal(toLocalInputValue(d), '2026-12-24T09:05')
  assert.equal(new Date(fromLocalInputValue('2026-12-24T09:05')).getTime(), d.getTime())
  assert.equal(fromLocalInputValue(''), null)
})

test('mention badge and saved-messages ordering', () => {
  assert.equal(mentionBadge(0), '')
  assert.equal(mentionBadge(1), '@')
  assert.equal(mentionBadge(7), '@7')
  assert.equal(mentionBadge(250), '@99+')
  const saved = { id: 's', type: 'SAVED' }
  const list = [{ id: 'a' }, { id: 's', type: 'SAVED' }, { id: 'b' }]
  assert.deepEqual(withSavedFirst(list, saved).map(c => c.id), ['s', 'a', 'b'])
  assert.deepEqual(withSavedFirst(list, null).map(c => c.id), ['a', 'b'])
})

test('event form validation mirrors the server rules', () => {
  const now = Date.parse('2026-12-20T12:00:00Z')
  const ok = { kind: 'EVENT', title: 'Study circle', startsAt: '2026-12-22T17:00:00Z', endsAt: '2026-12-22T19:00:00Z' }
  assert.equal(validateEventForm(ok, { now }), null)
  assert.match(validateEventForm({ ...ok, title: '' }, { now }), /title is required/)
  assert.match(validateEventForm({ ...ok, title: 'x'.repeat(121) }, { now }), /title is required/)
  assert.match(validateEventForm({ ...ok, startsAt: '2026-12-19T10:00:00Z' }, { now }), /future/)
  assert.match(validateEventForm({ ...ok, endsAt: '2026-12-22T16:00:00Z' }, { now }), /end must be after/)
  assert.match(validateEventForm({ ...ok, startsAt: '2028-12-22T17:00:00Z', endsAt: null }, { now }), /365 days/)
  assert.match(validateEventForm({ kind: 'MEETING_POINT', title: 'Gate' }, { now }), /needs a place/)
  assert.equal(validateEventForm({ kind: 'MEETING_POINT', title: 'Gate', place: { latitude: 36.19, longitude: 44.01 } }, { now }), null)
  assert.match(validateEventForm({ ...ok, place: { latitude: 99, longitude: 0 } }, { now }), /invalid coordinates/)
})

test('event adapter, body, choices, counts and phase', () => {
  const ev = eventFrom({
    id: 'e1', conversationId: 'c', messageId: 731145, kind: 'EVENT', title: 'Circle',
    startsAt: '2026-12-22T17:00:00Z', endsAt: '2026-12-22T19:00:00Z', counts: { GOING: 4, MAYBE: 1 },
    myResponse: 'GOING', canEdit: true, version: 2, remindMinutesBefore: 30,
  })
  assert.equal(ev.isMeetingPoint, false)
  assert.equal(ev.counts.NOT_GOING, 0)
  assert.equal(eventCountsLabel(ev), '4 going · 1 maybe')
  assert.deepEqual(rsvpChoices(ev), ['GOING', 'MAYBE', 'NOT_GOING'])
  assert.equal(eventPhase(ev, Date.parse('2026-12-21T00:00:00Z')), 'upcoming')
  assert.equal(eventPhase(ev, Date.parse('2026-12-22T18:00:00Z')), 'live')
  assert.equal(eventPhase(ev, Date.parse('2026-12-22T20:00:00Z')), 'ended')
  assert.equal(eventPhase({ ...ev, cancelled: true }), 'cancelled')
  const mp = eventFrom({ id: 'm', kind: 'MEETING_POINT', title: 'Gate', counts: { CONFIRMED: 3 }, place: { latitude: 1, longitude: 2 } })
  assert.deepEqual(rsvpChoices(mp), ['CONFIRMED', 'NOT_GOING'])
  assert.equal(eventCountsLabel(mp), '3 confirmed')
  assert.equal(eventPhase(mp), 'active')
  assert.equal(eventFrom(null), null)
  assert.deepEqual(eventBody({ title: 'T', description: '', place: null, version: 2 }), { title: 'T', description: null, place: null, version: 2 })
  assert.deepEqual(eventBody({ place: { latitude: '36.1', longitude: '44', name: '' } }).place,
    { latitude: 36.1, longitude: 44, name: undefined, address: undefined, approximate: false })
  assert.ok(EVENT_SYSTEM_KEYS.has('chat.group.meeting_point_created'))
})
