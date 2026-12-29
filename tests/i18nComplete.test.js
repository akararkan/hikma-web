// Every user-facing string of the Q&A and Explore screens exists in all four languages (en · ar · ckb · kmr), with the same
// placeholders and the right plural forms. Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import * as qna from '../src/lib/qnaStrings.js'
import * as explore from '../src/lib/exploreStrings.js'
import * as nsc from '../src/lib/nscStrings.js'
import { PRIVACY_STRINGS } from '../src/lib/privacyStrings.js'
import { STORY_STRINGS } from '../src/lib/storyStrings.js'

const DRAFT_LANGS = ['ar', 'ckb', 'kmr']
const MODULES = { qna, explore, nsc }
const forms = (v) => (v && typeof v === 'object' ? Object.values(v) : [v])
const holes = (str) => new Set((String(str).match(/\{(\w+)\}/g) || []))
const allHoles = (v) => new Set(forms(v).flatMap(f => [...holes(f)]))

for (const [name, m] of Object.entries(MODULES)) {
  test(`${name}: every English key has an Arabic, Sorani and Kurmanji draft — and nothing extra, nothing empty`, () => {
    for (const lang of DRAFT_LANGS) {
      const missing = Object.keys(m.EN).filter(k => !(k in m.DRAFTS[lang]))
      const extra = Object.keys(m.DRAFTS[lang]).filter(k => !(k in m.EN))
      assert.deepEqual(missing, [], `${lang} is missing ${missing.length} key(s): ${missing.slice(0, 5).join(', ')}`)
      assert.deepEqual(extra, [], `${lang} has keys English does not: ${extra.join(', ')}`)
      for (const [k, v] of Object.entries(m.DRAFTS[lang])) {
        for (const f of forms(v)) assert.ok(typeof f === 'string' && f.trim().length > 0, `${lang}: ${k} has an empty form`)
      }
    }
  })

  test(`${name}: translations keep the placeholders the code passes ({count}, {n}, {who}, …)`, () => {
    for (const lang of DRAFT_LANGS) {
      for (const [k, v] of Object.entries(m.DRAFTS[lang])) {
        const allowed = allHoles(m.EN[k])
        for (const f of forms(v)) {
          for (const h of holes(f)) assert.ok(allowed.has(h), `${lang}: ${k} uses ${h}, English has ${[...allowed].join(' ') || 'none'}`)
        }
        // a form that is not a plural-specific word ("إجابتان") must still carry the value when English does, except one / two / zero forms
        if (!(v && typeof v === 'object')) assert.deepEqual([...holes(v)].sort(), [...allHoles(m.EN[k])].sort(), `${lang}: ${k} must keep all placeholders`)
      }
    }
  })

  test(`${name}: plural tables are tables in every language, Arabic carries one / two / few / many / other`, () => {
    for (const [k, v] of Object.entries(m.EN)) {
      if (!(v && typeof v === 'object')) continue
      assert.ok('other' in v, `${k}: English needs "other"`)
      for (const lang of DRAFT_LANGS) {
        const d = m.DRAFTS[lang][k]
        assert.ok(d && typeof d === 'object' && 'other' in d, `${lang}: ${k} must be a plural table with "other"`)
      }
      for (const cat of ['one', 'two', 'few', 'many', 'other']) assert.ok(cat in m.DRAFTS.ar[k], `ar: ${k} lacks "${cat}"`)
    }
  })

  test(`${name}: no account-type wording (scholar / researcher) in any language`, () => {
    const all = [m.EN, ...Object.values(m.DRAFTS)].flatMap(t => Object.values(t)).flatMap(forms).join(' ')
    assert.ok(!/scholar|researcher|باحث|عالم|زانا|لێکۆڵەر|lêkolîner|zanyar/i.test(all))
  })
}

test('Q&A counts: Arabic uses all six forms, English one / other, "countText" only changes how the number is shown', () => {
  const t = (k, p, l) => qna.tx(k, p, l)
  assert.equal(t('detail.meta.answers', { count: 1 }, 'en'), '1 answer')
  assert.equal(t('detail.meta.answers', { count: 0 }, 'en'), '0 answers')
  assert.equal(t('detail.meta.answers', { count: 1 }, 'ar'), 'إجابة واحدة')
  assert.equal(t('detail.meta.answers', { count: 2 }, 'ar'), 'إجابتان')
  assert.equal(t('detail.meta.answers', { count: 4 }, 'ar'), '4 إجابات')
  assert.equal(t('detail.meta.answers', { count: 11 }, 'ar'), '11 إجابة')
  assert.equal(t('detail.meta.answers', { count: 0 }, 'ar'), '0 إجابة')
  assert.equal(t('answer.replies.view', { count: 2 }, 'ar'), 'عرض ردّين')
  assert.equal(t('answer.replies.view', { count: 1 }, 'en'), 'View 1 reply')
  assert.equal(t('detail.meta.views', { count: 1200, countText: '1.2K' }, 'en'), '1.2K views')
  assert.equal(t('detail.meta.views', { count: 1200, countText: '1.2K' }, 'ckb'), '1.2K بینین')
  assert.equal(t('card.a11y.saves', { count: 1 }, 'kmr'), '1 tomarkirin')
})

