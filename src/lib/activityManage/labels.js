/* Your activity: the small texts that depend on a row or a filter (pure; `t` is activityText). */
import { parseDay, startOfDay } from './filters.js'

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)

export const typeLabel = (type, t) => t(`activity.type${cap(String(type || 'all'))}`)
export const tabLabel = (tab, t) => t(`activity.${tab}`)

/** "1 Dec 2026" for a "2026-12-01" day string, in the person's own calendar. */
export function dayLabel(day, locale) {
  const p = parseDay(day)
  if (!p) return ''
  try { return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(startOfDay(p.y, p.m, p.d)) } catch { return day }
}

/** The label of a dates chip: a preset's name, or "1 Dec 2026 \u2013 20 Dec 2026" ("From ..." / "Until ..." for one end). */
export function rangeLabel(r, t, locale) {
  if (r.value === '7d') return t('activity.last7')
  if (r.value === '30d') return t('activity.last30')
  if (r.value === 'year') return t('activity.thisYear')
  const a = dayLabel(r.start, locale), b = dayLabel(r.end, locale)
  if (a && b) return `${a} \u2013 ${b}`
  if (a) return `${t('activity.from')} ${a}`
  if (b) return `${t('activity.to')} ${b}`
  return t('activity.custom')
}

export const chipLabel = (chip, tab, t, locale) => (chip.id === 'type' ? typeLabel(chip.value, t) : rangeLabel(chip, t, locale))

export const audienceLabel = (a, t) => (a === 'followers' ? t('activity.audienceFollowers') : a === 'only_me' ? t('activity.audienceOnlyMe') : a === 'public' ? t('activity.audiencePublic') : '')

export const kindLabel = (kind, t) => t(`activity.kind${cap(String(kind || 'post'))}`)

/** The one line that says what a row is and where: "Comment on Aso's post", "Liked a comment on Aso's post", "Reel", ... */
export function whereLine(row, t) {
  const name = row.content?.author?.name || ''
  if (row.tab === 'comments') return name ? t(row.kind === 'reply' ? 'activity.replyOn' : 'activity.commentedOn', { name }) : kindLabel(row.kind, t)
  if (row.tab === 'likes') {
    if (row.kind === 'comment') return name ? t('activity.likedComment', { name }) : t('activity.kindComment')
    return name ? `${kindLabel(row.kind, t)} ${t('activity.byName', { name })}` : kindLabel(row.kind, t)
  }
  return kindLabel(row.kind, t)
}
