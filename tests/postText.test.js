// The pure half of the post card's text: what is drawn, how it is split into links, how it is worded — plus the two
// guards that keep the visual test honest. Run: `node --test tests/`
// (The layout half — nothing overflows at any width, direction or text size — is tests/visual/post-card-overflow.mjs.)
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizePostText, tokenizePostText, urlLabel, shortenUrl, CLAMP_LINES } from '../src/lib/postText.js'
import { POST_TEXT_KEYS, POST_AUDIENCE_KEYS, postText, postAudience } from '../src/lib/postStrings.js'
import { REEL_STRINGS } from '../src/lib/reelStrings.js'
import { CREATE_STRINGS } from '../src/lib/createStrings.js'
import { tokens } from '../tokens/index.mjs'
import { mainStylesheets } from '../tokens/legacy-vars.mjs'
import { TEXT_FIXTURES, SORANI, SORANI_REQUIRED, LONG_URL, LONG_WORD } from './visual/post-text-fixtures.mjs'

const kinds = (text) => tokenizePostText(text).map(s => s.type)
const of = (text, type) => tokenizePostText(text).filter(s => s.type === type)
const rejoin = (text) => tokenizePostText(text).map(s => s.value).join('')

/* ---------------- tokenizer ---------------- */

test('tokenizer: nothing is dropped or reordered — the segments always rebuild the input', () => {
  const inputs = [
    ...TEXT_FIXTURES.map(f => f.body),
    '', ' ', '\n\n', '#', '@', 'http://', 'https://.', 'a@b.c', 'x#y', '#a#b', '@a@b', 'https://a.b/c#d @e #f.',
    'see (https://example.com/a_(b)) now', '«https://example.com/x»،', 'emoji 👨‍👩‍👧‍👦 #tag👍 @me',
  ]
  for (const text of inputs) assert.equal(rejoin(text), text, JSON.stringify(text.slice(0, 40)))
})

test('tokenizer: plain text stays one segment', () => {
  assert.deepEqual(tokenizePostText('just words, nothing else.'), [{ type: 'text', value: 'just words, nothing else.' }])
  assert.deepEqual(tokenizePostText(''), [])
  assert.deepEqual(tokenizePostText(null), [])
})

test('tokenizer: links — sentence punctuation after an address is not part of it', () => {
  for (const tail of ['.', ',', '!', '?', ';', ':', ')', '”', '»', '…', '،', '؛', '؟', '...', '?!']) {
    const [u] = of(`read https://example.com/path${tail} then`, 'url')
    assert.equal(u.href, 'https://example.com/path', `tail ${JSON.stringify(tail)}`)
  }
})

test('tokenizer: links — a bracket the address opened stays in the address', () => {
  assert.equal(of('https://example.com/wiki/Stone_(material)', 'url')[0].href, 'https://example.com/wiki/Stone_(material)')
  assert.equal(of('(see https://example.com/wiki/Stone_(material))', 'url')[0].href, 'https://example.com/wiki/Stone_(material)')
  assert.equal(of('(see https://example.com/a)', 'url')[0].href, 'https://example.com/a')
})

test('tokenizer: links — a #fragment or @ inside an address is not a tag or a mention', () => {
  const segs = tokenizePostText('go https://example.com/a#section-2 and https://example.com/@someone/post now')
  assert.deepEqual(segs.map(s => s.type), ['text', 'url', 'text', 'url', 'text'])
  assert.equal(segs[1].href, 'https://example.com/a#section-2')
  assert.equal(segs[3].href, 'https://example.com/@someone/post')
})

test('tokenizer: links — only http and https, and never a bare scheme', () => {
  assert.deepEqual(kinds('javascript:alert(1) data:text/html,x ftp://a.b file:///etc/passwd'), ['text'])
  assert.deepEqual(kinds('https:// and http://. are not addresses'), ['text'])
  assert.equal(of('HTTPS://EXAMPLE.COM/A', 'url').length, 0, 'the scheme is matched as typed in lower case only')
})

test('tokenizer: a link carries the address as href and a label without the scheme', () => {
  const [u] = of('https://www.example.com/reading?list=1', 'url')
  assert.equal(u.href, 'https://www.example.com/reading?list=1')
  assert.equal(u.label, 'example.com/reading?list=1')
  assert.equal(u.value, u.href)
})

