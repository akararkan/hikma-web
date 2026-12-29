// The server renderer end to end (ssr/handle.js) with a fake public API and the repository's index.html:
// every page type, robots rules, JSON-LD, the seed, language and direction, the one 404, gate routes, headers and cache.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handleRequest, CACHE_CONTENT, CACHE_NOT_FOUND, CACHE_SHELL } from '../ssr/handle.js'
import { fakeApi, REEL_ID, POST_ID, HIDDEN_ID, reel, profile } from '../ssr/fixtures.js'
import { takeSeed } from '../src/lib/guest/seed.js'
import { PUBLIC_PROFILE_KEYS, VIEWER_FIELDS } from '../src/lib/guest/guest.js'

const TEMPLATE = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const ORIGIN = 'https://nibras.example'
async function render(path, { overrides, headers = {}, method = 'GET', env = { PUBLIC_WEB_ORIGIN: ORIGIN }, loadTemplate = async () => TEMPLATE } = {}) {
  const api = fakeApi(overrides)
  const out = await handleRequest({ method, path, headers: { host: 'nibras.example', ...headers }, env, fetchImpl: api.fetchImpl, loadTemplate })
  return { ...out, calls: api.calls }
}
const head = (html) => /<head>([\s\S]*?)<\/head>/.exec(html)[1]
const meta = (html, attr, name) => new RegExp(`<meta ${attr}="${name}" content="([^"]*)">`).exec(head(html))?.[1] ?? null
const title = (html) => /<title>([\s\S]*?)<\/title>/.exec(head(html))?.[1]
const canonical = (html) => /<link rel="canonical" href="([^"]*)">/.exec(head(html))?.[1] ?? null
const robots = (html) => meta(html, 'name', 'robots')
const root = (html) => /<div id="root">([\s\S]*?)<\/div>\s*<script/.exec(html)[1]
const ld = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]))
const seed = (html) => { const m = /<script>window\.__GUEST_SEED__=([\s\S]*?)<\/script>/.exec(html); return m ? JSON.parse(m[1]) : null }
const htmlTag = (html) => /<html[^>]*>/.exec(html)[0]

test('a reel: title, description, canonical, Open Graph with an absolute image, Twitter, indexable', async () => {
  const out = await render(`/reels/${REEL_ID}`)
  assert.equal(out.status, 200)
  assert.match(title(out.body), /^Morning dhikr .* - Ali Hasan \| Nibras$/)
  assert.match(meta(out.body, 'name', 'description'), /^Morning dhikr/)
  assert.equal(canonical(out.body), `${ORIGIN}/reels/${REEL_ID}`)
  assert.equal(robots(out.body), null, 'indexable: no robots tag')
  assert.equal(meta(out.body, 'property', 'og:type'), 'video.other')
  assert.equal(meta(out.body, 'property', 'og:url'), `${ORIGIN}/reels/${REEL_ID}`)
  assert.equal(meta(out.body, 'property', 'og:image'), `${ORIGIN}/api/v1/media/videos/r1/poster.jpg`)
  assert.equal(meta(out.body, 'name', 'twitter:image'), `${ORIGIN}/api/v1/media/videos/r1/poster.jpg`)
  assert.equal(meta(out.body, 'name', 'twitter:card'), 'summary_large_image')
  assert.ok(meta(out.body, 'property', 'og:title') && meta(out.body, 'name', 'twitter:title') && meta(out.body, 'property', 'og:description'))
  assert.equal((head(out.body).match(/<title>/g) || []).length, 1, 'the template title is gone')
  assert.equal((head(out.body).match(/name="description"/g) || []).length, 1)
  assert.equal((head(out.body).match(/property="og:image"/g) || []).length, 1)
})

