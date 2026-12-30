/* =========================================================
   Your activity: list maths (cursor pages, rows that leave and come back, month groups, short counts). Pure.
   A row is the view row of api/activityManage.js (`key`, `atMs`, `id`, ...). The key is the row's identity everywhere:
   the selection, the flows and the merge all use it, never the position.
   ========================================================= */

/** Add the next cursor page: rows already shown are skipped (a page can overlap after an add or a delete in between). */
export function mergePage(prev, page) {
  const seen = new Set(prev.map(x => x.key))
  const out = prev.slice()
  for (const x of page) if (!seen.has(x.key)) { seen.add(x.key); out.push(x) }
  return out
}

export function removeKeys(list, keys) {
  const gone = keys instanceof Set ? keys : new Set(keys)
  if (!gone.size) return list
  const next = list.filter(x => !gone.has(x.key))
  return next.length === list.length ? list : next
}

/** The server's order: newest first = time DESC then id ASC; oldest first mirrors it. */
export function compareRows(a, b, sort = 'desc') {
  if (a.atMs !== b.atMs) return sort === 'asc' ? a.atMs - b.atMs : b.atMs - a.atMs
  const c = a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  return sort === 'asc' ? -c : c
}

/**
 * Put rows back (Undo, or a failed delete): each lands where the list's own order says, so it returns to the place it left
 * and not at the top. A row that is already there is not added twice. Rows older than everything loaded so far are only added
 * when the list has reached its end (`complete`); otherwise they are left for the next page, which returns them in order.
 */
export function insertRows(list, rows, sort = 'desc', { complete = true } = {}) {
  const have = new Set(list.map(x => x.key))
  const out = list.slice()
  for (const r of rows) {
    if (have.has(r.key)) continue
    let at = out.findIndex(x => compareRows(r, x, sort) < 0)
    if (at < 0) { if (!complete) continue; at = out.length }
    out.splice(at, 0, r)
    have.add(r.key)
  }
  return out.length === list.length ? list : out
}

/* ---------- groups by month (local calendar) ---------- */

const pad = (n) => String(n).padStart(2, '0')
export const monthKey = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}` }

export function monthLabel(ms, locale) {
  const d = new Date(ms)
  try { return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(d) } catch { return monthKey(ms) }
}

/** Consecutive rows of one month make one group: [{ key: '2026-12', label: 'December 2026', rows: [...] }]. Order is kept. */
export function groupByMonth(rows, locale) {
  const groups = []
  for (const r of rows) {
    const k = r.atMs ? monthKey(r.atMs) : 'unknown'
    const last = groups[groups.length - 1]
    if (last && last.key === k) last.rows.push(r)
    else groups.push({ key: k, label: r.atMs ? monthLabel(r.atMs, locale) : '', rows: [r] })
  }
  return groups
}

/** "29 Dec" this year, "29 Dec 2025" earlier. Bad input gives ''. */
export function shortDate(ms, locale, now = Date.now()) {
  if (!ms) return ''
  const d = new Date(ms)
  const sameYear = d.getFullYear() === new Date(now).getFullYear()
  try { return new Intl.DateTimeFormat(locale, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' }).format(d) } catch { return '' }
}

/** Tab counts: 999 -> "999", 1234 -> "1.2k" (rounded down, never overstated), the server's cap -> "10K+". */
export function formatCount(n, cap = 10000) {
  const v = Math.max(0, Math.floor(Number(n) || 0))
  if (v >= cap) return `${Math.floor(cap / 1000)}K+`
  if (v < 1000) return String(v)
  const tenths = Math.floor(v / 100) / 10
  return `${Number.isInteger(tenths) ? tenths : tenths.toFixed(1)}k`
}
