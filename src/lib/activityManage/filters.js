/* =========================================================
   Your activity: sort, type and date filters (docs/activity-manage BRIEF 4.2, AC2). Pure, so node --test drives it.

   Per tab:   type    Posts: all | post | reel | story     Comments: all | comment | reply     Likes: all | post | reel | comment
              sort    desc (Newest, default) | asc (Oldest). Likes sort by the time the person liked, the server does that.
              dates   Last 7 days | Last 30 days | This year | Custom range

   TIME ZONE: a day is the person's own day. "Last 7 days" = today and the six days before it, counted from the LOCAL midnight; "This
   year" = from 1 January 00:00 local. The server wants instants, so the local midnight is sent as the UTC instant it is
   (`from` inclusive, `to` exclusive). A custom end date is inclusive for the person, so `to` is the local midnight AFTER it.
   Days are built from local calendar parts (`new Date(y, m, d)`), never by adding 24 hours, so a clock change cannot move a boundary.
   Presets send only `from`: nothing the person did can be newer than now.
   ========================================================= */

export const TYPE_OPTIONS = {
  posts: ['all', 'post', 'reel', 'story'],
  comments: ['all', 'comment', 'reply'],
  likes: ['all', 'post', 'reel', 'comment'],
}
export const SORTS = ['desc', 'asc']
export const PRESETS = ['7d', '30d', 'year']

export const defaultFilters = () => ({ type: 'all', sort: 'desc', range: { preset: null, start: '', end: '' } })
export const defaultFiltersByTab = () => ({ posts: defaultFilters(), comments: defaultFilters(), likes: defaultFilters() })

export const isValidType = (tab, type) => !!TYPE_OPTIONS[tab] && TYPE_OPTIONS[tab].includes(type)

/** "2026-12-31" -> { y, m, d } (m is 0-based) or null. Rejects 2026-02-30 and anything that is not a plain date. */
export function parseDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''))
  if (!m) return null
  const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3])
  const t = new Date(y, mo, d)
  if (t.getFullYear() !== y || t.getMonth() !== mo || t.getDate() !== d) return null
  return { y, m: mo, d }
}

/** The local midnight of a calendar day (d may overflow: day 32 is the 1st of next month). */
export const startOfDay = (y, m, d) => new Date(y, m, d, 0, 0, 0, 0)

/** "2026-12-31" for a Date, in the LOCAL calendar (what an <input type="date"> uses). */
export function dayString(date) {
  const p = (n, w = 2) => String(n).padStart(w, '0')
  return `${p(date.getFullYear(), 4)}-${p(date.getMonth() + 1)}-${p(date.getDate())}`
}

/** A custom range is usable when each given end parses and start <= end. Either end alone is fine. */
export function customRangeError(range) {
  const a = range?.start ? parseDay(range.start) : null
  const b = range?.end ? parseDay(range.end) : null
  if ((range?.start && !a) || (range?.end && !b)) return 'invalid'
  if (!range?.start && !range?.end) return 'empty'
  if (a && b && startOfDay(a.y, a.m, a.d) > startOfDay(b.y, b.m, b.d)) return 'order'
  return null
}

/** The range as the wire wants it: { from?, to? } ISO instants. A range that cannot be used gives {} (no date filter). */
export function rangeToQuery(range, now = new Date()) {
  const p = range?.preset
  if (p === '7d' || p === '30d') {
    const back = p === '7d' ? 6 : 29
    return { from: startOfDay(now.getFullYear(), now.getMonth(), now.getDate() - back).toISOString() }
  }
  if (p === 'year') return { from: startOfDay(now.getFullYear(), 0, 1).toISOString() }
  if (p === 'custom') {
    if (customRangeError(range)) return {}
    const a = range.start ? parseDay(range.start) : null
    const b = range.end ? parseDay(range.end) : null
    return {
      ...(a ? { from: startOfDay(a.y, a.m, a.d).toISOString() } : {}),
      ...(b ? { to: startOfDay(b.y, b.m, b.d + 1).toISOString() } : {}),
    }
  }
  return {}
}

/** Is a date filter applied (a custom range counts only when it is usable)? */
export const hasRange = (range) => (range?.preset === 'custom' ? !customRangeError(range) : PRESETS.includes(range?.preset))

/** The query of one list request. Blank values are left out; `sort` is always sent. */
export function queryFor(tab, filters, now = new Date()) {
  const f = filters || defaultFilters()
  const q = { sort: f.sort === 'asc' ? 'asc' : 'desc' }
  if (f.type && f.type !== 'all' && isValidType(tab, f.type)) q.type = f.type
  return { ...q, ...rangeToQuery(f.range, now) }
}

/** A stable string for "this is the same list": the list reloads when it changes. Presets are not tied to the clock. */
export function filterKey(tab, filters) {
  const f = filters || defaultFilters()
  const r = f.range || {}
  return [tab, f.type || 'all', f.sort || 'desc', hasRange(r) ? r.preset : '', r.preset === 'custom' && hasRange(r) ? `${r.start}~${r.end}` : ''].join('|')
}

/** Chips for what is filtered (type, dates). Sort is not a filter. */
export function activeChips(tab, filters) {
  const f = filters || defaultFilters()
  const chips = []
  if (f.type && f.type !== 'all' && isValidType(tab, f.type)) chips.push({ id: 'type', value: f.type })
  if (hasRange(f.range)) chips.push({ id: 'range', value: f.range.preset, start: f.range.start || '', end: f.range.end || '' })
  return chips
}

export const hasActiveFilters = (tab, filters) => activeChips(tab, filters).length > 0

export function removeChip(filters, id) {
  if (id === 'type') return { ...filters, type: 'all' }
  if (id === 'range') return { ...filters, range: { preset: null, start: '', end: '' } }
  return filters
}

/** "Clear filters": type and dates go; the sort stays (it is not a filter). */
export const clearFilters = (filters) => ({ ...filters, type: 'all', range: { preset: null, start: '', end: '' } })