test('a reel: VideoObject JSON-LD parses and carries name, description, thumbnailUrl, uploadDate, duration, contentUrl', async () => {
  const [v] = ld((await render(`/reels/${REEL_ID}`)).body)
  assert.equal(v['@type'], 'VideoObject')
  assert.equal(v['@context'], 'https://schema.org')
  assert.ok(v.name && v.description)
  assert.deepEqual(v.thumbnailUrl, [`${ORIGIN}/api/v1/media/videos/r1/poster.jpg`])
  assert.equal(v.uploadDate, '2026-12-20T08:30:00.000Z')
  assert.equal(v.duration, 'PT1M2S')
  assert.equal(v.contentUrl, `${ORIGIN}/api/v1/media/videos/r1/main.mp4`)
  assert.equal(v.author.name, 'Ali Hasan')
})

test('a reel: the no-JavaScript block has author, caption, tags, comments and the same video the JSON-LD names', async () => {
  const html = root((await render(`/reels/${REEL_ID}`)).body)
  for (const s of ['Ali Hasan', '@ali.hasan', 'Morning dhikr', 'Second line', '#Dhikr', 'href="/tags/dhikr"', 'Sara', 'Beautiful', '41 likes', '/api/v1/media/videos/r1/main.mp4', '<h1', 'href="/u/ali.hasan"', 'href="/signup"', 'href="/login"']) assert.ok(html.includes(s), s)
})

test('a photo post: canonical is /p/:id from /p/:id and /posts/:id, SocialMediaPosting, article', async () => {
  for (const path of [`/p/${POST_ID}`, `/posts/${POST_ID}`]) {
    const out = await render(path)
    assert.equal(out.status, 200, path)
    assert.equal(canonical(out.body), `${ORIGIN}/p/${POST_ID}`, path)
    assert.equal(meta(out.body, 'property', 'og:type'), 'article')
    assert.equal(meta(out.body, 'property', 'og:image'), 'https://cdn.example.org/p/1.jpg')
    const [j] = ld(out.body)
    assert.equal(j['@type'], 'SocialMediaPosting')
    assert.ok(root(out.body).includes('<img src="https://cdn.example.org/p/1.jpg"'))
  }
})

test('a reel opened at /p/:id points its canonical at /reels/:id (the kind decides)', async () => {
  const out = await render(`/p/${REEL_ID}`)
  assert.equal(canonical(out.body), `${ORIGIN}/reels/${REEL_ID}`)
})

test('a profile: ProfilePage JSON-LD, title, canonical, post grid links, nine public fields in the seed', async () => {
  const out = await render('/u/ali.hasan')
  assert.equal(out.status, 200)
  assert.equal(title(out.body), 'Ali Hasan (@ali.hasan) | Nibras')
  assert.equal(canonical(out.body), `${ORIGIN}/u/ali.hasan`)
  assert.equal(meta(out.body, 'property', 'og:type'), 'profile')
  assert.equal(meta(out.body, 'property', 'og:image'), `${ORIGIN}/api/v1/media/avatars/ali.jpg`)
  const [j] = ld(out.body)
  assert.equal(j['@type'], 'ProfilePage')
  assert.equal(j.mainEntity['@type'], 'Person')
  assert.equal(j.mainEntity.name, 'Ali Hasan')
  const block = root(out.body)
  assert.ok(block.includes(`href="/reels/${REEL_ID}"`) && block.includes(`href="/p/${POST_ID}"`), 'grid links by kind')
  assert.ok(block.includes('Student of knowledge.') && block.includes('120 followers'))
  const s = seed(out.body)
  assert.deepEqual(Object.keys(s.responses['/users/ali.hasan']).sort(), [...PUBLIC_PROFILE_KEYS].sort())
  assert.ok(!JSON.stringify(s).includes('leak@example.com') && !JSON.stringify(s).includes('+9647'))
})

test('a tag page lists posts as links; an empty tag is noindex', async () => {
  const out = await render('/tags/dhikr')
  assert.equal(out.status, 200)
  assert.equal(title(out.body), '#dhikr | Nibras')
  assert.equal(canonical(out.body), `${ORIGIN}/tags/dhikr`)
  assert.ok(root(out.body).includes(`href="/reels/${REEL_ID}"`))
  assert.equal(robots(out.body), null)
  const alias = await render('/tag/dhikr')
  assert.equal(canonical(alias.body), `${ORIGIN}/tags/dhikr`)
  const empty = await render('/tags/dhikr', { overrides: { '/tags/dhikr?limit=20': { items: [], next: null } } })
  assert.equal(empty.status, 200)
  assert.equal(robots(empty.body), 'noindex')
})

