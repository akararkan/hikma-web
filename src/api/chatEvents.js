/* =========================================================
   Group events and meeting points (backend docs/chat/CHAT_GROUPS.md §11).

   A group-only feature: an EVENT has a time (and optionally a place); a MEETING_POINT is a pinned place people
   confirm. Every create / change / cancel writes a SYSTEM line (`systemParams.k` = chat.group.event_created |
   meeting_point_created | event_updated | event_cancelled, `p.eventId`) — the timeline draws the card by reading the
   event. Realtime `group.event` carries a broadcast copy whose `myResponse` is null and `canEdit` false, so a client
   re-reads its own view after a change it cares about.
   ========================================================= */
import { http } from './http.js'
import { eventFrom, eventBody } from '../lib/chatEventsModel.js'

export * from '../lib/chatEventsModel.js'

const base = (convId) => `/api/v1/conversations/${convId}/events`

export const chatEvents = {
  async list(convId, { past = false, limit = 50 } = {}) {
    const rows = await http.get(base(convId), { past: past ? 'true' : undefined, limit })
    return (rows || []).map(eventFrom).filter(Boolean)
  },
  async get(convId, eventId) { return eventFrom(await http.get(`${base(convId)}/${eventId}`)) },
  async create(convId, form) { return eventFrom(await http.post(base(convId), eventBody(form))) },
  async update(convId, eventId, patch) { return eventFrom(await http.patch(`${base(convId)}/${eventId}`, eventBody(patch))) },
  cancel(convId, eventId) { return http.post(`${base(convId)}/${eventId}/cancel`, {}) },                // 204, idempotent
  async rsvp(convId, eventId, response) {
    return eventFrom(await http.put(`${base(convId)}/${eventId}/rsvp`, { response: response || 'NONE' }))
  },
}