test('tokenizer: hashtags and mentions in Latin, Arabic, Sorani and Kurmanji', () => {
  assert.deepEqual(of('#reading and #كتب and #کتێبخانە and #pirtûkxane', 'hashtag').map(s => s.value),
    ['#reading', '#كتب', '#کتێبخانە', '#pirtûkxane'])
  assert.deepEqual(of('thanks @rojin_k and @dilan.reads', 'mention').map(s => s.handle), ['rojin_k', 'dilan.reads'])
})

test('tokenizer: a zero-width non-joiner stays inside its hashtag', () => {
  const tag = '#می\u200cخوانم'
  const [h] = of(`${tag} امروز`, 'hashtag')
  assert.equal(h.value, tag)
})

test('tokenizer: the full stop that ends a sentence is not part of a handle', () => {
  const segs = tokenizePostText('thanks @rojin.')
  assert.deepEqual(segs.map(s => [s.type, s.value]), [['text', 'thanks '], ['mention', '@rojin'], ['text', '.']])
})

test('tokenizer: an e-mail address and a mid-word # are left as text', () => {
  assert.deepEqual(kinds('write to someone@example.com about issue x#1'), ['text'])
})

test('tokenizer: a very long address or word is one segment (CSS wraps or cuts it, the tokenizer never does)', () => {
  assert.equal(of(`a ${LONG_URL} b`, 'url')[0].href, LONG_URL)
  assert.deepEqual(tokenizePostText(LONG_WORD), [{ type: 'text', value: LONG_WORD }])
})

/* ---------------- what is drawn ---------------- */

test('normalize: the author’s line breaks are kept; only runs of blank lines collapse', () => {
  assert.equal(normalizePostText('a\nb\n\nc'), 'a\nb\n\nc')
  assert.equal(normalizePostText('a\n\n\n\n\nb'), 'a\n\nb')
  assert.equal(normalizePostText('a\n \n\t\n\u00A0\nb'), 'a\n\nb')
  assert.equal(normalizePostText('a\r\nb\rc'), 'a\nb\nc')
})

test('normalize: leading blank lines and trailing whitespace go, inner spacing stays', () => {
  assert.equal(normalizePostText('\n\n  indented first line\nsecond   line  \n\n'), '  indented first line\nsecond   line')
  assert.equal(normalizePostText(null), '')
  assert.equal(normalizePostText(undefined), '')
})

test('normalize: bidi OVERRIDE characters are removed; isolates, marks and joiners are not', () => {
  assert.equal(normalizePostText('safe\u202Eexe.txt\u202C'), 'safeexe.txt')
  for (const keep of ['\u2066', '\u2067', '\u2068', '\u2069', '\u200E', '\u200F', '\u200C', '\u200D']) {
    assert.ok(normalizePostText(`a${keep}b`).includes(keep), `U+${keep.codePointAt(0).toString(16)} must stay`)
  }
})

test('normalize: Sorani letters, ZWNJ and emoji sequences come through untouched', () => {
  assert.equal(normalizePostText(SORANI), SORANI.replace(/\s+$/u, ''))
  for (const ch of SORANI_REQUIRED) assert.ok(normalizePostText(SORANI).includes(ch), ch)
  const family = '👨‍👩‍👧‍👦'
  assert.equal(normalizePostText(family), family)
})

/* ---------------- how a link is worded ---------------- */

test('urlLabel drops the scheme and www.', () => {
  assert.equal(urlLabel('https://www.example.com/a'), 'example.com/a')
  assert.equal(urlLabel('http://example.com'), 'example.com')
  assert.equal(urlLabel('HTTPS://WWW.Example.com/A'), 'Example.com/A')
  assert.equal(urlLabel(null), '')
})

test('shortenUrl: at most `max` characters, ellipsis included, and never half an emoji', () => {
  assert.equal(shortenUrl('https://example.com/a'), 'example.com/a')
  const short = shortenUrl(LONG_URL)
  assert.equal(Array.from(short).length, 36)
  assert.ok(short.endsWith('\u2026'))
  const emoji = shortenUrl('https://example.com/' + '😀'.repeat(40), 24)
  assert.equal(Array.from(emoji).length, 24)
  assert.ok(!/[\uD800-\uDBFF]$/.test(emoji.slice(0, -1)), 'no lone surrogate before the ellipsis')
  assert.doesNotThrow(() => encodeURIComponent(emoji))
})