test('robots: indexable false → noindex (meta and header) and no JSON-LD; a missing flag fails closed; true → none', async () => {
  const no = await render(`/reels/${REEL_ID}`, { overrides: { [`/posts/${REEL_ID}`]: { ...reel, indexable: false } } })
  assert.equal(no.status, 200)
  assert.equal(robots(no.body), 'noindex')
  assert.equal(no.headers['X-Robots-Tag'], 'noindex')
  assert.deepEqual(ld(no.body), [])
  const bare = { ...reel }
  delete bare.indexable
  const missing = await render(`/reels/${REEL_ID}`, { overrides: { [`/posts/${REEL_ID}`]: bare } })
  assert.equal(robots(missing.body), 'noindex')
  const yes = await render(`/reels/${REEL_ID}`)
  assert.equal(robots(yes.body), null)
  assert.equal(yes.headers['X-Robots-Tag'], undefined)
  const prof = await render('/u/ali.hasan', { overrides: { '/users/ali.hasan': { ...profile, indexable: false } } })
  assert.equal(robots(prof.body), 'noindex')
  assert.deepEqual(ld(prof.body), [])
})

test('the seed is the allow-listed public DTO only: no viewer field, no email, no moderation field, no indexable flag', async () => {
  const out = await render(`/reels/${REEL_ID}`)
  const text = JSON.stringify(seed(out.body))
  for (const f of [...VIEWER_FIELDS, 'email', 'moderationStatus', 'indexable', 'leak@example.com']) assert.ok(!text.includes(f), f)
  const dto = seed(out.body).responses[`/posts/${REEL_ID}`]
  assert.deepEqual(Object.keys(dto).sort(), ['author', 'caption', 'commentCount', 'id', 'kind', 'language', 'likeCount', 'media', 'publishedAt', 'tags'])
  assert.deepEqual(Object.keys(dto.author).sort(), ['avatarUrl', 'displayName', 'id', 'username', 'verified'])
})

test('the seed works with the client: right page → first page once; other page, cursor, repeat → nothing', async () => {
  const s = seed((await render(`/reels/${REEL_ID}`)).body)
  assert.equal(takeSeed(structuredClone(s), `/posts/${REEL_ID}`, { pathname: '/p/other' }), null, 'a different page never uses it')
  assert.equal(takeSeed(structuredClone(s), `/posts/${REEL_ID}/comments`, { pathname: `/reels/${REEL_ID}`, query: { cursor: 'x' } }), null, 'a cursor means "more"')
  const live = structuredClone(s)
  const first = takeSeed(live, `/posts/${REEL_ID}`, { pathname: `/reels/${REEL_ID}` })
  assert.equal(first.id, REEL_ID)
  assert.equal(takeSeed(live, `/posts/${REEL_ID}`, { pathname: `/reels/${REEL_ID}` }), null, 'handed out once')
  assert.equal(takeSeed(live, `/posts/${REEL_ID}/comments`, { pathname: `/reels/${REEL_ID}`, query: { limit: 20 } }).items.length, 2)
  const redirected = structuredClone(s)
  assert.ok(takeSeed(redirected, `/posts/${REEL_ID}`, { pathname: `/posts/${REEL_ID}` }), '/p/:id redirects to /posts/:id on the client; the seed still matches')
  assert.equal(takeSeed(structuredClone(s), `/posts/${REEL_ID}`, { pathname: `/reels/${REEL_ID}`, now: Date.now() + 10 * 60 * 1000, at: Date.now() }), null, 'an old page does not use it')
})

