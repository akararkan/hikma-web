// The ONE escaping helper (ssr/escape.js) and the XSS cases the renderer must survive: caption with <script>, quotes in attributes,
// JSON-LD and the seed that try to close their <script>.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { esc, safeJson, cleanText } from '../ssr/escape.js'
import { handleRequest } from '../ssr/handle.js'
import { fakeApi, REEL_ID, POST_ID, reel, profile, author } from '../ssr/fixtures.js'

const TEMPLATE = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const render = (path, overrides, headers = {}) => {
  const api = fakeApi(overrides)
  return handleRequest({ path, headers: { host: 'nibras.example', ...headers }, env: { PUBLIC_WEB_ORIGIN: 'https://nibras.example' }, fetchImpl: api.fetchImpl, loadTemplate: async () => TEMPLATE })
}
const ldBlocks = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => m[1])
/** Every attribute NAME in the document, read the way a browser does (values in double quotes may hold anything but a raw quote). */
const attrNames = (html) => {
  const names = []
  const body = html.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, '')
  for (const tag of body.matchAll(/<[a-zA-Z][\w-]*((?:\s+[^\s"'<>/=]+(?:="[^"]*")?)*)\s*\/?>/g)) for (const a of tag[1].matchAll(/\s+([^\s"'<>/=]+)(?:="[^"]*")?/g)) names.push(a[1].toLowerCase())
  return names
}
/** Event-handler attributes the renderer ADDED (the template's own splash image has one, by design). */
const addedHandlers = (html) => attrNames(html).filter(n => n.startsWith('on')).slice(attrNames(TEMPLATE).filter(n => n.startsWith('on')).length)
const seedOf = (html) => { const m = /<script>window\.__GUEST_SEED__=([\s\S]*?)<\/script>/.exec(html); return m ? m[1] : null }

test('esc: the five characters, control characters, null', () => {
  assert.equal(esc(`<a href="x" onclick='y'>&</a>`), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;')
  assert.equal(esc('a\u0000b\u0007c\td\ne'), 'abc\td\ne')
  assert.equal(esc(null), '')
  assert.equal(esc(undefined), '')
  assert.equal(esc(12), '12')
})

test('safeJson: no < > & U+2028 U+2029, and it is still the same JSON', () => {
  const v = { a: '</script><!--', b: 'x\u2028y\u2029z', c: 'a&b>c', d: ['"quoted"', "it's"] }
  const text = safeJson(v)
  for (const bad of ['<', '>', '&', '\u2028', '\u2029']) assert.ok(!text.includes(bad), `no raw ${JSON.stringify(bad)}`)
  assert.deepEqual(JSON.parse(text), v)
  assert.equal(safeJson(undefined), 'null')
})

test('cleanText: control, zero-width and direction characters become spaces; cut by code point', () => {
  assert.equal(cleanText('a\u202eb\u200bc\u0000d'), 'a b c d')
  assert.equal(cleanText('  one   two\n\nthree '), 'one two three')
  assert.equal(cleanText('😀😀😀😀😀', 3), '😀😀…')
})

test('cleanText keeps ZWNJ and ZWJ: they shape Persian / Kurdish / Arabic words (live seed bio: می‌گیرم)', () => {
  assert.equal(cleanText('می\u200cگیرم'), 'می\u200cگیرم')
  assert.equal(cleanText('a\u200db'), 'a\u200db')
})

test('a caption with <script> is text everywhere: title, description, og, body, JSON-LD, seed', async () => {
  const evil = { ...reel, caption: '</title><script>alert(1)</script><img src=x onerror=alert(2)> "q" \'s\'' }
  const out = await render(`/reels/${REEL_ID}`, { [`/posts/${REEL_ID}`]: evil })
  assert.equal(out.status, 200)
  const html = out.body
  assert.ok(!html.includes('<script>alert(1)'), 'no live script from the caption')
  assert.ok(!/<img src=x onerror/.test(html))
  assert.deepEqual(addedHandlers(html), [])
  assert.ok(!html.includes('</title><script>'))
  // the only scripts in the page are the template's own, the JSON-LD and the seed: count them before and after
  const scriptsBefore = (TEMPLATE.match(/<script\b/g) || []).length
  const scriptsAfter = (html.match(/<script\b/g) || []).length
  assert.equal(scriptsAfter, scriptsBefore + ldBlocks(html).length + 1, 'only the JSON-LD and the seed were added')
  for (const block of ldBlocks(html)) assert.ok(!block.includes('</script') && !block.includes('<'))
  const seed = seedOf(html)
  assert.ok(seed && !seed.includes('<') && !seed.includes('>'))
  assert.equal(JSON.parse(seed).responses[`/posts/${REEL_ID}`].caption, evil.caption, 'the seed carries the exact caption as data')
})

test('quotes in attribute values cannot end the attribute: name, tag, URL', async () => {
  const evil = { ...reel, author: { ...author, displayName: '" onmouseover="alert(1)', username: 'ali.hasan' }, tags: ['a"b>c'], media: [{ position: 0, kind: 'VIDEO', url: '/v.mp4?a="b"&c=<d>', posterUrl: '/p.jpg" onerror="x', durationMs: 1000 }] }
  const out = await render(`/reels/${REEL_ID}`, { [`/posts/${REEL_ID}`]: evil })
  const html = out.body
  assert.ok(attrNames(html).length > 20, 'the attribute reader found the tags')
  assert.deepEqual(addedHandlers(html), [], 'no event-handler attribute was added')
  assert.ok(!html.includes('"b"&c=<d>'))
  // a URL with whitespace or quotes is not an address at all: no poster/og:image from it, the logo is used
  assert.ok(/property="og:image" content="https:\/\/nibras\.example\/ika-logo\.png"/.test(html))
})

test('JSON-LD cannot be closed by a </script> in a title, description or author name', async () => {
  const evil = { ...reel, caption: 'x</script><script>alert(1)</script>', author: { ...author, displayName: '</script><b>' } }
  const out = await render(`/reels/${REEL_ID}`, { [`/posts/${REEL_ID}`]: evil })
  const blocks = ldBlocks(out.body)
  assert.ok(blocks.length >= 1)
  for (const b of blocks) { const j = JSON.parse(b); assert.ok(JSON.stringify(j).includes('</script>'), 'the text is data inside the JSON') }
})

test('a hostile profile bio and tag are text', async () => {
  const bio = '<script>alert(1)</script>\u2028"x"'
  const p = await render('/u/ali.hasan', { '/users/ali.hasan': { ...profile, bio } })
  assert.ok(!p.body.includes('<script>alert(1)'))
  assert.ok(!seedOf(p.body).includes('\u2028'))
  const t = await render('/tags/dhikr', { '/tags/dhikr?limit=20': { items: [{ ...reel, caption: '<svg onload=alert(1)>' }], next: null } })
  assert.ok(!/<svg onload/.test(t.body))
})

test('the template never changes except where the renderer writes (scripts and styles stay)', async () => {
  const out = await render(`/reels/${REEL_ID}`)
  for (const re of [/<script type="module" src="\/src\/main\.jsx"><\/script>/, /id="boot-splash"/, /<div id="root">/]) assert.ok(re.test(out.body), String(re))
})

test('POST_ID fixture exists (keeps the import honest)', () => { assert.ok(POST_ID) })
