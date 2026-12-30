// Catalog quality gate on the web's real string modules (docs/WEB_L10N_A11Y.md). The lint itself is the shared
// i18n core (src/lib/i18n/core, generated from the mobile app: `npm run i18n:sync`).
//
//   error  missing key · missing plural form · missing, renamed or extra placeholder · empty string ·
//          bidi override character · Arabic ك ي ى in Sorani · Persian/Kurdish ک ی in Arabic
//   warn   same as English · extended digits (۰-۹) or mixed digit families · stray spaces
//
// KNOWN_GAPS is the debt found when the gate was added (December 2026): messages that exist in English only, so
// Arabic, Sorani and Kurmanji readers see English for them, and a few plural tables that lack forms. The numbers are
// exact — a new gap fails, and closing one fails until the number is lowered — so the debt can only shrink.
// This says the catalogs are WELL-FORMED. It does not say the Arabic, Sorani and Kurmanji are good: they are drafts
// until a native speaker has reviewed them. Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import { flattenCatalog, lintCatalogs, formatFindings, LOCALES, matchLocale } from '../src/lib/i18n/core/index.js'
import { CREATE_STRINGS } from '../src/lib/createStrings.js'
import * as explore from '../src/lib/exploreStrings.js'
import * as mediaLayout from '../src/lib/mediaLayoutStrings.js'
import * as nsc from '../src/lib/nscStrings.js'
import { PRIVACY_STRINGS } from '../src/lib/privacyStrings.js'
import * as qna from '../src/lib/qnaStrings.js'
import { REEL_STRINGS } from '../src/lib/reelStrings.js'
import * as search from '../src/lib/searchStrings.js'
import { STORY_STRINGS } from '../src/lib/storyStrings.js'
import { browserLang, toUiLang, UI_LANGS, isRtlLang } from '../src/lib/uiLang.js'

const table = (t) => Object.fromEntries(Object.entries(t).map(([lang, cat]) => [lang, flattenCatalog(cat)]))
const drafts = (m) => table({ en: m.EN, ...m.DRAFTS })
const SETS = {
  create: table(CREATE_STRINGS), explore: drafts(explore), mediaLayout: drafts(mediaLayout), nsc: drafts(nsc),
  privacy: table(PRIVACY_STRINGS), qna: drafts(qna), reel: table(REEL_STRINGS), search: drafts(search), story: table(STORY_STRINGS),
}
// Kurmanji is a web language that the shared registry does not list yet.
const EXTRA = { pluralCategories: { kmr: ['one', 'other'] }, scripts: { kmr: 'Latn' } }

// set → locale → [missing keys, plural-shape errors]
const KNOWN_GAPS = {
  create: { ar: [46, 0], ckb: [47, 0], kmr: [47, 0] },   // 2026-12-28, English only for now (owner's rule): +1 each cameraSwitch, +4 each arrColumns / arrRows / arrGrid / arrSlides
  mediaLayout: { ar: [34, 0], ckb: [35, 0], kmr: [35, 0] },
  reel: { ar: [63, 16], ckb: [85, 0], kmr: [85, 0] },   // 2026-12-30, English only for now (owner's rule): +1 each tabForYou
  search: { ar: [81, 1], ckb: [83, 1], kmr: [83, 1] },
}
// Reviewed warnings (`set|locale|key`): product words that are the same in Kurmanji on purpose.
const REVIEWED = new Set([
  'create|kmr|createPost', 'create|kmr|createReel', 'create|kmr|jobKindPost', 'create|kmr|jobKindReel',
  'nsc|kmr|sh.card.reel', 'reel|kmr|remix', 'search|kmr|search.tab.reels',
  // NOT reviewed — identical to English and probably just untranslated. Listed so the gate is exact; a Kurmanji
  // reviewer decides, and the entry goes when the string is translated.
  'create|kmr|jobKindHighlight',
])

const kind = (f) => (f.message.startsWith('Missing key') ? 0 : /plural/i.test(f.message) ? 1 : 2)

for (const [name, cats] of Object.entries(SETS)) {
  test(`catalog lint — ${name}: well-formed, and no gap beyond the recorded ones`, () => {
    assert.ok(Object.keys(cats.en).length > 0)
    const found = lintCatalogs(cats, EXTRA)
    const hard = found.filter(f => f.level === 'error' && kind(f) === 2)
    assert.equal(hard.length, 0, `${hard.length} error(s):\n${formatFindings(hard)}`)

    const gaps = {}
    for (const f of found.filter(x => x.level === 'error' && kind(x) < 2)) (gaps[f.locale] ??= [0, 0])[kind(f)] += 1
    assert.deepEqual(gaps, KNOWN_GAPS[name] ?? {},
      `gaps changed — fill new ones, lower KNOWN_GAPS for closed ones:\n${formatFindings(found.filter(x => x.level === 'error'), 12)}`)

    const warnings = found.filter(f => f.level === 'warn' && !REVIEWED.has(`${name}|${f.locale}|${f.key}`))
    assert.equal(warnings.length, 0, `${warnings.length} unreviewed warning(s):\n${formatFindings(warnings)}`)
  })
}

test('the web and the shared registry agree on direction, and on what a browser language means', () => {
  for (const code of ['en', 'ar', 'ckb']) assert.equal(isRtlLang(code), LOCALES[code].dir === 'rtl', code)
  for (const [code, name] of UI_LANGS) if (LOCALES[code]) assert.equal(name, LOCALES[code].nativeName, `${code} is named in its own script`)
  // The ACCOUNT's "KU" is Sorani by definition; a BROWSER that says only "ku" is ambiguous (Kurmanji as often as Sorani).
  assert.equal(toUiLang('KU'), 'ckb')
  const pick = (langs) => {
    const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
    Object.defineProperty(globalThis, 'navigator', { value: { languages: langs, language: langs[0] }, configurable: true })
    try { return browserLang() } finally { if (had) Object.defineProperty(globalThis, 'navigator', had); else delete globalThis.navigator }
  }
  assert.equal(pick(['ku']), 'en')
  assert.equal(pick(['ku', 'ar-IQ']), 'ar')
  assert.equal(pick(['ku-IQ']), 'en')
  assert.equal(pick(['ku-Arab-IQ']), 'ckb')
  assert.equal(pick(['ckb-IQ']), 'ckb')
  assert.equal(pick(['ku-Latn-TR']), 'kmr')
  assert.equal(pick(['kmr']), 'kmr')
  assert.equal(pick(['ar-EG', 'en']), 'ar')
  assert.equal(pick(['fr-FR']), 'en')
  for (const tag of ['ar-IQ', 'ckb', 'ku-Arab', 'en-GB', 'ku', 'ku-IQ']) {
    const shared = matchLocale(tag)
    if (shared) assert.equal(pick([tag]), shared, `${tag}: web and mobile resolve it the same way`)
  }
})
