/** "Dec 30, 2026, 10:41 AM" in the reader's own language and zone. Bad input gives ''. */
export function editedTimeText(iso, locale) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  try { return d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) } catch { return d.toISOString() }
}

/** Whole days left until `purgeAfter` (never negative); null when unknown. */
export function daysLeft(purgeAfter, now = Date.now()) {
  const t = new Date(purgeAfter).getTime()
  if (Number.isNaN(t)) return null
  return Math.max(0, Math.ceil((t - now) / 86400000))
}
