/* =========================================================
   Chat date text (spec §16.2) — the centred day pill and the floating pill:
   Today · Yesterday · the weekday for the last 6 days · then a full date.
   Localised through Intl (ar · ckb · kmr → ku · en); `digits: 'arab'` asks for
   Arabic-Indic numerals (the owner's decision 22: a user setting, Latin by default).
   Pure: `now` is injectable so tests do not depend on the clock.
   ========================================================= */
import { localDayKey } from './layoutMessages.js'

const INTL = { en: 'en', ar: 'ar', ckb: 'ckb', kmr: 'ku' }
const WORDS = {
  en: { today: 'Today', yesterday: 'Yesterday' },
  ar: { today: 'اليوم', yesterday: 'أمس' },
  ckb: { today: 'ئەمڕۆ', yesterday: 'دوێنێ' },
  kmr: { today: 'Îro', yesterday: 'Duh' },
}

function locale(lang, digits) {
  const base = INTL[lang] || 'en'
  return digits === 'arab' ? `${base}-u-nu-arab` : (digits === 'latn' ? `${base}-u-nu-latn` : base)
}

const DAY = 864e5
const startOfDay = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() }

/** Label for the day pill of a message sent at `epochMs`. */
export function dayPillLabel(epochMs, { lang = 'en', digits = 'latn', now = Date.now() } = {}) {
  if (!Number.isFinite(epochMs)) return ''
  const w = WORDS[lang] || WORDS.en
  const todayStart = startOfDay(now)
  const dayStart = startOfDay(epochMs)
  const diff = Math.round((todayStart - dayStart) / DAY)
  const loc = locale(lang, digits)
  try {
    if (diff === 0) return w.today
    if (diff === 1) return w.yesterday
    if (diff > 1 && diff <= 6) return new Intl.DateTimeFormat(loc, { weekday: 'long' }).format(epochMs)
    const sameYear = new Date(epochMs).getFullYear() === new Date(now).getFullYear()
    return new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) }).format(epochMs)
  } catch { return localDayKey(epochMs) }
}

/** Exact time for the tap-to-reveal (24 h follows the locale). */
export function exactTime(epochMs, { lang = 'en', digits = 'latn' } = {}) {
  if (!Number.isFinite(epochMs)) return ''
  try { return new Intl.DateTimeFormat(locale(lang, digits), { hour: 'numeric', minute: '2-digit' }).format(epochMs) } catch { return '' }
}
