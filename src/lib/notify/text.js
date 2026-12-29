/* =========================================================
   Notification text, filters, sections and relative time (spec §3.4, §6).
   Pure: language and clock are injected. The sentences live in lib/nscStrings.js (plural-aware, never concatenated).
   ========================================================= */
import { tx } from '../nscStrings.js'

/** API notification type → aggregation sentence family (null = not aggregated, the server title/body is used). */
const AGG_KIND = {
  POST_REACTED: 'like', PUBLICATION_LIKED: 'like', POST_COMMENT_REACTED: 'like', PUBLICATION_COMMENT_REACTED: 'like', ANSWER_REACTED: 'like',
  POST_COMMENTED: 'comment', PUBLICATION_COMMENTED: 'comment', POST_COMMENT_REPLIED: 'comment', ANSWER_REPLIED: 'comment', QUESTION_ANSWERED: 'comment',
  NEW_FOLLOWER: 'follow',
  STORY_REACTED: 'react', STORY_REPLIED: 'react',
  POST_SHARED: 'share',
}
export const aggKindOf = (type) => AGG_KIND[type] || null

/**
 * "A liked your post" · "A and B liked your post" · "A, B and 5 others liked your post".
 * @param kind  'like' | 'comment' | 'follow' | 'react' | 'share'
 * @param names up to the latest 3 actor names (the row keeps only the latest few — spec §3.4)
 * @param total how many people in all (>= names.length)
 */
export function aggregateText(kind, names, total, lang = 'en') {
  const list = (names || []).filter(Boolean)
  const n = Math.max(Number(total) || list.length, list.length, 1)
  const a = list[0] || ''
  const b = list[1] || ''
  if (n <= 1 || !b) return n <= 1 ? tx(`nt.agg.${kind}.1`, { a }, lang) : tx(`nt.agg.${kind}.n`, { a, b: '…', count: n - 1 }, lang)
  if (n === 2) return tx(`nt.agg.${kind}.2`, { a, b }, lang)
  // follows name ONE actor then count the rest; the others name two
  if (kind === 'follow') return tx('nt.agg.follow.n', { a, count: n - 1 }, lang)
  return tx(`nt.agg.${kind}.n`, { a, b, count: n - 2 }, lang)
}

/* ---------- filter chips (§6.1) over the types this API already sends ---------- */
const FILTER_TYPES = {
  interactions: ['POST_REACTED', 'POST_COMMENTED', 'POST_COMMENT_REPLIED', 'POST_COMMENT_REACTED', 'POST_MENTIONED', 'USER_MENTIONED', 'MESSAGE_MENTION',
    'PUBLICATION_LIKED', 'PUBLICATION_COMMENTED', 'PUBLICATION_COMMENT_REACTED', 'PUBLICATION_CITED', 'STORY_REACTED', 'STORY_REPLIED',
    'QUESTION_ANSWERED', 'ANSWER_REPLIED', 'ANSWER_REACTED'],
  followers: ['NEW_FOLLOWER', 'FOLLOW_REQUEST', 'FOLLOW_REQUEST_APPROVED'],
  shares: ['POST_SHARED'],
  uploads: ['SYSTEM_MESSAGE', 'SOUND_APPROVED', 'POST_NEW', 'STORY_PUBLISHED'],
}
export const FILTER_KEYS = ['all', 'interactions', 'followers', 'shares', 'uploads']
/** Which chip a type belongs to (null → only visible under "All"). */
export function filterOf(type) {
  for (const [k, list] of Object.entries(FILTER_TYPES)) if (list.includes(type)) return k
  return null
}
/** The `type=` list to ask the server for under a chip (undefined = no type filter). */
export const typesForFilter = (key) => FILTER_TYPES[key]

/* ---------- sections: New (unread) · Today · This week · Earlier (§6.1) ---------- */
const DAY = 864e5
export function sectionOf(n, now = Date.now()) {
  if (n.unread) return 'new'
  const t = new Date(n.createdAt).getTime()
  if (!Number.isFinite(t)) return 'earlier'
  const d = new Date(now)
  const startToday = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  if (t >= startToday) return 'today'
  if (t >= startToday - 6 * DAY) return 'week'
  return 'earlier'
}
export const SECTION_ORDER = ['new', 'today', 'week', 'earlier']
/** Newest-first rows → [[sectionKey, rows]] in display order, empty sections dropped. */
export function groupSections(items, now = Date.now()) {
  const map = {}
  for (const n of items) (map[sectionOf(n, now)] ||= []).push(n)
  return SECTION_ORDER.filter(k => map[k]?.length).map(k => [k, map[k]])
}

/* ---------- relative time (§6.2): now, 5m, 3h, 2d, then a date ---------- */
export function relTime(createdAt, { lang = 'en', now = Date.now(), digits = 'latn' } = {}) {
  const t = new Date(createdAt).getTime()
  if (!Number.isFinite(t)) return ''
  const s = Math.max(0, Math.round((now - t) / 1000))
  const unit = { en: ['m', 'h', 'd'], ar: ['د', 'س', 'ي'], ckb: ['خ', 'ک', 'ڕ'], kmr: ['x', 's', 'r'] }[lang] || ['m', 'h', 'd']
  const num = (n) => (digits === 'arab' ? new Intl.NumberFormat('ar-u-nu-arab').format(n) : String(n))
  if (s < 60) return tx('nt.now', {}, lang)
  if (s < 3600) return `${num(Math.floor(s / 60))}${unit[0]}`
  if (s < 86400) return `${num(Math.floor(s / 3600))}${unit[1]}`
  if (s < 7 * 86400) return `${num(Math.floor(s / 86400))}${unit[2]}`
  try { return new Intl.DateTimeFormat({ en: 'en', ar: digits === 'arab' ? 'ar-u-nu-arab' : 'ar', ckb: 'ckb', kmr: 'ku' }[lang] || 'en', { day: 'numeric', month: 'short' }).format(t) } catch { return '' }
}

/** One screen-reader label per row (§6.6): "Aryan and 2 others liked your post, 5m, unread". */
export function rowLabel(text, time, unread, lang = 'en') {
  return tx('nt.a11y.row', { text, time, state: tx(unread ? 'nt.unread' : 'nt.read', {}, lang) }, lang)
}
