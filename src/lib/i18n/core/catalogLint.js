/* GENERATED — do not edit. Source: nibras-mobile/src/shared/i18n/core/catalogLint.ts
   Regenerate with: npm run i18n:sync   (npm run i18n:check fails when this copy is stale) */
/* =========================================================
   Catalog quality gate (localization brief §3.7). Runs in the test suite on the flattened catalogs.
   Errors fail the build; warnings are listed for review.

     error  a key of the base language is missing            · a plural group lacks a form the language needs
            a placeholder is missing, renamed or extra       · an empty string
            a bidi override character (U+202A–U+202E)
            Arabic ك ي ى inside Sorani text (Sorani writes ک ی)
            Persian/Kurdish ک ی inside Arabic text (Arabic writes ك ي)
     warn   same as the base language (looks untranslated)   · extended digits ۰-۹ or mixed digit families
            leading, trailing or double spaces               · a key the base language does not have

   Catalogs are nested objects; a PLURAL LEAF is an object whose keys are all plural categories and that has
   `other`. `flattenCatalog` turns it into `key_one`, `key_other`, … so one linter serves every catalog shape.
   ========================================================= */
import { LOCALES } from './locales.js'

export const PLURAL_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other']
const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/
const PLACEHOLDER = /\{\{?\s*([\w.]+)\s*\}?\}/g // {{name}} (i18next) and {name} (the web's modules)
const placeholders = (s        )              => new Set([...s.matchAll(PLACEHOLDER)].map((m) => m[1]))

const rawStem = (key        )         => key.replace(PLURAL_SUFFIX, '')
const rawCategory = (key        )                => PLURAL_SUFFIX.exec(key)?.[1] ?? null

// Letters that look alike but are different code points. Sorani uses ی ک; Arabic uses ي ك.
const ARABIC_FORMS_IN_SORANI = /[\u0643\u064A\u0649]/ // ك ي ى
const SORANI_FORMS_IN_ARABIC = /[\u06A9\u06CC]/ // ک ی
const EXTENDED_DIGITS = /[\u06F0-\u06F9]/
const ARABIC_INDIC_DIGITS = /[\u0660-\u0669]/
const OVERRIDES = /[\u202A-\u202E]/

const isPluralLeaf = (v         )                              =>
  !!v && typeof v === 'object' && typeof (v                           ).other === 'string'
  && Object.keys(v          ).every((k) => (PLURAL_CATEGORIES                     ).includes(k))

/** Nested catalog → flat `a.b.c` keys; plural leaves become `a.b.c_one`, `a.b.c_other`, … Non-strings are skipped. */
export function flattenCatalog(obj         , prefix = '', out          = {})          {
  if (!obj || typeof obj !== 'object') return out
  for (const [k, v] of Object.entries(obj                           )) {
    const key = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'string') out[key] = v
    else if (isPluralLeaf(v)) for (const [c, s] of Object.entries(v)) out[`${key}_${c}`] = s
    else if (v && typeof v === 'object') flattenCatalog(v, key, out)
  }
  return out
}

