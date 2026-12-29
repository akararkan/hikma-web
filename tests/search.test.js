// Pure-helper tests for the tag & search client work. Run: `node --test tests/`
// (no test runner is installed in this project; node:test is built in.)
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { setImmediate } from 'node:timers'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  foldHash, segmentText, extractTagKeys, tagHref, activeHashQuery, insertTagAt, appendTag,
  segmentHighlights, captionRanges, HIGHLIGHT_TOKENS, hueOf, isYellowish, matchedKeys, formatCount, isolate,
  parseSearchParams, buildSearchParams, cleanQuery, v2Params, contentHref, visibleTabs,
  createFeedbackBatcher, mergeRecent, MAX_QUERY_CHARS,
} from '../src/lib/searchText.js'
import { ts, EN, DRAFTS } from '../src/lib/searchStrings.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const texts = (segs) => segs.map(s => `${s.kind}:${s.text}`)

/* ---------------------------------------------------------------- hashtags */

test('hashtags: the same grammar as the backend — Arabic, Sorani and Kurmanji tags are found (the old #\\w+ found none)', () => {
  assert.deepEqual(texts(segmentText('مرحبا #الزراعة اليوم')), ['text:مرحبا ', 'tag:#الزراعة', 'text: اليوم'])
  assert.deepEqual(texts(segmentText('#ڕەوشت و #ڤیدیۆ')), ['tag:#ڕەوشت', 'text: و ', 'tag:#ڤیدیۆ'])
  assert.deepEqual(texts(segmentText('Sîbê #çand #şêx')), ['text:Sîbê ', 'tag:#çand', 'text: ', 'tag:#şêx'])
  assert.equal(segmentText('#olive_oil_2026')[0].key, 'olive_oil_2026')
})

test('hashtags: concatenating the segments gives the input back exactly', () => {
  const s = 'a #b c  @sara.k, #ç\n#ڕ end'
  assert.equal(segmentText(s).map(x => x.text).join(''), s)
  assert.deepEqual(segmentText(''), [])
  assert.deepEqual(segmentText(null), [])
})

test('hashtags: ZWNJ is part of the tag; a tag ends at punctuation or whitespace', () => {
  const [seg] = segmentText('#می‌خوام!')
  assert.equal(seg.kind, 'tag')
  assert.equal(seg.text, '#می‌خوام')
  assert.deepEqual(texts(segmentText('#a,#b')), ['tag:#a', 'text:,', 'tag:#b'])
})

test('hashtags: not glued to a word, an ampersand or a URL path/fragment', () => {
  for (const s of ['a#b', 'x&#39;', 'https://x.com/a#section', 'path/#frag', 'ك#ب']) {
    assert.equal(segmentText(s).some(x => x.kind === 'tag'), false, s)
  }
  assert.equal(segmentText('(#ok)')[1].kind, 'tag')
})

test('hashtags: full-width and small hash signs are folded one-for-one (indices stay valid)', () => {
  assert.equal(foldHash('＃a ﹟b'), '#a #b')
  assert.equal(foldHash('＃a').length, 2)
  const segs = segmentText('＃الزراعة ﹟olive')
  assert.deepEqual(segs.filter(s => s.kind === 'tag').map(s => s.text), ['＃الزراعة', '﹟olive'])
  assert.equal(segs.map(s => s.text).join(''), '＃الزراعة ﹟olive')
})

test('hashtags: mentions; a hashtag inside a mention is not double counted', () => {
  assert.deepEqual(texts(segmentText('hi @sara.k and @م_ك')), ['text:hi ', 'mention:@sara.k', 'text: and ', 'mention:@م_ك'])
  assert.equal(segmentText('a@b').some(x => x.kind === 'mention'), false)
})

test('extractTagKeys: de-duplicates ignoring ZWNJ and case, keeps order, caps at 30', () => {
  assert.deepEqual(extractTagKeys('#Olive #olive #می‌خوام #میخوام #Zeta'), ['Olive', 'می‌خوام', 'Zeta'])
  const many = Array.from({ length: 40 }, (_, i) => `#t${i}`).join(' ')
  assert.equal(extractTagKeys(many).length, 30)
  assert.equal(extractTagKeys(many, 5).length, 5)
})

test('tagHref: any spelling goes through; a leading hash (any variant) is stripped; the key is URL-encoded', () => {
  assert.equal(tagHref('#olive'), '/tags/olive')
  assert.equal(tagHref('＃olive'), '/tags/olive')
  assert.equal(tagHref('الزراعة'), '/tags/' + encodeURIComponent('الزراعة'))
  assert.equal(tagHref('a/b'), '/tags/a%2Fb')
})

