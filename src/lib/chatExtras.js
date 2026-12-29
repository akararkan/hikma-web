/* =========================================================
   Pure helpers for the BF1 chat additions (view-once, gone media, saved messages, drafts sync, scheduling,
   mention jumps). No React, no network — unit-tested in tests/chatExtras.test.js.
   ========================================================= */

/** Media refs whose bytes are gone (deleted for everyone, expired, taken down, blocked by a later scan). */
export const isGoneMedia = (m) => !!m && (m.gone || m.state === 'DELETED' || m.state === 'BLOCKED')

/** The placeholder sentence for a gone ref. */
export function goneMediaText(m) {
  if (m?.state === 'BLOCKED') return "This file can't be shown"
  const k = m?.kind
  if (k === 'VOICE') return 'Voice message deleted'
  if (k === 'IMAGE') return 'Photo deleted'
  if (k === 'VIDEO' || k === 'VIDEO_NOTE') return 'Video deleted'
  return 'File deleted'
}

/** Mark the ref(s) with this attachment id as DELETED (an `attachment.taken_down` frame). Returns the same array when
 *  nothing matched, so callers can skip a re-render. */
export function markMediaGone(media, attachmentId) {
  if (!Array.isArray(media) || !attachmentId) return media
  let hit = false
  const next = media.map(m => {
    if (m?.attachmentId !== attachmentId) return m
    hit = true
    return { ...m, state: 'DELETED', gone: true, url: null, storageKey: null, thumbnailUrl: null, thumbnailKey: null }
  })
  return hit ? next : media
}

/** The sender learned a recipient opened a view-once ref (`view_once.opened`). */
export function markViewOnceOpened(media, attachmentId) {
  if (!Array.isArray(media) || !attachmentId) return media
  let hit = false
  const next = media.map(m => {
    if (m?.attachmentId !== attachmentId || !m.viewOnce) return m
    hit = true
    return { ...m, viewOnceStatus: 'OPENED' }
  })
  return hit ? next : media
}

/**
 * What a view-once bubble shows and allows, from the ref and who is looking.
 *   → { state: 'available' | 'opened' | 'expired' | 'sent' | 'sent-opened', canOpen, label }
 */
export function viewOnceView(m, { mine = false } = {}) {
  const what = m?.kind === 'VOICE' ? 'Voice message' : 'Photo'
  const s = m?.viewOnceStatus || (mine ? 'SENT' : 'AVAILABLE')
  if (mine) {
    return s === 'OPENED'
      ? { state: 'sent-opened', canOpen: false, label: `${what} · Opened` }
      : { state: 'sent', canOpen: false, label: `${what} · View once` }
  }
  if (s === 'OPENED') return { state: 'opened', canOpen: false, label: `${what} · Opened` }
  if (s === 'EXPIRED') return { state: 'expired', canOpen: false, label: `${what} · Expired` }
  return { state: 'available', canOpen: true, label: `Open ${what.toLowerCase()} · View once` }
}

/** A failed open → the status to remember locally (null = transient, let the user retry). */
export function viewOnceErrorStatus(err) {
  const code = err?.code || err?.errorCode || ''
  if (code === 'VIEW_ONCE_ALREADY_OPENED') return 'OPENED'
  if (code === 'VIEW_ONCE_EXPIRED') return 'EXPIRED'
  if (err?.status === 410) return 'EXPIRED'
  if (err?.status === 404 || err?.status === 403) return 'EXPIRED'
  return null
}

/** The composer may offer "View once" only for exactly one uploaded IMAGE or VOICE item (the server's rule). */
export function canSendViewOnce(items) {
  if (!Array.isArray(items) || items.length !== 1) return false
  const k = items[0]?.kind
  return k === 'IMAGE' || k === 'VOICE'
}

export const VIEW_ONCE_LABEL = "View once — it disappears after it's opened. Screenshots can't be prevented."

/**
 * Merge the server's drafts (GET /chat/drafts) with this device's local drafts by `updatedAt`, newest wins.
 *   local:  Map|object convId → { body, updatedAt(ms or ISO) }
 *   server: [{ conversationId, body, media, updatedAt(ISO) }]
 * → Map convId → { body, media, updatedAt(ms), source: 'local' | 'server' }
 */
