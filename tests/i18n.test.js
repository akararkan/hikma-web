// Plural rules + UI language. Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import { pluralCategory, arabicCategory, pickPlural } from '../src/lib/plural.js'
import { toUiLang, isRtlLang, getUiLangPref, uiLang, setProfileLanguage } from '../src/lib/uiLang.js'
import { ts } from '../src/lib/searchStrings.js'
import { chatText } from '../src/lib/chatMedia.js'

test('Arabic: all six CLDR categories, from Intl and from the fallback rule alike', () => {
  const cases = { 0: 'zero', 1: 'one', 2: 'two', 3: 'few', 10: 'few', 11: 'many', 99: 'many', 100: 'other', 101: 'other', 102: 'other', 103: 'few', 111: 'many' }
  for (const [n, cat] of Object.entries(cases)) {
    assert.equal(pluralCategory('ar', Number(n)), cat, `ar ${n}`)
    assert.equal(arabicCategory(Number(n)), cat, `fallback ${n}`)
  }
})

test('Sorani, Kurmanji and English: one / other', () => {
  for (const l of ['en', 'ckb', 'kmr']) {
    assert.equal(pluralCategory(l, 1), 'one')
    assert.equal(pluralCategory(l, 0), 'other')
    assert.equal(pluralCategory(l, 5), 'other')
  }
})

test('pickPlural: strings pass through; missing categories fall back to other', () => {
  assert.equal(pickPlural('x', 'ar', 3), 'x')
  assert.equal(pickPlural({ few: 'f', other: 'o' }, 'ar', 2), 'o')
  assert.equal(pickPlural({ few: 'f', other: 'o' }, 'ar', 4), 'f')
})

test('search strings use the Arabic plural tables', () => {
  assert.equal(ts('tag.page.posts', { count: 1 }, 'ar'), 'منشور واحد')
  assert.equal(ts('tag.page.posts', { count: 2 }, 'ar'), 'منشوران')
  assert.equal(ts('tag.page.posts', { count: 5 }, 'ar'), '5 منشورات')
  assert.equal(ts('tag.page.posts', { count: 25 }, 'ar'), '25 منشورًا')
  assert.equal(ts('tag.page.posts', { count: 300, countText: '300' }, 'ar'), '300 منشور')
  assert.equal(ts('search.suggest.posts_count', { count: 1 }, 'en'), '1 post')
  assert.equal(ts('search.suggest.posts_count', { count: 4 }, 'en'), '4 posts')
})

test('chat copy uses the Arabic plural tables; English one/other', () => {
  assert.equal(chatText('chat.upload.too_many', { n: 10 }, 'ar'), 'يمكنك إرسال حتى 10 مرفقات دفعة واحدة.')
  assert.equal(chatText('chat.voice.too_long', { n: 15 }, 'ar'), 'التسجيل أطول من 15 دقيقة.')
  assert.equal(chatText('chat.voice.too_long', { n: 2 }, 'ar'), 'التسجيل أطول من دقيقتين.')
  assert.equal(chatText('chat.upload.too_many', { n: 1 }, 'en'), 'You can send only 1 attachment at once.')
  assert.equal(chatText('chat.upload.too_many', { n: 10 }, 'kmr'), 'Tu dikarî heta 10 pêvekan bi carekê bişînî.')
})

test('UI language: tags map to the four codes; ar and ckb are RTL', () => {
  assert.equal(toUiLang('ar-IQ'), 'ar')
  assert.equal(toUiLang('KU'), 'ckb')                 // the profile's "KU" is Sorani
  assert.equal(toUiLang('ckb-IR'), 'ckb')
  assert.equal(toUiLang('ku-Latn'), 'kmr')
  assert.equal(toUiLang('kmr'), 'kmr')
  assert.equal(toUiLang('EN'), 'en')
  assert.equal(toUiLang('fr'), null)
  assert.equal(isRtlLang('ar'), true); assert.equal(isRtlLang('ckb'), true)
  assert.equal(isRtlLang('kmr'), false); assert.equal(isRtlLang('en'), false)
})

test('UI language: nothing saved = the unchanged English layout, whatever the profile says', () => {
  assert.equal(getUiLangPref(), '')                   // no localStorage in node → nothing saved
  setProfileLanguage('AR')
  assert.equal(uiLang(), 'en')                        // "auto" is opt-in; the default never flips the layout
  setProfileLanguage(null)
  assert.equal(uiLang(), 'en')
})