test('Q&A text: a name is bidi-isolated, an unknown key returns itself, a missing draft falls back to English', () => {
  assert.ok(qna.tx('toast.saved_to', { name: 'Notes' }, 'ar').includes('⁨Notes⁩'))
  assert.equal(qna.tx('qna.nope', {}, 'en'), 'qna.nope')
  const saved = qna.DRAFTS.ckb['state.open']
  delete qna.DRAFTS.ckb['state.open']
  try { assert.equal(qna.tx('state.open', {}, 'ckb'), 'Open') } finally { qna.DRAFTS.ckb['state.open'] = saved }
  assert.equal(qna.tx('state.open', {}, 'ar'), 'مفتوح')
  assert.equal(qna.tq('state.answered'), 'Answered')      // default UI language is English
})

test('Privacy and story strings stay complete in all four languages (they already were)', () => {
  for (const [name, table] of Object.entries({ PRIVACY_STRINGS, STORY_STRINGS })) {
    for (const lang of DRAFT_LANGS) {
      const missing = Object.keys(table.en).filter(k => !(k in table[lang]))
      assert.deepEqual(missing, [], `${name}.${lang} is missing ${missing.slice(0, 5).join(', ')}`)
    }
  }
})

test('Notifications · Share · Chat: aggregated sentences use the right Arabic plural form for 1, 2, 3–10, 11–99, 100', () => {
  const t = (k, p, l) => nsc.tx(k, p, l)
  assert.equal(t('nt.agg.like.n', { a: 'A', b: 'B', count: 1 }, 'en').replace(/[\u2066-\u2069]/g, ''), 'A, B and 1 other liked your post')
  assert.equal(t('nt.agg.like.n', { a: 'A', b: 'B', count: 5 }, 'en').replace(/[\u2066-\u2069]/g, ''), 'A, B and 5 others liked your post')
  const ar = (n) => t('nt.agg.like.n', { a: 'A', b: 'B', count: n }, 'ar').replace(/[\u2066-\u2069]/g, '')
  assert.match(ar(1), /وشخص آخر/)
  assert.match(ar(2), /وشخصان آخران/)
  assert.match(ar(5), /5 آخرين/)
  assert.match(ar(40), /40 آخر/)
  assert.match(ar(100), /100 آخر/)
  assert.equal(t('ch.new_messages', { count: 2 }, 'ar'), 'رسالتان جديدتان')
  assert.equal(t('sh.send_n', { count: 3 }, 'ar'), 'إرسال إلى 3')
  assert.equal(t('nt.new_pill', { count: 1 }, 'kmr'), '1 agahdariya nû')
  assert.equal(t('nt.nope', {}, 'en'), 'nt.nope')
})

test('Notifications · Share · Chat: no yellow words, no account-type words, no hard-coded left/right in the copy', () => {
  const all = [nsc.EN, ...Object.values(nsc.DRAFTS)].flatMap(t => Object.values(t)).flatMap(forms).join(' ')
  assert.ok(!/\byellow\b|\bleft\b|\bright\b/i.test(all.replace(/right now/gi, '')))
})

test('Notifications · Share · Chat: the Digits setting (Settings → Language) turns counts into Arabic-Indic, names stay as they are', () => {
  assert.equal(nsc.tx('nt.new_pill', { count: 5 }, 'ar', 'arab'), '٥ إشعارات جديدة')
  assert.equal(nsc.tx('nt.new_pill', { count: 5 }, 'ar', 'latn'), '5 إشعارات جديدة')
  assert.equal(nsc.tx('sh.sent_partial', { sent: 2, total: 3 }, 'en', 'arab'), 'Sent to ٢ of ٣')
  assert.ok(nsc.tx('nt.m.mute', { name: 'Ali 12' }, 'en', 'arab').includes('Ali 12'))
  assert.equal(nsc.toArabicIndic('2026-12'), '٢٠٢٦-١٢')
})
