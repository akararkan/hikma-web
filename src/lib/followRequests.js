/* =========================================================
   Follow requests — pure mapping of the backend's Page envelopes (docs/privacy/PRIVATE_ACCOUNTS.md §5).
   ========================================================= */

/** Spring Page (or a bare array) → { items, last }. */
export function pageOf(r) {
  if (Array.isArray(r)) return { items: r, last: true }
  const items = Array.isArray(r?.content) ? r.content : []
  const last = r?.last != null ? !!r.last
    : (typeof r?.totalPages === 'number' && typeof r?.number === 'number') ? r.number + 1 >= r.totalPages
    : items.length === 0
  return { items, last }
}

/** "3m", "5h", "2d", or a short date for older requests — from requestedAt (ISO). */
export function requestAge(iso, now = Date.now()) {
  const t = Date.parse(iso || '')
  if (!Number.isFinite(t)) return ''
  const s = Math.max(0, Math.floor((now - t) / 1000))
  if (s < 60) return 'now'
  if (s < 3600) return Math.floor(s / 60) + 'm'
  if (s < 86400) return Math.floor(s / 3600) + 'h'
  if (s < 7 * 86400) return Math.floor(s / 86400) + 'd'
  return new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

/** One request row → { id, handle, name, avatarUrl, verified, when, followState }. Incoming and sent both map here. */
export function requestRowFrom(x, now = Date.now()) {
  const id = String(x?.requesterId || x?.targetId || x?.userId || x?.id || '')
  const handle = String(x?.username || x?.handle || '').replace(/^@/, '')
  return {
    id,
    handle,
    name: x?.displayName || x?.fullName || handle || 'Member',
    avatarUrl: x?.avatarUrl || x?.profileImage || null,
    verified: !!x?.verified,
    when: requestAge(x?.requestedAt, now),
    followState: x?.followState || null,
  }
}