/* ------------------------------------------------------------ composer "#" */

test('activeHashQuery: finds the #word at the caret, in any script; null elsewhere', () => {
  assert.deepEqual(activeHashQuery('hello #ol', 9), { start: 6, end: 9, query: 'ol' })
  assert.deepEqual(activeHashQuery('hello #', 7), { start: 6, end: 7, query: '' })
  assert.deepEqual(activeHashQuery('مرحبا #زرا', 10), { start: 6, end: 10, query: 'زرا' })
  assert.deepEqual(activeHashQuery('#a #bcd', 5), { start: 3, end: 7, query: 'b' })      // caret mid-token: query is up to the caret
  assert.equal(activeHashQuery('hello world', 5), null)
  assert.equal(activeHashQuery('a#b', 3), null)                                           // glued to a word: not a tag
  assert.equal(activeHashQuery('#a b', 4), null)                                          // caret after a space
  assert.equal(activeHashQuery('', 0), null)
})

test('insertTagAt / appendTag: replace the token, keep one space, move the caret; never duplicate', () => {
  const r = activeHashQuery('hello #ol', 9)
  assert.deepEqual(insertTagAt('hello #ol', r, 'olive'), { value: 'hello #olive ', caret: 13 })
  const mid = activeHashQuery('a #ol tail', 5)
  assert.deepEqual(insertTagAt('a #ol tail', mid, '#olive'), { value: 'a #olive tail', caret: 8 })
  assert.equal(appendTag('nice day', 'olive'), 'nice day #olive')
  assert.equal(appendTag('nice day #olive', 'Olive'), 'nice day #olive')
  assert.equal(appendTag('نص #می‌خوام', 'میخوام'), 'نص #می‌خوام')
  assert.equal(appendTag('trailing ', 'x'), 'trailing #x')
  assert.equal(appendTag('x', ''), 'x')
})

/* -------------------------------------------------------------- highlights */

test('segmentHighlights: server ranges are UTF-16 [start,end) of the caption', () => {
  assert.deepEqual(segmentHighlights('hello world', [[0, 5]]), [{ text: 'hello', hit: true }, { text: ' world', hit: false }])
  assert.deepEqual(segmentHighlights('hello world', [[6, 11]]), [{ text: 'hello ', hit: false }, { text: 'world', hit: true }])
  assert.deepEqual(segmentHighlights('hello', []), [{ text: 'hello', hit: false }])
  assert.deepEqual(segmentHighlights('hello', null), [{ text: 'hello', hit: false }])
  assert.deepEqual(segmentHighlights('', [[0, 1]]), [])
})

test('segmentHighlights: clamps, drops invalid, merges overlapping and touching ranges', () => {
  assert.deepEqual(segmentHighlights('abcdef', [[4, 99], [-5, 2]]).map(s => [s.text, s.hit]), [['ab', true], ['cd', false], ['ef', true]])
  assert.deepEqual(segmentHighlights('abcdef', [[3, 3], [5, 2], ['x', 1], null, [1]]), [{ text: 'abcdef', hit: false }])
  assert.deepEqual(segmentHighlights('abcdef', [[1, 3], [2, 5], [5, 6]]).map(s => [s.text, s.hit]), [['a', false], ['bcdef', true]])
  assert.equal(segmentHighlights('abcdef', [[1, 3], [2, 5], [5, 6]]).map(s => s.text).join(''), 'abcdef')
})

test('segmentHighlights: never splits a surrogate pair', () => {
  const s = 'a😀b'                                    // 😀 = 2 UTF-16 units at 1..3
  assert.deepEqual(segmentHighlights(s, [[2, 3]]).map(x => [x.text, x.hit]), [['a', false], ['😀', true], ['b', false]])
  assert.deepEqual(segmentHighlights(s, [[1, 2]]).map(x => [x.text, x.hit]), [['a', false], ['😀', true], ['b', false]])
})

test('segmentHighlights: Arabic / Kurdish / mixed-script captions index correctly', () => {
  const ar = 'زراعة الزيتون في كوردستان olive'
  const i = ar.indexOf('الزيتون')
  assert.equal(segmentHighlights(ar, [[i, i + 7]]).find(x => x.hit).text, 'الزيتون')
  const mixed = 'برنامج Photography الجديد'
  const j = mixed.indexOf('Photography')
  assert.equal(segmentHighlights(mixed, [[j, j + 11]]).find(x => x.hit).text, 'Photography')
  const kmr = 'Çandiya me û şîrovekirin'
  assert.equal(segmentHighlights(kmr, [[0, 7]]).find(x => x.hit).text, 'Çandiya')
})