test('language and direction: cookie, then Accept-Language, then English; ar and ckb are rtl', async () => {
  const cases = [
    [{}, 'en', 'ltr'], [{ 'accept-language': 'ar-IQ,ar;q=0.9,en;q=0.5' }, 'ar', 'rtl'], [{ 'accept-language': 'en;q=0.4,ckb;q=0.9' }, 'ckb', 'rtl'],
    [{ 'accept-language': 'ku-Latn-TR' }, 'kmr', 'ltr'], [{ 'accept-language': 'ku' }, 'en', 'ltr'], [{ 'accept-language': 'fr,de' }, 'en', 'ltr'],
    [{ cookie: 'a=1; ika_lang=ckb', 'accept-language': 'en' }, 'ckb', 'rtl'], [{ cookie: 'ika_lang=klingon', 'accept-language': 'ar' }, 'ar', 'rtl'],
  ]
  for (const [headers, lang, dir] of cases) {
    const out = await render(`/reels/${REEL_ID}`, { headers })
    assert.equal(htmlTag(out.body), `<html lang="${lang}" dir="${dir}">`, JSON.stringify(headers))
  }
})

test('404 identity: hidden, missing, malformed, private-looking and refused answers are byte-identical', async () => {
  const same = [
    await render(`/reels/${HIDDEN_ID}`),                                                                   // the API says 404
    await render('/reels/never-existed'),                                                                  // the API says 404
    await render(`/reels/${REEL_ID}`, { overrides: { [`/posts/${REEL_ID}`]: { status: 403 } } }),         // any other refusal reads the same
    await render('/reels/bad%2Fid'), await render('/reels/..%2f..'), await render('/reels/' + 'a'.repeat(200)),   // malformed: never even asked
    await render(`/p/${HIDDEN_ID}`), await render('/posts/nope'), await render('/u/nobody'), await render('/u/0b7a3a34-1d3f-4c79-8a55-3c1f3e5a9b01'),
    await render('/u/..'), await render('/tags/zzz'), await render('/shop/12'), await render('/store/3'), await render('/shop'),
  ]
  const [first] = same
  assert.equal(first.status, 404)
  assert.equal(first.headers['Cache-Control'], CACHE_NOT_FOUND)
  assert.equal(robots(first.body), 'noindex')
  assert.equal(canonical(first.body), null)
  assert.ok(first.body.includes("This content isn&#39;t available") && first.body.includes('href="/reels"'))
  for (const out of same) { assert.equal(out.status, 404); assert.equal(out.body, first.body); assert.deepEqual(out.headers, first.headers) }
  assert.ok(!first.body.includes(HIDDEN_ID) && !first.body.includes('__GUEST_SEED__'))
  const malformed = await render('/reels/bad%2Fid')
  assert.equal(malformed.calls.length, 0, 'a malformed id is not sent to the API')
})

test('account-only addresses: 200, a small gate page, noindex, no redirect, no API call', async () => {
  for (const path of ['/chats', '/chats/abc', '/chat', '/chat/abc', '/chat/join/tok', '/me', '/profile', '/settings', '/settings/privacy', '/create', '/create/reel/record', '/activity', '/notifications', '/saved', '/cart', '/qna', '/qna/1', '/research/1', '/admin/search', '/reels/watched', '/posts/x/reactors', '/follow-requests', '/people', '/stories/u1']) {
    const out = await render(path)
    assert.equal(out.status, 200, path)
    assert.equal(robots(out.body), 'noindex', path)
    assert.equal(out.headers['X-Robots-Tag'], 'noindex')
    assert.equal(out.headers.Location, undefined, 'no redirect')
    assert.ok(root(out.body).includes('This part of Nibras is for members') && root(out.body).includes('href="/signup"') && root(out.body).includes('href="/login"'), path)
    assert.equal(out.calls.length, 0, `${path}: no API call`)
    assert.equal(canonical(out.body), null)
  }
})