export function mergeDrafts(local, server) {
  const out = new Map()
  const ts = (v) => (v == null ? 0 : typeof v === 'number' ? v : (Date.parse(v) || 0))
  const entries = local instanceof Map ? [...local.entries()] : Object.entries(local || {})
  for (const [id, d] of entries) {
    if (!id || !d) continue
    if (!(d.body && String(d.body).trim()) && !(d.media || []).length) continue
    out.set(String(id), { body: d.body || '', media: d.media || [], updatedAt: ts(d.updatedAt), source: 'local' })
  }
  for (const d of server || []) {
    if (!d?.conversationId || d.empty) continue
    const id = String(d.conversationId)
    const prev = out.get(id)
    if (!prev || ts(d.updatedAt) > prev.updatedAt) {
      out.set(id, { body: d.body || '', media: d.media || [], updatedAt: ts(d.updatedAt), source: 'server' })
    }
  }
  return out
}

/** Server limits for send-later (backend §15.6): at most `maxDays` ahead (default 365), at least ~1 minute out. */
export function validateScheduleTime(when, { now = Date.now(), maxDays = 365, minLeadMs = 60_000 } = {}) {
  const t = when instanceof Date ? when.getTime() : Date.parse(when)
  if (!Number.isFinite(t)) return 'Choose a date and time.'
  if (t < now + minLeadMs) return 'Choose a time at least a minute from now.'
  if (t > now + maxDays * 86400_000) return `Messages can be scheduled at most ${maxDays} days ahead.`
  return null
}

/** `<input type="datetime-local">` value (local wall clock) ↔ ISO instant. */
export function toLocalInputValue(date) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
export function fromLocalInputValue(v) {
  if (!v) return null
  const d = new Date(v)                    // datetime-local is parsed as local time
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** Mention badge text for the inbox: '@' alone for one, '@3' for several, '' for none. */
export function mentionBadge(n) {
  const k = Number(n) || 0
  if (k <= 0) return ''
  return k === 1 ? '@' : `@${k > 99 ? '99+' : k}`
}

/** Put the Saved-messages conversation first and never twice. */
export function withSavedFirst(list, saved) {
  const rest = (list || []).filter(c => c && c.id !== saved?.id && c.type !== 'SAVED')
  return saved ? [saved, ...rest] : rest
}

/** Window event the timeline fires to open a group event card: detail { eventId, conversationId }. */
export const OPEN_EVENT = 'ika:chat-open-event'

/**
 * Client-side mirror of the server's event rules (CHAT_GROUPS §11) — the server stays the authority.
 * form: { kind, title, description, startsAt(ISO), endsAt(ISO|null), place|null }
 * → null when valid, else the first problem as a sentence.
 */
export function validateEventForm(form, { now = Date.now(), maxDays = 365 } = {}) {
  const title = String(form?.title || '').trim()
  if (!title || title.length > 120) return 'The event title is required (at most 120 characters).'
  if (String(form?.description || '').length > 1000) return 'The description can be at most 1000 characters.'
  if (form?.kind === 'MEETING_POINT') {
    const p = form.place
    const ok = p && Number.isFinite(Number(p.latitude)) && Number.isFinite(Number(p.longitude))
      && Math.abs(Number(p.latitude)) <= 90 && Math.abs(Number(p.longitude)) <= 180
    return ok ? null : 'A meeting point needs a place.'
  }
  const start = Date.parse(form?.startsAt)
  if (!Number.isFinite(start) || start <= now) return 'Choose a start time in the future.'
  if (start > now + maxDays * 86400_000) return `Events can be planned at most ${maxDays} days ahead.`
  if (form?.endsAt) {
    const end = Date.parse(form.endsAt)
    if (!Number.isFinite(end) || end <= start) return 'The end must be after the start.'
  }
  if (form?.place) {
    const p = form.place
    const ok = Number.isFinite(Number(p.latitude)) && Number.isFinite(Number(p.longitude))
      && Math.abs(Number(p.latitude)) <= 90 && Math.abs(Number(p.longitude)) <= 180
    if (!ok) return 'The place has invalid coordinates.'
  }
  return null
}
