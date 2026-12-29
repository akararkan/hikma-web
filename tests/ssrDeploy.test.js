// Deployment wiring: vercel.json rewrites (order and targets), headers, the function file, template loading, and that ssr/ stays plain.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createTemplateLoader, FALLBACK_TEMPLATE } from '../ssr/template.js'
import { classify } from '../ssr/routes.js'
import { pickLang, acceptedTags, cookieValue } from '../ssr/lang.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'))
const RAILWAY = 'https://irc-bakend-production.up.railway.app'

/* A small matcher for the source syntax used in vercel.json (path-to-regexp style: :name, :name(regex), :name*, and a raw leading regex group). */
function matcher(source) {
  if (source.startsWith('/(') && !source.includes(':')) return new RegExp(`^${source}$`)       // raw regex source (the SPA fallback)
  let re = ''
  for (let i = 0; i < source.length;) {
    const c = source[i]
    if (c === ':') {
      const m = /^:([A-Za-z]+)(\((?:[^()\\]|\\.)*\))?(\*)?/.exec(source.slice(i))
      const group = m[2] ? m[2] : '([^/]+)'
      re += m[3] ? `(?:/${group.replace(/^\(/, '(?:').replace(/\)$/, ')')}(?:/[^/]+)*)?` : group
      if (m[3]) re = re.replace(/\/$/, '')
      i += m[0].length
    } else { re += c === '.' ? '\\.' : c; i++ }
  }
  return new RegExp(`^${re.replace(/\/\(\?:\//g, '(?:/')}$`)
}
const firstRewrite = (url) => vercel.rewrites.find(r => matcher(r.source).test(url))
const isSsr = (r) => r?.destination.startsWith('/api/ssr?path=')
const isBackend = (r) => r?.destination.startsWith(RAILWAY)

test('the existing rewrites stay first and unchanged: /api and /uploads go to the backend', () => {
  assert.deepEqual(vercel.rewrites[0], { source: '/api/:path*', destination: `${RAILWAY}/api/:path*` })
  assert.deepEqual(vercel.rewrites[1], { source: '/uploads/:path*', destination: `${RAILWAY}/uploads/:path*` })
})

test('the SPA fallback is the LAST rewrite, so every page rewrite wins over it', () => {
  const last = vercel.rewrites.at(-1)
  assert.equal(last.destination, '/index.html')
  assert.ok(last.source.includes('(?!api|uploads|assets|_next|favicon|.*\\.)'))
  assert.equal(vercel.rewrites.filter(r => r.destination === '/index.html').length, 1)
})

test('robots, sitemaps and .well-known go to the backend on the same host (before the SPA fallback)', () => {
  for (const url of ['/robots.txt', '/sitemap-index.xml', '/sitemap-posts-1.xml', '/sitemap-profiles-12.xml', '/.well-known/assetlinks.json', '/.well-known/apple-app-site-association']) {
    const r = firstRewrite(url)
    assert.ok(isBackend(r), url)
    assert.ok(r.destination.endsWith(url.startsWith('/sitemap-') && /-\d/.test(url) ? '.xml' : url) || r.destination.includes(':'), url)
  }
  assert.equal(firstRewrite('/sitemap-evil-1.xml') === undefined || !isBackend(firstRewrite('/sitemap-evil-1.xml')), true, 'only the two shard families')
  assert.ok(!existsSync(join(ROOT, 'public', 'robots.txt')), 'a static public/robots.txt would be served BEFORE the rewrite: the backend is the one source')
  assert.ok(!existsSync(join(ROOT, 'public', '.well-known')), 'same for .well-known')
})

