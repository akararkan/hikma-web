/* =========================================================
   Group events and meeting points — the PURE model (adapter, request body, labels, phase). No network, so it is
   unit-testable in node; api/chatEvents.js adds the HTTP calls and re-exports everything here.
   Backend: docs/chat/CHAT_GROUPS.md §11.
   ========================================================= */
import { mid } from '../api/ids.js'

export const EVENT_KINDS = ['EVENT', 'MEETING_POINT']
/** Allowed reminder offsets (minutes before the start); 0 = none. Server default 30. */
export const REMIND_OPTIONS = [0, 10, 30, 60, 1440]
export const RSVP_EVENT = ['GOING', 'MAYBE', 'NOT_GOING']
export const RSVP_MEETING = ['CONFIRMED', 'NOT_GOING']

/** EventView → view event. Null-safe; never throws on a partial payload. */
export function eventFrom(d) {
  if (!d || !d.id) return null
  const counts = d.counts || {}
  const kind = d.kind === 'MEETING_POINT' ? 'MEETING_POINT' : 'EVENT'
  return {
    id: d.id,
    conversationId: d.conversationId || null,
    messageId: mid(d.messageId),
    creatorId: d.creatorId || null,
    kind,
    isMeetingPoint: kind === 'MEETING_POINT',
    title: d.title || '',
    description: d.description || '',
    startsAt: d.startsAt || null,
    endsAt: d.endsAt || null,
    place: d.place ? {
      latitude: d.place.latitude, longitude: d.place.longitude,
      name: d.place.name || '', address: d.place.address || '', approximate: !!d.place.approximate,
    } : null,
    remindMinutesBefore: d.remindMinutesBefore ?? null,
    cancelled: !!d.cancelled,
    ended: !!d.ended,
    version: d.version ?? 0,
    counts: {
      GOING: counts.GOING ?? 0, MAYBE: counts.MAYBE ?? 0, NOT_GOING: counts.NOT_GOING ?? 0, CONFIRMED: counts.CONFIRMED ?? 0,
    },
    myResponse: d.myResponse || null,
    /* userId → answer, only in groups of ≤ 50 members (null above: counts only). */
    responses: d.responses || null,
    canEdit: !!d.canEdit,
    createdAt: d.createdAt || null,
    updatedAt: d.updatedAt || null,
  }
}

/** Body for POST / PATCH. On PATCH every field is optional — pass only what changed plus the `version` you read. */
export function eventBody(form = {}) {
  const body = {}
  for (const k of ['kind', 'title', 'description', 'startsAt', 'endsAt', 'remindMinutesBefore', 'version']) {
    if (form[k] !== undefined) body[k] = form[k] === '' ? null : form[k]
  }
  if (form.place !== undefined) {
    body.place = form.place ? {
      latitude: Number(form.place.latitude), longitude: Number(form.place.longitude),
      name: form.place.name || undefined, address: form.place.address || undefined,
      approximate: !!form.place.approximate,
    } : null
  }
  return body
}

/** The answers that make sense for this kind ('NONE' clears mine). */
export const rsvpChoices = (ev) => (ev?.isMeetingPoint ? RSVP_MEETING : RSVP_EVENT)

/** Total of the positive answers ("4 going · 1 maybe" / "3 confirmed"). */
export function eventCountsLabel(ev) {
  if (!ev) return ''
  if (ev.isMeetingPoint) return `${ev.counts.CONFIRMED} confirmed`
  const parts = [`${ev.counts.GOING} going`]
  if (ev.counts.MAYBE) parts.push(`${ev.counts.MAYBE} maybe`)
  return parts.join(' · ')
}

/** State word for a card: Cancelled / Ended / Happening now / Upcoming (meeting points: Active / Cancelled). */
export function eventPhase(ev, now = Date.now()) {
  if (!ev) return 'unknown'
  if (ev.cancelled) return 'cancelled'
  if (ev.ended) return 'ended'
  if (ev.isMeetingPoint || !ev.startsAt) return 'active'
  const start = new Date(ev.startsAt).getTime()
  if (start > now) return 'upcoming'
  const end = ev.endsAt ? new Date(ev.endsAt).getTime() : start + 6 * 3600 * 1000
  return now < end ? 'live' : 'ended'
}


/** System-line keys that point at an event (systemParams.k → the event id is p.eventId). */
export const EVENT_SYSTEM_KEYS = new Set([
  'chat.group.event_created', 'chat.group.meeting_point_created', 'chat.group.event_updated', 'chat.group.event_cancelled',
])
