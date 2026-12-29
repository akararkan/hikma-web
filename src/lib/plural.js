/* =========================================================
   Plural forms (CLDR) for the four languages the app ships.

   Arabic has SIX categories — zero · one · two · few (3–10) · many (11–99) · other (100+…) — so a single
   "{count} posts" template is wrong for almost every count. Sorani (ckb), Kurmanji (kmr → CLDR `ku`) and English
   have one · other. Intl.PluralRules knows all of them; the hand-written Arabic rule is the fallback for an engine
   without full ICU data, so the choice never silently collapses to English rules.

   A translatable value may be a plain string or a table keyed by category: `{ one, two, few, many, other, zero }`.
   Missing categories fall back to `other`, then to the first value present.
   ========================================================= */

const INTL_LOCALE = { en: 'en', ar: 'ar', ckb: 'ckb', kmr: 'ku' }

/** CLDR's Arabic rule (n is an integer count; fractions are `other`). */
export function arabicCategory(n) {
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) return 'other'
  if (n === 0) return 'zero'
  if (n === 1) return 'one'
  if (n === 2) return 'two'
  const m = n % 100
  if (m >= 3 && m <= 10) return 'few'
  if (m >= 11 && m <= 99) return 'many'
  return 'other'
}

const cache = new Map()
/** CLDR plural category of `n` in `lang` ('en' | 'ar' | 'ckb' | 'kmr'). */
export function pluralCategory(lang, n) {
  const num = Number(n)
  const l = INTL_LOCALE[lang] || 'en'
  try {
    let rules = cache.get(l)
    if (!rules) { rules = new Intl.PluralRules(l); cache.set(l, rules) }
    const cat = rules.select(num)
    // An engine without Arabic data answers with English rules ('one'/'other' only); trust the CLDR rule instead.
    if (l === 'ar' && rules.resolvedOptions().locale !== 'ar' && !String(rules.resolvedOptions().locale).startsWith('ar')) return arabicCategory(num)
    return cat
  } catch {
    if (l === 'ar') return arabicCategory(num)
    return num === 1 ? 'one' : 'other'
  }
}

/** A string, or the plural-table entry for `n`. */
export function pickPlural(value, lang, n) {
  if (value == null || typeof value !== 'object') return value
  const cat = pluralCategory(lang, n)
  return value[cat] ?? value.other ?? Object.values(value)[0]
}