test('public pages and account-only addresses are rewritten to the function with their original path', () => {
  const ssr = ['/reels', '/reels/abc', '/p/abc', '/posts/abc', '/u/ali.hasan', '/tags/fiqh', '/tag/fiqh', '/about', '/terms', '/privacy', '/help', '/shop', '/shop/1', '/store/2',
    '/chat', '/chat/abc', '/chat/join/t', '/chats', '/chats/1', '/me', '/profile', '/settings', '/settings/privacy', '/create', '/create/reel/x', '/activity', '/notifications', '/saved', '/cart', '/qna', '/qna/1', '/research', '/research/1', '/follow-requests', '/people', '/stories/u', '/join/t', '/qr/x', '/admin/search']
  for (const url of ssr) {
    const r = firstRewrite(url)
    assert.ok(isSsr(r), `${url} → ${r?.destination}`)
    assert.match(r.destination, /^\/api\/ssr\?path=\//)
  }
  for (const url of ['/explore', '/search', '/home', '/login', '/signup', '/signup/code', '/policies/terms', '/r/abc', '/unavailable', '/u/ali/followers', '/some/where']) assert.equal(firstRewrite(url).destination, '/index.html', `${url} stays the SPA`)
  for (const url of ['/api/v1/public/reels', '/api/v1/media/x.mp4', '/api/ssr']) assert.ok(isBackend(firstRewrite(url)), url)
  for (const url of ['/uploads/a.png']) assert.ok(isBackend(firstRewrite(url)), url)
  for (const url of ['/assets/index-abc.js', '/favicon.svg', '/ika-logo.png']) assert.equal(firstRewrite(url), undefined, `${url} is a file: no rewrite`)
})

test('every page rewrite passes the matched parts on, and the function (not a rewrite) answers /api/ssr', () => {
  for (const r of vercel.rewrites.filter(isSsr)) {
    const names = [...r.source.matchAll(/:([A-Za-z]+)/g)].map(m => m[1])
    const dest = r.destination.split('?path=')[1]
    for (const n of names) assert.ok(dest.includes(`:${n}`), `${r.source}: :${n} reaches the function`)
  }
  assert.ok(existsSync(join(ROOT, 'api', 'ssr.js')), 'api/ssr.js exists, so the filesystem answers /api/ssr before the /api/:path* rewrite')
  assert.deepEqual(readdirSync(join(ROOT, 'api')), ['ssr.js'])
  assert.deepEqual(vercel.functions['api/ssr.js'].includeFiles, 'dist/index.html')
})

test('the function is a thin wrapper: it reads ?path=, calls the renderer, and sets only what the renderer returned', () => {
  const src = readFileSync(join(ROOT, 'api', 'ssr.js'), 'utf8')
  assert.match(src, /from '\.\.\/ssr\/handle\.js'/)
  assert.match(src, /searchParams\.get\('path'\)/)
  assert.ok(!/setHeader\('Set-Cookie'|cookie:/i.test(src))
  assert.ok(src.split('\n').length < 30)
})

test('headers: sitemaps and robots get the one-hour edge cache; every existing header survives', () => {
  const by = (s) => vercel.headers.find(h => h.source === s)
  for (const s of ['/robots.txt', '/sitemap-index.xml', '/sitemap-:kind(posts|profiles)-:n(\\d+).xml']) assert.deepEqual(by(s).headers, [{ key: 'Cache-Control', value: 'public, max-age=0, s-maxage=3600' }], s)
  assert.deepEqual(by('/assets/(.*)').headers, [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }])
  assert.ok(by('/index.html') && by('/(ika-logo.png|favicon.svg|icons.svg)') && by('/(brand|sounds)/(.*)'))
  assert.equal(vercel.outputDirectory, 'dist'); assert.equal(vercel.framework, 'vite'); assert.equal(vercel.buildCommand, 'npm run build')
})

test('ssr/ is plain ES modules: no React DOM, no framework, no build-tool import, no console logging of requests', () => {
  for (const f of readdirSync(join(ROOT, 'ssr'))) {
    const src = readFileSync(join(ROOT, 'ssr', f), 'utf8')
    assert.ok(!/from 'react-dom|from 'react-router|from 'vite|import\.meta\.env/.test(src), f)
    assert.ok(!/console\.(log|info|warn|error)/.test(src), `${f} logs nothing`)
  }
})

test('template loader: the bundled dist/index.html first; else a fetch of OUR OWN origin (never the request host); cached; else null', async () => {
  const good = '<html><head></head><body><div id="root"></div></body></html>'
  const reads = []
  const bundled = createTemplateLoader({ cwd: '/app', read: async (p) => { reads.push(p); return good }, fetchImpl: async () => { throw new Error('no network') } })
  assert.equal(await bundled(), good); assert.equal(await bundled(), good)
  assert.equal(reads.length, 1, 'read once, then kept')
  assert.equal(reads[0], '/app/dist/index.html')

  const calls = []
  const fetchImpl = async (url) => { calls.push(url); return { status: 200, text: async () => good } }
  const viaFetch = createTemplateLoader({ cwd: '/app', env: { VERCEL_URL: 'nibras-abc.vercel.app' }, read: async () => { throw new Error('ENOENT') }, fetchImpl, now: () => 1000 })
  assert.equal(await viaFetch(), good); assert.equal(await viaFetch(), good)
  assert.deepEqual(calls, ['https://nibras-abc.vercel.app/index.html'], 'fetched once, cached 60 s')

  const nowhere = createTemplateLoader({ cwd: '/app', env: {}, read: async () => { throw new Error('ENOENT') }, fetchImpl })
  assert.equal(await nowhere(), null)
  const hostile = createTemplateLoader({ cwd: '/app', env: { VERCEL_URL: 'evil.com/x?y' }, read: async () => { throw new Error('ENOENT') }, fetchImpl })
  assert.equal(await hostile(), null)
  const junk = createTemplateLoader({ cwd: '/app', env: { VERCEL_URL: 'a.vercel.app' }, read: async () => '<html>no root</html>', fetchImpl: async () => ({ status: 200, text: async () => '<html>no root</html>' }) })
  assert.equal(await junk(), null, 'a template without the root element is refused')
  assert.match(FALLBACK_TEMPLATE, /<div id="root"><\/div>/)
})

test('classify: one table for page kinds; malformed and unknown handled', () => {
  assert.deepEqual(classify('/reels/abc'), { type: 'reel', id: 'abc' })
  assert.deepEqual(classify('/reels'), { type: 'reels' })
  assert.deepEqual(classify('/p/0b7a3a34-1d3f-4c79-8a55-3c1f3e5a9b01'), { type: 'post', id: '0b7a3a34-1d3f-4c79-8a55-3c1f3e5a9b01' })
  assert.deepEqual(classify('/p/AbCdEf-ghIJKL_12'), { type: 'link' })
  assert.deepEqual(classify('/posts/abc'), { type: 'post', id: 'abc' })
  assert.deepEqual(classify('/u/ali.hasan'), { type: 'profile', username: 'ali.hasan' })
  assert.deepEqual(classify('/u/0b7a3a34-1d3f-4c79-8a55-3c1f3e5a9b01'), { type: 'missing' })
  assert.deepEqual(classify('/tags/%D8%B5%D9%84%D8%A7%D8%A9'), { type: 'tag', tag: 'صلاة' })
  assert.deepEqual(classify('/tag/fiqh/'), { type: 'tag', tag: 'fiqh' })
  assert.deepEqual(classify('/about'), { type: 'info', page: 'about' })
  assert.equal(classify('/chats').type, 'gate'); assert.equal(classify('/reels/watched').type, 'gate'); assert.equal(classify('/admin/moderation').type, 'gate')
  assert.equal(classify('/reels/a%2fb').type, 'missing'); assert.equal(classify('/u/..').type, 'missing'); assert.equal(classify('/shop/1').type, 'missing')
  assert.equal(classify('/zzz').type, 'shell'); assert.equal(classify('').type, 'shell'); assert.equal(classify(undefined).type, 'shell')
})

test('language helpers: q-values, wildcard, bad cookie encodings', () => {
  assert.deepEqual(acceptedTags('en;q=0.3, ar;q=0.9, *;q=0.1, fr;q=0'), ['ar', 'en'])
  assert.equal(cookieValue('x=1; ika_lang=%E0%A4%A', 'ika_lang'), null)
  assert.equal(pickLang({ cookie: 'ika_lang=kmr' }), 'kmr')
  assert.equal(pickLang({}), 'en')
})