test('captionRanges: only the caption field, flattened', () => {
  assert.deepEqual(captionRanges([{ field: 'caption', ranges: [[0, 2]] }, { field: 'tags', ranges: [[5, 6]] }, { field: 'caption', ranges: [[7, 9]] }]), [[0, 2], [7, 9]])
  assert.deepEqual(captionRanges(null), [])
})

test('matchedKeys: layers → i18n keys, de-duplicated, unknown layers dropped', () => {
  assert.deepEqual(matchedKeys(['caption', 'tags', 'ocr', 'speech', 'caption', 'wat']), ['search.matched.caption', 'search.matched.tags', 'search.matched.ocr', 'search.matched.speech'])
  assert.deepEqual(matchedKeys(null), [])
  for (const k of matchedKeys(['alt', 'place', 'caption', 'tags', 'ocr', 'speech'])) assert.ok(EN[k], `${k} has an English string`)
})

/* ------------------------------------------------------------ brand: no yellow */

test('brand rule: the highlight tokens have no yellow/amber hue', () => {
  for (const c of Object.values(HIGHLIGHT_TOKENS)) {
    assert.equal(isYellowish(c), false, c)
    const h = hueOf(c)
    assert.ok(h != null && h > 180 && h < 260, `${c} should sit in the blue family, got hue ${h}`)
  }
  assert.equal(isYellowish('#fff59d'), true)                // the rich-text <mark> yellow the brief forbids here
  assert.equal(isYellowish('rgb(255, 235, 59)'), true)
  assert.equal(isYellowish('#002147'), false)
  assert.equal(hueOf('#808080'), null)
})