test('info pages are indexable with their own canonical; terms uses the public policy text as plain paragraphs', async () => {
  const about = await render('/about')
  assert.equal(about.status, 200); assert.equal(canonical(about.body), `${ORIGIN}/about`); assert.equal(robots(about.body), null)
  assert.ok(root(about.body).includes('scholarly community'))
  const help = await render('/help')
  assert.ok(root(help.body).includes('Report something'))
  assert.ok(root(help.body).includes('href="/help/report"'))
  const rep = await render('/help/report?kind=post&id=abc')
  assert.equal(rep.status, 200); assert.equal(canonical(rep.body), `${ORIGIN}/help/report`); assert.equal(robots(rep.body), null)
  assert.equal(title(rep.body), 'Report content | Nibras')
  assert.ok(root(about.body).includes('href="/help/report"'))
  const terms = await render('/terms')
  assert.equal(title(terms.body), 'Terms of use | Nibras')
  assert.ok(root(terms.body).includes('<p dir="auto">Second paragraph &lt;b&gt;bold&lt;/b&gt;.</p>'))
  const privacy = await render('/privacy')               // the policy is not reachable: the page still renders
  assert.equal(privacy.status, 200)
  assert.equal(title(privacy.body), 'Privacy policy | Nibras')
})

test('/reels is a plain indexable page; /p/<token> and unknown addresses are the noindex shell (template head kept)', async () => {
  const reels = await render('/reels')
  assert.equal(reels.status, 200); assert.equal(canonical(reels.body), `${ORIGIN}/reels`); assert.equal(robots(reels.body), null)
  for (const path of ['/p/AbCdEf-ghIJKL_12', '/explore', '/zzz']) {
    const out = await render(path)
    assert.equal(out.status, 200, path)
    assert.equal(robots(out.body), 'noindex', path)
    assert.equal(title(out.body), 'Nibras')
    assert.equal(out.calls.length, 0)
  }
})

test('the public API cannot be read (500, 429, timeout, bad JSON): the plain shell, 200, noindex, short cache, no seed — never a 404', async () => {
  for (const o of [{ status: 500 }, { status: 429 }, 'not json']) {
    const out = await render(`/reels/${REEL_ID}`, { overrides: { [`/posts/${REEL_ID}`]: o } })
    assert.equal(out.status, 200)
    assert.equal(robots(out.body), 'noindex')
    assert.equal(out.headers['Cache-Control'], CACHE_SHELL)
    assert.ok(!out.body.includes('__GUEST_SEED__'))
  }
  const boom = await handleRequest({ path: `/reels/${REEL_ID}`, headers: { host: 'nibras.example' }, env: {}, fetchImpl: async () => { throw new Error('offline') }, loadTemplate: async () => TEMPLATE })
  assert.equal(boom.status, 200)
  assert.equal(boom.headers['Cache-Control'], CACHE_SHELL)
})

test('headers: cache policy, content type, Vary, never Set-Cookie; HEAD has no body; other methods 405', async () => {
  const ok = await render(`/reels/${REEL_ID}`)
  assert.equal(ok.headers['Cache-Control'], 'public, max-age=0, s-maxage=60, stale-while-revalidate=300')
  assert.equal(ok.headers['Cache-Control'], CACHE_CONTENT)
  assert.equal(ok.headers['Content-Type'], 'text/html; charset=utf-8')
  assert.equal(ok.headers['Vary'], 'Accept-Language, Cookie')
  assert.equal(ok.headers['X-Content-Type-Options'], 'nosniff')
  const nf = await render(`/reels/${HIDDEN_ID}`)
  assert.equal(nf.headers['Cache-Control'], 'no-store')          // never cached: a deleted-then-restored post must not stay gone at the edge
  for (const out of [ok, nf, await render('/chat'), await render('/about')]) assert.ok(!Object.keys(out.headers).some(k => /^set-cookie$/i.test(k)))
  const head_ = await render(`/reels/${REEL_ID}`, { method: 'HEAD' })
  assert.equal(head_.status, 200); assert.equal(head_.body, ''); assert.equal(head_.headers['Cache-Control'], CACHE_CONTENT)
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await render(`/reels/${REEL_ID}`, { method })).status, 405)
})

test('the renderer never forwards the visitor: no Cookie, no Authorization, no guest id; only GET + Accept to the public API', async () => {
  const out = await render(`/reels/${REEL_ID}`, { headers: { cookie: 'ika_lang=ar; session=secret', authorization: 'Bearer secret', 'x-guest-id': 'AAAAAAAAAAAAAAAAAAAAAA' } })
  assert.ok(out.calls.length >= 2)
  for (const c of out.calls) {
    assert.ok(c.url.startsWith('https://irc-bakend-production.up.railway.app/api/v1/'), c.url)
    assert.equal(c.init.method, 'GET')
    assert.deepEqual(Object.keys(c.init.headers), ['Accept'])
  }
  assert.ok(!JSON.stringify(out.calls).includes('secret'))
})

