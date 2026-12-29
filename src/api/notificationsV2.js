/* =========================================================
   Notifications v2 — the inbox + controls of NOTIFICATIONS_SHARE_CHAT_CONTRACT.md §2–§3.
   ---------------------------------------------------------
   Additive on top of notifications.js (nothing there changes):
     · GET  /notifications/inbox            cursor + filter + the new fields (text, actors, route, seen, actionable)
     · GET  /notifications/unread-count     { unseen, unread }
     · POST /notifications/seen | read | read-all | {id}/opened      (idempotent)
     · GET|PUT /notification-settings, POST …/pause, …/muted-actors  (categories, preview mode, quiet hours, pause)

   FEATURE DETECTION. An older server (or `nibras.notifications.v2.enabled=false`) answers these routes with 404 /
   FEATURE_DISABLED. `inbox()` then falls back to the legacy list, so the page keeps working and the new controls say
   "not available on this server yet" instead of breaking. The verdict is remembered for the session.
   ========================================================= */
import { http } from './http.js'
import { codeOf } from './errors.js'
import { notifications, notifFrom } from './notifications.js'
import { authorFrom } from './adapters.js'
import { assetUrl } from './config.js'
import { webRoute } from '../lib/notify/routes.js'

let v2 = null            // null = unknown, true / false once known

const unsupported = (e) => e?.status === 404 || codeOf(e) === 'FEATURE_DISABLED'

/** One inbox row — the legacy row plus the v2 fields. Rendering prefers `text` (already plural-aware, in the caller's language). */
export function itemFrom(dto) {
  const base = notifFrom(dto)
  const actors = Array.isArray(dto.actors) ? dto.actors.map(a => authorFrom(a)) : (base._actor?.id ? [base._actor] : [])
  return {
    ...base,
    typeKey: dto.typeKey || null,
    priority: dto.priority || null,
    text: dto.text || null,
    actors,
    actorCount: dto.actorCount ?? base.aggregateCount ?? 1,
    seen: dto.seen === true,
    seenAt: dto.seenAt || null,
    route: dto.route ? webRoute(dto.route) : null,
    deepLink: (dto.route && webRoute(dto.route)) || base.deepLink,
    targetType: dto.targetType || null,
    targetId: dto.targetId || null,
    thumbnailUrl: dto.thumbnailUrl ? assetUrl(dto.thumbnailUrl) : null,
    actionable: dto.actionable?.kind ? { kind: dto.actionable.kind, targetUserId: dto.actionable.targetUserId || null } : null,
  }
}

export const notificationsV2 = {
  /** Cursor page. `filter` ∈ ALL | INTERACTIONS | FOLLOWERS | SHARES | UPLOADS. Falls back to the legacy list on an older server. */
  async inbox({ cursor, limit = 20, filter = 'ALL', legacyTypes } = {}) {
    if (v2 !== false) {
      try {
        const r = await http.get('/api/v1/notifications/inbox', { cursor: cursor || undefined, limit, filter })
        v2 = true
        return { items: (r?.items || []).map(itemFrom), nextCursor: r?.nextCursor || null, unseen: r?.unseen ?? null, unread: r?.unread ?? null, v2: true }
      } catch (e) {
        if (!unsupported(e)) throw e
        v2 = false
      }
    }
    const page = cursor ? Number(cursor) || 0 : 0
    const res = await notifications.list({ type: legacyTypes, page, size: limit })
    const rows = res.items.map(n => ({ ...n, typeKey: null, priority: null, text: null, actors: n._actor?.id ? [n._actor] : [], actorCount: n.aggregateCount || 1, seen: !n.unread, seenAt: null, route: null, targetType: null, targetId: null, thumbnailUrl: null, actionable: null }))
    return { items: rows, nextCursor: res.hasMore ? String(page + 1) : null, unseen: null, unread: null, v2: false }
  },

  /** { unseen, unread } — the tab badge is `unseen`. Legacy server: both are the unread count. */
  async counts() {
    if (v2 !== false) {
      try { const r = await http.get('/api/v1/notifications/unread-count'); v2 = true; return { unseen: r?.unseen ?? 0, unread: r?.unread ?? 0 } } catch (e) { if (!unsupported(e)) throw e; v2 = false }
    }
    const n = await notifications.unreadCount()
    return { unseen: n, unread: n }
  },

  async markSeen(ids) { if (v2 === false || !ids?.length) return null; try { return await http.post('/api/v1/notifications/seen', { ids: ids.slice(0, 200) }) } catch (e) { if (unsupported(e)) { v2 = false; return null } throw e } },
  async markRead(ids) {
    if (!ids?.length) return null
    if (v2 === false) { await Promise.all(ids.map(id => notifications.markRead(id).catch(() => {}))); return null }
    try { return await http.post('/api/v1/notifications/read', { ids: ids.slice(0, 200) }) } catch (e) { if (unsupported(e)) { v2 = false; return this.markRead(ids) } throw e }
  },
  async markAllRead() {
    if (v2 === false) return notifications.markAllRead()
    try { return await http.post('/api/v1/notifications/read-all', {}) } catch (e) { if (unsupported(e)) { v2 = false; return notifications.markAllRead() } throw e }
  },
  /** Record an open (analytics) + mark read; best effort, never throws. */
  async opened(id, source = 'INBOX') {
    try { if (v2 !== false) await http.post(`/api/v1/notifications/${id}/opened`, { source }); else await notifications.markRead(id) } catch { /* analytics only */ }
  },
  remove: (id) => notifications.remove(id),

  /* ---------- controls (§3) ---------- */
  async getSettings() { return http.get('/api/v1/notification-settings') },
  async putSettings(patch) { return http.put('/api/v1/notification-settings', patch) },
  async pause(duration) { return http.post('/api/v1/notification-settings/pause', { duration }) },
  async mutedActors() { return (await http.get('/api/v1/notification-settings/muted-actors')) || [] },
  muteActor(userId) { return http.post('/api/v1/notification-settings/muted-actors', { userId }) },
  unmuteActor(userId) { return http.del(`/api/v1/notification-settings/muted-actors/${userId}`) },

  /** True/false once an inbox call has answered; null before. The settings card uses it to explain itself. */
  get supported() { return v2 },
  /** The SSE stream is the legacy one (see notifications.js) — it also carries `seen` / `dismiss` and {unseen, unread} now. */
  subscribe: notifications.subscribe,
}
