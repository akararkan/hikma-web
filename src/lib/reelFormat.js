/* =========================================================
   Reels viewer formatting — publish-date labels, counts, spoken labels.

   Spec: Nibras_Reels_Viewer_Prompt.md §4 (dates) and §5.2 (counts). Every function is pure: the clock (`now`), the
   language, the viewer's time zone and the digit style are parameters, so the tests can pin them and the UI passes the
   server-corrected clock (lib/serverClock.js) and the reader's settings.

   · Dates: the server sends `publishedAt` as UTC ISO 8601; we never do time-zone arithmetic by hand — Intl does the
     calendar work in the viewer's zone (DST included). A future instant (wrong device clock) reads "Just now".
   · Counts: TRUNCATED, never rounded up (1,999 → 1.9K, 12,999 → 12K). 0 shows nothing (icon only).
   · Locales without date data on this engine (Sorani / Kurmanji gaps are common) fall back to English month names —
     a verified format, never a raw key.
   ========================================================= */
import { REEL_STRINGS } from './reelStrings.js'
import { pickPlural } from './plural.js'

const INTL_LOCALE = { en: 'en', ar: 'ar', ckb: 'ckb', kmr: 'ku' }

const supportCache = new Map()
/** The Intl locale to use for `lang`, falling back to English when this engine has no data for it. */
export function intlLocale(lang, kind = 'date') {
  const want = INTL_LOCALE[lang] || 'en'
  const key = kind + ':' + want
  if (supportCache.has(key)) return supportCache.get(key)
  let ok
  try {
    const ctor = kind === 'number' ? Intl.NumberFormat : kind === 'relative' ? Intl.RelativeTimeFormat : Intl.DateTimeFormat
    ok = ctor.supportedLocalesOf([want]).length > 0
  } catch { ok = false }
  const out = ok ? want : 'en'
  supportCache.set(key, out)
  return out
}

/** One string from the sheet: the language's value, else English, else the key's English default. Never the raw key. */
export function reelText(key, lang = 'en', vars = {}, n) {
  const table = REEL_STRINGS[lang] || REEL_STRINGS.en
  let v = table[key]
  if (v == null) v = REEL_STRINGS.en[key]
  if (v == null) return ''
  if (typeof v === 'object') {
    const count = n ?? Number(vars.count ?? 0)
    // An explicit `zero` form wins for 0 in every language ("Like" with no number), not only where CLDR has one.
    v = (count === 0 && v.zero != null) ? v.zero : (pickPlural(v, lang in REEL_STRINGS ? lang : 'en', count) ?? '')
  }
  return String(v).replace(/\{(\w+)\}/g, (_, k) => (vars[k] != null ? String(vars[k]) : ''))
}

/** Plain integer/decimal in the reader's digit style. */
export function formatNumber(value, { lang = 'en', digits = 'latn', fraction = 0, grouping = true } = {}) {
  const loc = intlLocale(lang, 'number')
  try {
    return new Intl.NumberFormat(loc, {
      numberingSystem: digits === 'arab' ? 'arab' : 'latn',
      maximumFractionDigits: fraction, minimumFractionDigits: 0, useGrouping: grouping,
    }).format(value)
  } catch {
    return String(value)
  }
}

/* ---------------------------------------------------------
   §5.2 Counts
   --------------------------------------------------------- */

/**
 * Count label for the rail: '' for 0 (icon only), exact under 1,000, one TRUNCATED decimal for 1,000–9,999
 * ("1.2K"), whole thousands for 10,000–999,999 ("12K"), one truncated decimal million from 1,000,000 ("1.2M"),
 * billions likewise ("1.2B" — an extension past the spec's table so 1.5 billion never reads "1500M").
 */
export function formatCount(value, { lang = 'en', digits = 'latn' } = {}) {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n) || n <= 0) return ''
  const num = (v, f) => formatNumber(v, { lang, digits, fraction: f, grouping: false })
  if (n < 1000) return num(n, 0)
  if (n < 10000) return reelText('countK', lang, { n: num(Math.floor(n / 100) / 10, 1) })
  if (n < 1000000) return reelText('countK', lang, { n: num(Math.floor(n / 1000), 0) })
  if (n < 1000000000) return reelText('countM', lang, { n: num(Math.floor(n / 100000) / 10, 1) })
  return reelText('countB', lang, { n: num(Math.floor(n / 100000000) / 10, 1) })
}

/** Spoken label for a rail button: "Like, 12,400 likes" (exact number, never a rounded one). */
export function countA11y(key, value, { lang = 'en', digits = 'latn' } = {}) {
  const n = Math.max(0, Math.floor(Number(value) || 0))
  return reelText(key, lang, { n: formatNumber(n, { lang, digits }) }, n === 0 ? 0 : n)
}

/* ---------------------------------------------------------
   §4 Publish date
   --------------------------------------------------------- */

const MIN = 60 * 1000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

function yearIn(ms, timeZone) {
  try { return Number(new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone }).format(ms)) } catch { return new Date(ms).getFullYear() }
}