/* ---------------- clamp and strings ---------------- */

test('clamp lines are the same number in the component and in the design tokens', () => {
  assert.deepEqual(CLAMP_LINES, tokens.clamp)
  const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8')
  for (const [k, n] of Object.entries(CLAMP_LINES)) assert.match(css, new RegExp(`--clamp-${k}:\\s*${n}\\b`))
})

test('every word the post card shows comes from the string catalogues, in all four languages', () => {
  for (const [name, key] of Object.entries(POST_TEXT_KEYS)) {
    assert.ok(key in REEL_STRINGS.en, `${name} → ${key} is not an English string`)
    for (const lang of ['en', 'ar', 'ckb', 'kmr']) {
      const s = postText(name, lang, 3)
      assert.ok(typeof s === 'string' && s.trim().length > 0, `${lang}: ${name} is empty`)
      assert.ok(!s.includes(key), `${lang}: ${name} fell back to the raw key`)
      assert.ok(!/\{\w+\}/.test(s), `${lang}: ${name} still has a placeholder: ${s}`)
    }
  }
  for (const key of Object.values(POST_AUDIENCE_KEYS)) {
    for (const lang of ['en', 'ar', 'ckb', 'kmr']) assert.ok(CREATE_STRINGS[lang]?.[key], `${lang}: ${key}`)
  }
  assert.equal(postAudience('PUBLIC', 'en'), 'Everyone')
  assert.equal(postAudience('SOMETHING_NEW', 'en'), postAudience('ONLY_ME', 'en'), 'an unknown audience reads as the most private one')
  assert.equal(postText('nope', 'en'), '')
})

test('counts in an accessible name are spoken exactly, not abbreviated', () => {
  assert.match(postText('comments', 'en', 12400), /12,400/)
  assert.doesNotMatch(postText('comments', 'en', 12400), /12\.4K/i)
})

/* ---------------- the visual test measures the shipped styles ---------------- */

test('the post card lab loads exactly the stylesheets the app loads, in the same order', () => {
  const lab = readFileSync(new URL('./visual/post-card-lab.jsx', import.meta.url), 'utf8')
  const labSheets = [...lab.matchAll(/^import\s+'\/src\/styles\/([^']+\.css)'/gm)].map(m => m[1])
  const appSheets = mainStylesheets().map(p => p.replace(/^(?:.*\/)?src\/styles\//, ''))
  assert.ok(appSheets.length > 10, 'main.jsx stylesheet list was not parsed')
  assert.deepEqual(labSheets, appSheets)
  assert.equal(appSheets.at(-1), 'post-card.css', 'post-card.css must stay the last stylesheet (it has to win over viewport media queries)')
})

test('the post card’s own stylesheet has no pixel font sizes, no physical sides and no !important', () => {
  const css = readFileSync(new URL('../src/styles/post-card.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.doesNotMatch(css, /font-size:\s*[\d.]+px/, 'font sizes are rem so they follow the reader’s text size')
  assert.doesNotMatch(css, /!important/)
  // `margin-left:0` is allowed: it RESETS a physical rule from an older sheet so the logical one beside it can take over
  const physical = [...css.matchAll(/(?:^|[;{\s])((?:margin|padding|border)-(?:left|right)|left|right|text-align)\s*:\s*([^;}]+)/g)]
    .filter(m => !(m[2].trim() === '0') && !(m[1] === 'text-align' && /^(start|end|center)$/.test(m[2].trim())))
  assert.deepEqual(physical.map(m => m[0].trim()), [])
  assert.doesNotMatch(css, /word-break:\s*break-all/)
  assert.doesNotMatch(css, /\bwidth:\s*\d+px/, 'no fixed pixel widths on anything that holds text')
})

test('PostCard draws its body through PostText and no longer guesses "See more" from the length of the text', () => {
  const src = readFileSync(new URL('../src/components/PostCard.jsx', import.meta.url), 'utf8')
  assert.match(src, /<PostText text=\{post\.body\} lines=\{clampLines\}/)
  const page = readFileSync(new URL('../src/pages/PostPage.jsx', import.meta.url), 'utf8')
  assert.match(page, /clampLines=\{0\}/, 'a post’s own page shows the whole text')
  assert.doesNotMatch(src, /body\.length\s*>\s*\d+/)
  assert.doesNotMatch(src, /is-clamped|pc-more/)
})