test('brand rule: search.css declares the same tokens and contains no yellow/amber colour literal', () => {
  const css = fs.readFileSync(path.join(here, '../src/styles/search.css'), 'utf8')
  assert.ok(css.includes(`--search-highlight: ${HIGHLIGHT_TOKENS.light}`), 'light token matches')
  assert.ok(css.includes(`--search-highlight: ${HIGHLIGHT_TOKENS.dark}`), 'dark token matches')
  assert.match(css, /mark\.sr-hl/, 'the global <mark> default is overridden')
  const literals = css.replace(/\/\*[\s\S]*?\*\//g, '').match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) || []
  assert.ok(literals.length >= 5, 'the two highlight tints (light, dark) and their inks are literals here')
  for (const lit of literals) {
    const hex = /^#[0-9a-f]{3}$|^#[0-9a-f]{6}$/i.test(lit) ? lit : lit.startsWith('#') ? lit.slice(0, 7) : lit
    assert.equal(isYellowish(hex), false, `yellow-ish colour in search.css: ${lit}`)
  }
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '')            // comments may SAY "yellow" (the rule is written down there)
  assert.doesNotMatch(code, /\b(yellow|gold|amber|orange|khaki)\b/i, 'no yellow colour keywords')
  /* The search page, tag page and search box moved from this sheet to Tailwind theme classes (docs/web/PORT_GUIDE.md).
     The brand rule follows them: their new home has no colour literal at all, and no yellow keyword. */
  for (const f of ['styles/nibras/explore.css', 'components/search/SearchBits.jsx', 'components/search/SearchBox.jsx',
    'components/search/PeopleCards.jsx', 'pages/SearchPage.jsx', 'pages/TagPage.jsx']) {
    const src = fs.readFileSync(path.join(here, '../src', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    assert.deepEqual(src.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/g) || [], [], `colour literal in ${f}`)
    assert.doesNotMatch(src, /\b(yellow|gold|amber|orange|khaki)\b/i, `yellow colour keyword in ${f}`)
    assert.match(fs.readFileSync(path.join(here, '../src/components/search/SearchBits.jsx'), 'utf8'), /<mark key=\{i\} className="sr-hl">/, 'matches are still drawn with mark.sr-hl')
  }
})

/* ------------------------------------------------------------------ counts */

test('formatCount: compact per locale with Latin digits; small numbers are plain', () => {
  assert.equal(formatCount(0), '0')
  assert.equal(formatCount(999), '999')
  assert.equal(formatCount(12400), '12.4K')
  assert.equal(formatCount(1500000, 'en'), '1.5M')
  assert.match(formatCount(12400, 'ar'), /^[0-9.,]+/)                       // Latin digits even in Arabic
  assert.match(formatCount(12400, 'ckb'), /^[0-9.,]+/)
  assert.match(formatCount(12400, 'kmr'), /^[0-9.,]+/)
  assert.equal(formatCount('x'), '0')
  assert.equal(formatCount(NaN), '0')
})

/* --------------------------------------------------------------- URL state */

test('parseSearchParams: validates every field; unknown values fall back to defaults', () => {
  const s = parseSearchParams(new URLSearchParams('q=olive&type=reels&time=7d&language=ckb&sort=newest'))
  assert.deepEqual(s, { q: 'olive', type: 'reels', time: '7d', language: 'ckb', sort: 'newest' })
  const bad = parseSearchParams(new URLSearchParams('q=x&type=evil&time=1y&language=xx&sort=random'))
  assert.deepEqual(bad, { q: 'x', type: 'all', time: 'any', language: 'any', sort: 'relevance' })
  assert.equal(parseSearchParams(new URLSearchParams('type=questions')).type, 'questions')       // the classic tabs round-trip too
  assert.deepEqual(parseSearchParams({ q: ' a  b ' }), { q: 'a b', type: 'all', time: 'any', language: 'any', sort: 'relevance' })
})

test('buildSearchParams: omits defaults and round-trips', () => {
  assert.equal(buildSearchParams({ q: 'olive' }).toString(), 'q=olive')
  assert.equal(buildSearchParams({ q: '' }).toString(), '')
  const state = { q: 'الزيتون', type: 'posts', time: '24h', language: 'ar', sort: 'most_liked' }
  assert.deepEqual(parseSearchParams(buildSearchParams(state)), state)
  assert.deepEqual(parseSearchParams(buildSearchParams({ q: 'a&b=c' })), { q: 'a&b=c', type: 'all', time: 'any', language: 'any', sort: 'relevance' })
})

test('cleanQuery: trims, collapses, strips control characters, caps at 100 without splitting a surrogate', () => {
  assert.equal(cleanQuery('  a \t\n b\u0000c '), 'a b c')
  assert.equal(cleanQuery(null), '')
  assert.equal(cleanQuery('x'.repeat(250)).length, MAX_QUERY_CHARS)
  const emoji = '😀'.repeat(60)                               // 120 UTF-16 units
  const cut = cleanQuery(emoji)
  assert.ok(cut.length <= MAX_QUERY_CHARS)
  assert.equal([...cut].every(c => c === '😀'), true)         // no lone surrogate left over
})

test('v2Params: defaults omitted; classic tabs are not v2 types', () => {
  assert.deepEqual(v2Params({ q: 'a', type: 'all', time: 'any', language: 'any', sort: 'relevance' }), { q: 'a', type: undefined, time: undefined, language: undefined, sort: undefined })
  assert.deepEqual(v2Params({ q: 'a', type: 'people', time: '7d', language: 'ar', sort: 'newest' }), { q: 'a', type: 'people', time: '7d', language: 'ar', sort: 'newest' })
  assert.equal(v2Params({ q: 'a', type: 'sounds' }).type, undefined)
})

test('contentHref + visibleTabs', () => {
  assert.equal(contentHref({ contentType: 'REEL', id: 'r1' }), '/reels/r1')
  assert.equal(contentHref({ contentType: 'POST', id: 'p1' }), '/posts/p1')
  const res = { sections: [{ type: 'TAG_CARD', tag: {} }, { type: 'CONTENT', items: [{ contentType: 'REEL' }] }, { type: 'PEOPLE', people: [{}] }] }
  assert.deepEqual(visibleTabs(res, 'all'), ['all', 'reels', 'people', 'tags'])
  assert.deepEqual(visibleTabs({ sections: [] }, 'posts'), ['all', 'posts'])
  assert.deepEqual(visibleTabs(null), ['all'])
})

test('mergeRecent: newest first, case/space-insensitive de-dup, capped', () => {
  assert.deepEqual(mergeRecent([{ query: 'Olive' }, { query: 'tea' }], ['olive ', 'new']), ['olive', 'new', 'tea'].map(x => x))
  assert.equal(mergeRecent(Array.from({ length: 30 }, (_, i) => ({ query: `q${i}` })), [], 12).length, 12)
  assert.deepEqual(mergeRecent(null, null), [])
})

/* ------------------------------------------------------- feedback batching */

const settle = () => new Promise(r => setImmediate(r))   // let every pending microtask (an in-flight send) finish

function harness(opts = {}) {
  const sent = []
  let t = 0
  const timers = []
  let behaviour = opts.behaviour || (async () => {})
  const b = createFeedbackBatcher({
    send: async (events, o) => { sent.push({ events, beacon: !!o?.beacon }); return behaviour(events, o, sent.length) },
    now: () => t,
    setTimer: (fn, ms) => { timers.push({ fn, at: t + ms }); return timers.length },
    clearTimer: () => {},
    ...opts.config,
  })
  return {
    b, sent,
    advance: async (ms) => { await settle(); t += ms; for (const x of timers.splice(0)) { if (x.at <= t) await x.fn(); else timers.push(x) } await settle() },
    setBehaviour: (f) => { behaviour = f },
    clock: () => t,
  }
}
const ev = (over = {}) => ({ queryId: '7', contentType: 'POST', contentId: 'c1', position: 0, event: 'IMPRESSION', ...over })

test('feedback batcher: an impression counts once per (query, item); other events always queue', async () => {
  const h = harness()
  assert.equal(h.b.push(ev()), true)
  assert.equal(h.b.push(ev()), false)                         // scrolling back must not re-count
  assert.equal(h.b.push(ev({ queryId: '8' })), true)          // a new query counts again
  assert.equal(h.b.push(ev({ event: 'CLICK' })), true)
  assert.equal(h.b.push(ev({ event: 'CLICK' })), true)
  assert.equal(h.b.size(), 4)
  h.b.dispose()
})

test('feedback batcher: validates and normalises events', async () => {
  const h = harness()
  assert.equal(h.b.push(null), false)
  assert.equal(h.b.push({ contentId: 'x', event: 'CLICK' }), false)          // no queryId
  assert.equal(h.b.push({ queryId: '1', event: 'CLICK' }), false)            // no contentId
  h.b.push({ queryId: 1, contentType: 'WHATEVER', contentId: 9, position: -3, event: 'CLICK', dwellMs: 1234.6 })
  await h.b.flush()
  assert.deepEqual(h.sent[0].events, [{ queryId: '1', contentType: 'POST', contentId: '9', position: 0, event: 'CLICK', dwellMs: 1235 }])
})

test('feedback batcher: flushes on size and on the timer, at most 100 per call', async () => {
  const h = harness({ config: { maxBatch: 3, flushMs: 1000 } })
  for (let i = 0; i < 3; i++) h.b.push(ev({ contentId: `c${i}` }))
  await settle()
  assert.equal(h.sent.length, 1)
  assert.equal(h.sent[0].events.length, 3)
  h.b.push(ev({ contentId: 'late' }))
  assert.equal(h.sent.length, 1)
  await h.advance(1000)
  assert.equal(h.sent.length, 2)
  const big = harness({ config: { maxBatch: 500, maxQueue: 500 } })
  for (let i = 0; i < 250; i++) big.b.push(ev({ contentId: `c${i}` }))
  await big.b.flush()
  assert.equal(big.sent[0].events.length, 100)
})

test('feedback batcher: a 429 pauses sends for retryAfter, keeps clicks, sheds impressions when full', async () => {
  const h = harness({ config: { maxBatch: 50, maxQueue: 5, flushMs: 100 } })
  h.setBehaviour(async () => { const e = new Error('slow down'); e.status = 429; e.retryAfterSeconds = 30; throw e })
  h.b.push(ev({ contentId: 'a' }))
  await h.b.flush()
  assert.equal(h.sent.length, 1)
  assert.ok(h.b.pausedFor() > 29000)
  for (let i = 0; i < 8; i++) h.b.push(ev({ contentId: `i${i}` }))
  h.b.push(ev({ contentId: 'k1', event: 'CLICK' }))
  h.b.push(ev({ contentId: 'k2', event: 'CLICK' }))
  assert.ok(h.b.size() <= 5)
  await h.b.flush()
  assert.equal(h.sent.length, 1, 'no send while paused')
  h.setBehaviour(async () => {})
  await h.advance(31000)
  await h.advance(100)
  assert.ok(h.sent.length >= 2)
  const flat = h.sent.slice(1).flatMap(s => s.events)
  assert.ok(flat.some(e => e.contentId === 'k1') && flat.some(e => e.contentId === 'k2'), 'clicks survive')
})

test('feedback batcher: a plain failure is retried once, then dropped; never throws', async () => {
  const h = harness()
  h.setBehaviour(async () => { throw new Error('network') })
  h.b.push(ev({ event: 'CLICK' }))
  await h.b.flush()                                         // fails → re-queued once
  assert.equal(h.b.size(), 1)
  await h.b.flush()                                         // fails again → dropped
  assert.equal(h.b.size(), 0)
  assert.equal(h.sent.length, 2)
})

test('feedback batcher: beacon flush ignores the pause (the page is going away) and marks the send', async () => {
  const h = harness()
  h.setBehaviour(async (_e, o) => { if (!o?.beacon) { const e = new Error('x'); e.status = 429; throw e } })
  h.b.push(ev({ event: 'CLICK' }))
  await h.b.flush()
  assert.ok(h.b.pausedFor() > 0)
  await h.b.flush({ beacon: true })
  assert.equal(h.sent.at(-1).beacon, true)
  assert.equal(h.b.size(), 0)
})

/* ----------------------------------------------------------------- strings */

test('strings: every Arabic/Sorani/Kurmanji draft key exists in English (no orphan keys)', () => {
  for (const [lang, table] of Object.entries(DRAFTS)) for (const k of Object.keys(table)) assert.ok(k in EN, `${lang}:${k} has no English source`)
})

test('strings: a key without a draft falls back to English, never to the key; unknown keys return the key', () => {
  assert.equal(ts('search.filter.sort', {}, 'ckb'), EN['search.filter.sort'])
  assert.equal(ts('search.nope', {}, 'ar'), 'search.nope')
  assert.equal(ts('search.tab.top', {}, 'ar'), DRAFTS.ar['search.tab.top'])
})

test('strings: placeholders are filled and isolated for bidi; count/max are plain digits; countText shows 12.4K', () => {
  const s = ts('search.showing_for', { query: 'photography' }, 'ar')
  assert.ok(s.includes(isolate('photography')))
  assert.equal(ts('tags.count', { count: 3, max: 30 }, 'en'), '3 of 30 tags')
  assert.equal(ts('tag.page.posts', { count: 12400, countText: '12.4K' }, 'en'), '12.4K posts')
  assert.equal(ts('tag.page.posts', { count: 1 }, 'en'), '1 post')
  assert.equal(ts('tag.page.posts', { count: 5 }, 'ar'), '5 منشورات')   // Arabic few-form (3–10); see tests/i18n.test.js
  assert.equal(ts('search.showing_for', {}, 'en'), 'Showing results for {query}')   // a missing param stays visible, not "undefined"
})

test('strings: the drafts match the backend strings sheet (when the backend repo is next door)', { skip: !fs.existsSync(path.join(here, '../../nibras-backend/docs/search/TAG_SEARCH.md')) && 'backend docs not present' }, () => {
  const md = fs.readFileSync(path.join(here, '../../nibras-backend/docs/search/TAG_SEARCH.md'), 'utf8')
  const rows = md.split('\n').filter(l => /^\| `[\w.]+`/.test(l)).map(l => l.split('|').map(c => c.trim()).filter(Boolean))
  let checked = 0
  for (const [rawKey, en, ar, ckb, kmr] of rows) {
    const key = rawKey.replace(/`/g, '')
    if (!(key in EN) || typeof EN[key] !== 'string' || key.endsWith('*')) continue
    assert.equal(EN[key], en, `${key}: English differs from the backend sheet`)
    for (const [lang, val] of [['ar', ar], ['ckb', ckb], ['kmr', kmr]]) if (DRAFTS[lang]?.[key]) assert.equal(DRAFTS[lang][key], val, `${key}:${lang}`)
    checked++
  }
  assert.ok(checked >= 20, `compared ${checked} keys`)
})

/* ------------------------------------------------------------- misc safety */

test('isolate wraps in first-strong isolates', () => {
  assert.equal(isolate('x'), '⁨x⁩')
})

// ── chat bodies: URLs first, then the same tag grammar as posts ─────────────
import { chatSegments } from '../src/lib/searchText.js'
test('chat: a #fragment inside a URL is not a tag; Arabic/Kurdish tags around links are', () => {
  const segs = chatSegments('ببینە https://ex.com/a#b و #کوردستان @sara ok')
  assert.deepEqual(segs.map(s => s.kind), ['text', 'url', 'text', 'tag', 'text', 'mention', 'text'])
  assert.equal(segs[1].text, 'https://ex.com/a#b')
  assert.equal(segs[3].text, '#کوردستان')
  assert.deepEqual(chatSegments(''), [])
  assert.deepEqual(chatSegments('two links https://a.io https://b.io').filter(s => s.kind === 'url').length, 2)
})
