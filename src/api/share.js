/* =========================================================
   Share + links — NOTIFICATIONS_SHARE_CHAT_CONTRACT.md §5–§6.
     GET  /share/options        what this viewer may do with the item (the server decides — the client never guesses)
     GET  /share/suggestions    recent · frequent · groups · search, blocked users already removed
     POST /share/send           idempotent; per-recipient results ("Sent to 2 of 3")
     POST /share/link           the one stable short link for an item
     GET  /links/{token}        resolve a link for this viewer (public, optional auth)
     POST /share/events         analytics only
   An older server answers 404: callers fall back to the legacy share sheet (`optionsOrNull` → null).
   ========================================================= */
import { http } from './http.js'
import { authorFrom } from './adapters.js'
import { assetUrl } from './config.js'
import { shareOptions } from '../lib/notify/sharePerms.js'

export const SHARE_TYPES = ['POST', 'REEL', 'STORY', 'PROFILE', 'TAG']

const newKey = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `k${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`)
export { newKey as newIdempotencyKey }

/** `GET /share/options` → { shareable, reason, send, story, copy, system, qr, save, max, reasons } (same names as lib/notify/sharePerms). */
export function optionsFrom(r) {
  const a = r?.allowed || {}
  return {
    shareable: r?.shareable !== false,
    reason: r?.unavailableReason || null,
    send: !!a.sendInApp, story: !!a.addToStory, copy: !!a.copyLink, system: !!a.systemShare, qr: !!a.qr, save: !!a.save,
    max: r?.maxRecipients || 10,
    reasons: r?.reasons || {},
  }
}

export const share = {
  async options(type, id) { return optionsFrom(await http.get('/api/v1/share/options', { type, id })) },
  /** null on an older server (404) — the caller then uses the legacy sheet. */
  async optionsOrNull(type, id) {
    try { return await this.options(type, id) } catch (e) { if (e?.status === 404) return null; throw e }
  },
  /** The offline / older-server fallback, from the same matrix the server enforces. */
  fallbackOptions(item) {
    const o = shareOptions(item)
    return { shareable: !!(o.send || o.copy), reason: o.reason, send: o.send, story: o.story, copy: o.copy, system: o.system, qr: o.qr, save: o.save, max: 10, reasons: {} }
  },

  async suggestions({ type, id, q, limit = 24 } = {}) {
    const r = await http.get('/api/v1/share/suggestions', { type, id, q: q || undefined, limit })
    return {
      people: (r?.people || []).map(p => ({ kind: 'USER', ...authorFrom(p), canReceive: p.canReceive !== false, rank: p.kind || 'SUGGESTED' })),
      groups: (r?.groups || []).map(g => ({ kind: 'GROUP', id: g.conversationId, title: g.title || '', avatar: g.avatar || null, memberCount: g.memberCount || 0, rank: g.kind || 'SUGGESTED', canReceive: true })),
    }
  },

  /** recipients: [{ type:'USER'|'GROUP', id }]. Returns { shareId, replayed, sent, total, results }. */
  async send({ contentType, contentId, recipients, message, idempotencyKey }) {
    const r = await http.post('/api/v1/share/send', { contentType, contentId, recipients, message: message?.trim() || undefined, idempotencyKey: idempotencyKey || newKey() })
    return { shareId: r?.shareId || null, replayed: !!r?.replayed, sent: r?.sent ?? 0, total: r?.total ?? (r?.results || []).length, results: r?.results || [] }
  },

  /** → { token, url, created } */
  link(contentType, contentId) { return http.post('/api/v1/share/link', { contentType, contentId }) },

  /** Resolve a short link. Resolves to { available:false, status } for 404 / 410 instead of throwing — the page shows the calm card. */
  async resolve(token) {
    try { const r = await http.get(`/api/v1/links/${encodeURIComponent(token)}`); return linkFrom(r) }
    catch (e) { if (e?.status === 404 || e?.status === 410) return { available: false, status: e.status }; throw e }
  },

  /** Analytics only — never throws. */
  event(event, contentType, contentId, channel, source = 'web') {
    http.post('/api/v1/share/events', { event, contentType, contentId, channel, source }).catch(() => {})
  },
}

/** `GET /links/{token}` → view shape. Media paths are relative to the API; nulls are OMITTED by the server (a missing key is null). */
export function linkFrom(r) {
  const sm = r?.summary
  return {
    ...r,
    available: r?.available !== false,
    summary: sm ? { ...sm, thumbnailUrl: sm.thumbnailUrl ? assetUrl(sm.thumbnailUrl) : null, aspectRatio: sm.aspectRatio ?? null } : null,
  }
}

/** A chat message's `share` card (contract §6) in view shape. Unavailable cards carry no author, caption or thumbnail. */
export function shareCardFrom(s) {
  if (!s) return null
  const base = { contentType: s.contentType, contentId: s.contentId, available: s.available !== false, reason: s.unavailableReason || null }
  if (!base.available) return base
  return {
    ...base,
    author: s.author ? authorFrom(s.author) : null,
    label: s.label || s.contentType,
    caption: s.caption || '',
    thumbnailUrl: s.thumbnailUrl ? assetUrl(s.thumbnailUrl) : null,
    width: s.width || null, height: s.height || null,
    aspectRatio: s.aspectRatio || (s.width && s.height ? s.width / s.height : null),
    durationMs: s.durationMs ?? null,
    carouselCount: s.carouselCount ?? null,
    route: s.route || null,
  }
}