test('PUBLIC_API_ORIGIN and PUBLIC_WEB_ORIGIN come from the environment; a bad value is ignored, never echoed', async () => {
  const api = fakeApi()
  const out = await handleRequest({ path: `/reels/${REEL_ID}`, headers: { host: 'x' }, env: { PUBLIC_API_ORIGIN: 'https://api.example.org/', PUBLIC_WEB_ORIGIN: 'https://www.nibras.test/' }, fetchImpl: api.fetchImpl, loadTemplate: async () => TEMPLATE })
  assert.ok(api.calls[0].url.startsWith('https://api.example.org/api/v1/public/posts/'))
  assert.equal(canonical(out.body), `https://www.nibras.test/reels/${REEL_ID}`)
  const bad = await handleRequest({ path: `/reels/${REEL_ID}`, headers: { host: 'x' }, env: { PUBLIC_API_ORIGIN: 'javascript:alert(1)', PUBLIC_WEB_ORIGIN: '"><script>' }, fetchImpl: fakeApi().fetchImpl, loadTemplate: async () => TEMPLATE })
  assert.equal(canonical(bad.body), null, 'no origin: no absolute address is invented')
  assert.ok(!bad.body.includes('<script>alert') )
})

test('without PUBLIC_WEB_ORIGIN the canonical comes from the request host (https unless x-forwarded-proto says http); a hostile Host is refused', async () => {
  const a = await render(`/reels/${REEL_ID}`, { env: {}, headers: { host: 'nibras.example', 'x-forwarded-host': 'www.nibras.app' } })
  assert.equal(canonical(a.body), `https://www.nibras.app/reels/${REEL_ID}`)
  const b = await render(`/reels/${REEL_ID}`, { env: {}, headers: { host: 'localhost:5195', 'x-forwarded-proto': 'http' } })
  assert.equal(canonical(b.body), `http://localhost:5195/reels/${REEL_ID}`)
  const c = await render(`/reels/${REEL_ID}`, { env: {}, headers: { host: 'evil.com/"><script>' } })
  assert.equal(canonical(c.body), null)
})

test('a missing template still answers: the built-in shell carries the full head and body', async () => {
  const out = await render(`/reels/${REEL_ID}`, { loadTemplate: async () => null })
  assert.equal(out.status, 200)
  assert.equal(canonical(out.body), `${ORIGIN}/reels/${REEL_ID}`)
  assert.ok(out.body.includes('<div id="root"><main data-ssr="reel">'))
  const shell = await render('/zzz', { loadTemplate: async () => { throw new Error('x') } })
  assert.equal(shell.status, 200)
})

test('every JSON-LD block of every page type parses', async () => {
  for (const path of [`/reels/${REEL_ID}`, `/p/${POST_ID}`, '/u/ali.hasan', '/tags/dhikr', '/about']) {
    const out = await render(path)
    for (const block of out.body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => JSON.parse(block[1]), path)
  }
})

test('the reader sends X-Render-Key only when GUEST_RENDER_KEY is set, and nothing else secret', async () => {
  const { createReader } = await import('../ssr/reader.js')
  const seen = []
  const fetchImpl = async (url, init) => { seen.push(init.headers); return { status: 404, text: async () => '' } }
  await createReader({ fetchImpl, env: { PUBLIC_API_ORIGIN: 'https://api.example.test' } }).post('abc')
  await createReader({ fetchImpl, env: { PUBLIC_API_ORIGIN: 'https://api.example.test', GUEST_RENDER_KEY: 'k-test' } }).post('abc')
  assert.equal(seen[0]['X-Render-Key'], undefined)
  assert.equal(seen[1]['X-Render-Key'], 'k-test')
  assert.equal(Object.keys(seen[1]).sort().join(), 'Accept,X-Render-Key')
})