export function lintCatalogs(cats                                   , opts              = {})            {
  const base = opts.base ?? 'en'
  const allow = typeof opts.allowScriptMix === 'function'
    ? opts.allowScriptMix
    : ((key        ) => (opts.allowScriptMix                                   )?.has(key) ?? false)
  const out            = []
  const add = (level                  , locale        , key        , message        )       => {
    out.push({ level, locale, key, message })
  }

  const baseCat = cats[base] ?? {}
  /* A key that merely ENDS in a category word is not a plural form: `composer.too_many` and `reason_other` are
     single messages. A suffix counts only when, across the catalogs, the same stem has `_other` AND at least one
     more category — which every real plural group has (English: one + other). */
  const seen = new Map                     ()
  for (const cat of Object.values(cats)) {
    for (const key of Object.keys(cat)) {
      const c = rawCategory(key)
      if (c) seen.set(rawStem(key), (seen.get(rawStem(key)) ?? new Set        ()).add(c))
    }
  }
  const groupStems = new Set        ()
  for (const [s, have] of seen) if (have.has('other') && have.size > 1) groupStems.add(s)
  const category = (key        )                => (groupStems.has(rawStem(key)) ? rawCategory(key) : null)
  const stem = (key        )         => (category(key) ? rawStem(key) : key)
  const baseStems = new Set(Object.keys(baseCat).map(stem))
  const basePlural = new Set(Object.keys(baseCat).filter((k) => category(k)).map(stem))

  for (const code of Object.keys(cats)) {
    const cat = cats[code]
    const info = (LOCALES                                                            )[code]
    const needs = opts.pluralCategories?.[code] ?? info?.pluralCategories ?? ['one', 'other']
    const script = opts.scripts?.[code] ?? info?.script ?? 'Latn'
    const stems = new Set(Object.keys(cat).map(stem))

    for (const s of baseStems) if (!stems.has(s)) add('error', code, s, 'Missing key (present in the base language)')
    for (const s of stems) if (!baseStems.has(s)) add('warn', code, s, 'Key not present in the base language')

    // Plural completeness: every plural group needs every category this language uses.
    const groups = new Map                     ()
    for (const key of Object.keys(cat)) {
      const c = category(key)
      if (c) groups.set(stem(key), (groups.get(stem(key)) ?? new Set        ()).add(c))
    }
    for (const [s, have] of groups) {
      for (const need of needs) {
        if (!have.has(need)) add('error', code, s, `Missing plural form "${need}" (${code} needs: ${needs.join(', ')})`)
      }
    }
    // A message that is plural in the base language must be plural here too (one fixed string cannot count).
    for (const s of basePlural) if (stems.has(s) && !groups.has(s)) add('error', code, s, 'Plural in the base language but a single string here')

    for (const [key, value] of Object.entries(cat)) {
      if (typeof value !== 'string') continue
      if (value.trim() === '') add('error', code, key, 'Empty string')
      if (value !== value.trim()) add('warn', code, key, 'Leading or trailing space')
      if (/ {2,}/.test(value)) add('warn', code, key, 'Double space')
      if (OVERRIDES.test(value)) add('error', code, key, 'Bidi override character (U+202A to U+202E) is not allowed')

      if (code !== base) {
        // Compare with the same key, or — for a plural form the base language does not have — with its `other`.
        const ref = baseCat[key] ?? baseCat[`${stem(key)}_other`]
        if (ref !== undefined) {
          // Words only: "+{{count}}" and "{{n}}/{{total}}" are the same in every language on purpose.
          if (value === ref && /\p{L}{4,}/u.test(value.replace(PLACEHOLDER, ''))) add('warn', code, key, 'Looks untranslated (same as the base language)')
          const want = placeholders(ref)
          const got = placeholders(value)
          const isPlural = category(key) !== null
          for (const p of want) {
            // A plural form may drop the count ("one like"), but no other placeholder.
            if (!got.has(p) && !(isPlural && (p === 'count' || p === 'n'))) add('error', code, key, `Missing placeholder {{${p}}}`)
          }
          for (const p of got) if (!want.has(p)) add('error', code, key, `Unknown placeholder {{${p}}}`)
        }
      }

      if (!allow(key)) {
        if (code === 'ckb' && ARABIC_FORMS_IN_SORANI.test(value)) add('error', code, key, 'Arabic ك ي ى found in Sorani text. Use ک ی')
        if (code === 'ar' && SORANI_FORMS_IN_ARABIC.test(value)) add('error', code, key, 'Persian or Kurdish ک ی found in Arabic text. Use ك ي')
      }
      if (script === 'Arab' && EXTENDED_DIGITS.test(value)) add('warn', code, key, 'Extended Arabic-Indic digits (۰-۹). Use ٠-٩ or 0-9')
      if (ARABIC_INDIC_DIGITS.test(value) && /[0-9]/.test(value)) add('warn', code, key, 'Mixed digit families in one string')
    }
  }
  return out
}

/** "ckb  notif.title  Missing key …" lines, errors first — for a test failure message. */
export function formatFindings(findings                    , max = 40)         {
  const sorted = [...findings].sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1))
  const lines = sorted.slice(0, max).map((f) => `  ${f.level.padEnd(5)} ${f.locale.padEnd(4)} ${f.key} — ${f.message}`)
  if (sorted.length > max) lines.push(`  … and ${sorted.length - max} more`)
  return lines.join('\n')
}