/**
 * The short label next to the username (§4.2):
 *   < 1 min (or in the future) → "Just now" · 1–59 min → "12m" · 1–23 h → "5h" · 1–6 d → "3d" · 7–27 d → "2w"
 *   28 d+ in the current year (viewer's zone) → "Dec 12" · earlier years → "Dec 12, 2025".
 */
export function shortDateLabel(iso, { now = Date.now(), lang = 'en', timeZone, digits = 'latn' } = {}) {
  const t = typeof iso === 'number' ? iso : Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const age = now - t
  if (age < MIN) return reelText('justNow', lang)
  const num = (v) => formatNumber(v, { lang, digits, grouping: false })
  const minutes = Math.floor(age / MIN)
  if (minutes < 60) return reelText('unitM', lang, { n: num(minutes) }, minutes)
  const hours = Math.floor(age / HOUR)
  if (hours < 24) return reelText('unitH', lang, { n: num(hours) }, hours)
  const days = Math.floor(age / DAY)
  if (days < 7) return reelText('unitD', lang, { n: num(days) }, days)
  if (days < 28) { const w = Math.floor(days / 7); return reelText('unitW', lang, { n: num(w) }, w) }
  const sameYear = yearIn(t, timeZone) === yearIn(now, timeZone)
  return monthDayLabel(t, { lang, timeZone, digits, withYear: !sameYear })
}

/** "Dec 12" / "Dec 12, 2025" in the reader's language (English month names where the engine lacks the locale). */
export function monthDayLabel(ms, { lang = 'en', timeZone, digits = 'latn', withYear = false } = {}) {
  const loc = intlLocale(lang, 'date')
  const opts = { month: 'short', day: 'numeric', timeZone, numberingSystem: digits === 'arab' ? 'arab' : 'latn' }
  if (withYear) opts.year = 'numeric'
  try { return new Intl.DateTimeFormat(loc, opts).format(ms) } catch { return new Date(ms).toDateString() }
}

/** The device's 12/24-hour preference, read from the browser's own locale (null when unknown). */
export function deviceHourCycle() {
  try { return new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle || null } catch { return null }
}

/** The full date on tap / in Details (§4.3): "Published Saturday, December 12, 2026 at 9:41 PM", locale's long form. */
export function fullDateLabel(iso, { lang = 'en', timeZone, digits = 'latn', hourCycle = deviceHourCycle(), prefix = true } = {}) {
  const t = typeof iso === 'number' ? iso : Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const loc = intlLocale(lang, 'date')
  const opts = {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
    timeZone, numberingSystem: digits === 'arab' ? 'arab' : 'latn',
  }
  if (hourCycle) opts.hourCycle = hourCycle
  let date
  try { date = new Intl.DateTimeFormat(loc, opts).format(t) } catch { date = new Date(t).toString() }
  return prefix ? reelText('published', lang, { date }) : date
}

/** Spoken relative age for screen readers ("3 days ago"), via Intl.RelativeTimeFormat. Future → "now". */
export function spokenAge(iso, { now = Date.now(), lang = 'en' } = {}) {
  const t = typeof iso === 'number' ? iso : Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const age = Math.max(0, now - t)
  const loc = intlLocale(lang, 'relative')
  let rtf
  try { rtf = new Intl.RelativeTimeFormat(loc, { numeric: 'auto' }) } catch { return '' }
  if (age < MIN) return rtf.format(0, 'second')
  if (age < HOUR) return rtf.format(-Math.floor(age / MIN), 'minute')
  if (age < DAY) return rtf.format(-Math.floor(age / HOUR), 'hour')
  if (age < 7 * DAY) return rtf.format(-Math.floor(age / DAY), 'day')
  if (age < 28 * DAY) return rtf.format(-Math.floor(age / (7 * DAY)), 'week')
  if (age < 365 * DAY) return rtf.format(-Math.floor(age / (30 * DAY)), 'month')
  return rtf.format(-Math.floor(age / (365 * DAY)), 'year')
}

/** The publish instant a reel item carries: `publishedAt` (new contract), else the legacy `createdAt`. */
export function publishedAtOf(reel) {
  return reel?.publishedAt || reel?._reel?.publishedAt || reel?.createdAt || null
}

const ERROR_ALIASES = { SHARE_TARGET_INVALID: 'SHARE_TOO_MANY_TARGETS', COMMENT_EMPTY: 'COMMENT_TOO_LONG', NOT_COMMENT_AUTHOR: 'NOT_REEL_OWNER', PERMISSION_INVALID: 'INVALID', COVER_INVALID: 'INVALID', CURSOR_INVALID: 'INVALID' }

/** The reader-language sentence for a reels API error code (REELS_VIEWER.md §5), or `fallback` when the code is unknown. */
export function reelErrorText(err, lang = 'en', fallback = '') {
  const code = typeof err === 'string' ? err : err?.code
  if (!code) return fallback
  const key = 'err_' + (ERROR_ALIASES[code] || code)
  return reelText(key, lang) || fallback
}
