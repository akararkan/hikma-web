// AC19: hostile return paths all end at /reels — checked through the REAL code paths the web uses to accept a "where next":
// the login page's `from` (returnFromState), a share link's destination, the gate's saved return path, a stored intent, the banner's
// link, and the server renderer's own route table. Plus a source scan: no other place reads a router `from` or a ?next / ?returnTo.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()

const R = await import('../src/lib/guest/returnPath.js')
const P = await import('../src/lib/guest/paths.js')
const { createGuestStore } = await import('../src/lib/guest/guestStore.js')
const { parseIntent, buildIntent } = await import('../src/lib/guest/guest.js')
const { universalLinkFor } = await import('../src/lib/guest/appBanner.js')
const { destinationOf } = await import('../src/lib/notify/links.js')
const { classify } = await import('../ssr/routes.js')

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const HOSTILE = ['//evil.com', 'https://evil.com', 'http://evil.com/x', '/\\evil.com', '%2f%2fevil.com', '/%2f%2fevil.com', 'javascript:alert(1)', '/u/..%2f..', '/\\/evil.com', '///evil.com', '/..//evil.com', '/reels/..%2f..%2fevil', '\\\\evil.com', 'data:text/html,x', '/u/ali%00', '/reels/%0d%0aLocation:%20evil', 'evil.com', '', '   ', '/<script>', '/reels/a b', '/ünï', '/u/' + 'a'.repeat(400)]

test('the login page: every hostile router `from` (as a path string or as a location) ends at /reels', () => {
  for (const h of HOSTILE) {
    if (h) assert.equal(R.returnFromState(h), '/reels', `string ${JSON.stringify(h).slice(0, 40)}`)
    assert.equal(R.returnFromState({ pathname: h, search: '' }), '/reels', `location ${JSON.stringify(h).slice(0, 40)}`)
    assert.ok(['/reels/x', '/reels'].includes(R.returnFromState({ pathname: '/reels/x', search: `?focus=${h}` })), 'a hostile focus value is dropped (or the whole thing is refused)')
    assert.equal(R.webReturnTo(h), '/reels')
  }
  assert.equal(R.returnFromState({ pathname: '/u/..%2f..', search: '' }), '/reels')
  assert.equal(R.returnFromState({}), '/reels'); assert.equal(R.returnFromState(42), '/reels')
})

test('the login page: an honest `from` keeps the place a member was sent from (incl. the web-only addresses)', () => {
  assert.equal(R.returnFromState(undefined), '/')
  assert.equal(R.returnFromState({ pathname: '/', search: '' }), '/')
  assert.equal(R.returnFromState({ pathname: '/reels/abc', search: '?focus=comment' }), '/reels/abc?focus=comment')
  assert.equal(R.returnFromState({ pathname: '/posts/p1', search: '' }), '/posts/p1')
  assert.equal(R.returnFromState({ pathname: '/tag/fiqh', search: '' }), '/tag/fiqh')
  assert.equal(R.returnFromState({ pathname: '/u/ali.hasan', search: '' }), '/u/ali.hasan')
  assert.equal(R.returnFromState({ pathname: '/u/0b7a3a34-1d3f-4c79-8a55-3c1f3e5a9b01', search: '' }), '/u/0b7a3a34-1d3f-4c79-8a55-3c1f3e5a9b01')
  for (const p of ['/qna', '/qna/q1', '/research/r1', '/chat', '/chat/c1', '/chat/join/tok', '/notifications', '/activity', '/saved', '/settings/security', '/profile', '/people', '/follow-requests', '/stories/u1', '/create/reel', '/admin/moderation', '/reels/watched']) assert.equal(R.returnFromState({ pathname: p, search: '' }), p, p)
  assert.equal(R.returnFromState({ pathname: '/qna/q1', search: '?x=1&focus=nope' }), '/qna/q1', 'only a known ?focus= survives')
  assert.equal(R.parseWebRoute('/reels/watched').open, false, 'reels/watched is not read as a reel')
})

test('a share link: whatever destination the server sends is checked before it becomes the login return path', () => {
  assert.equal(R.returnFromState(destinationOf({ available: true, contentType: 'POST', contentId: 'p1' })), '/posts/p1')
  assert.equal(R.returnFromState(destinationOf({ available: true, contentType: 'REEL', contentId: 'r1' })), '/reels/r1')
  assert.equal(R.returnFromState(destinationOf({ available: true, contentType: 'PROFILE', contentId: 'u1' })), '/u/u1')
  assert.equal(R.returnFromState(destinationOf({ available: true, contentType: 'POST', contentId: '../../evil' })), '/reels', 'a hostile id from the server is refused')
  assert.equal(R.returnFromState(destinationOf({ available: true, contentType: 'POST', contentId: '//evil.com' })), '/reels')
  assert.equal(R.returnFromState(destinationOf(null)), '/')
})

test('the gate: the saved return path and a stored intent are read back through the rules; edited storage is ignored or sent to /reels', () => {
  const t = Date.UTC(2026, 11, 29, 12)
  const mk = () => { const local = mem(), session = mem(); return { local, session, store: createGuestStore({ local, session, now: () => t, random: () => new Uint8Array(16) }) } }
  for (const h of HOSTILE) {
    const a = mk()
    a.store.saveReturn(h)
    assert.equal(a.store.takeReturn(), '/reels', `saveReturn ${JSON.stringify(h).slice(0, 30)}`)
    const b = mk()
    b.session.setItem('ika_guest_return', JSON.stringify({ v: 1, returnTo: h, createdAt: t }))   // storage edited by hand
    assert.ok([null, '/reels'].includes(b.store.takeReturn()), `takeReturn ${JSON.stringify(h).slice(0, 30)}`)
    const c = mk()
    const raw = JSON.stringify({ v: 1, action: 'like', target: { kind: 'reel', id: 'r1' }, returnTo: h, createdAt: t })
    c.session.setItem('ika_guest_intent', raw)
    const got = c.store.takeIntent()
    assert.ok(got === null || got.returnTo === '/reels', `intent ${JSON.stringify(h).slice(0, 30)}`)
    assert.equal(parseIntent(raw, t).ok === true ? parseIntent(raw, t).value.returnTo : '/reels', '/reels')
    const built = buildIntent('like', { kind: 'reel', id: 'r1' }, h, t)
    assert.ok(!built.ok || built.value.returnTo === '/reels')
  }
})

test('canonical addresses from the page (gate page, banner): returnToFor and the Universal Link never carry a foreign address', () => {
  for (const h of HOSTILE.filter(x => x !== '')) {   // an empty pathname is "/" (Home) by definition
    assert.equal(P.returnToFor(h, ''), '/reels', JSON.stringify(h).slice(0, 30))
    const link = universalLinkFor('https://nibras.example', h)
    assert.ok(link === 'https://nibras.example/reels', `${JSON.stringify(h).slice(0, 30)} → ${link}`)
  }
  assert.equal(universalLinkFor('https://evil.com/x', '/reels/a'), null, 'an origin with a path is not an origin')
  assert.equal(universalLinkFor('javascript:alert(1)', '/reels/a'), null)
})

test('the server renderer agrees: a hostile address is the one 404 (public heads) or the plain shell, never a redirect or an echo', () => {
  for (const h of ['/reels/..%2f..', '/u/..%2f..', '/reels/%2f%2fevil.com', '/p/%5Cevil.com']) assert.equal(classify(h).type, 'missing', h)
  for (const h of ['//evil.com', '/\\evil.com', 'https://evil.com']) assert.equal(classify(h).type, 'shell', h)
})

/* ---- source scan: no place reads a return path outside the checked helpers ---- */
const walk = (dir) => readdirSync(join(ROOT, dir)).flatMap(n => { const rel = join(dir, n); return statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : [rel] })
const SRC = walk('src').filter(f => /\.(jsx?|mjs)$/.test(f))
const read = (f) => readFileSync(join(ROOT, f), 'utf8')

test('source scan: the login page uses returnFromState, and nothing else reads a router `from` or a next / returnTo query', () => {
  const auth = read('src/pages/AuthPage.jsx')
  assert.match(auth, /const afterLogin = returnFromState\(loc\.state\?\.from\)/)
  assert.ok(!/from\.pathname|state\.from\./.test(auth), 'AuthPage never reads from.pathname itself')
  for (const f of SRC) {
    const src = read(f)
    if (f === 'src/lib/guest/returnPath.js') continue
    assert.ok(!/searchParams\.get\(['"](?:next|returnTo|return_to|redirect|redirectTo|continue|callback)['"]\)/.test(src), `${f} reads a return query parameter`)
    assert.ok(!/state\??\.from\??\.(?:pathname|search)/.test(src), `${f} reads a router from-location by hand`)
    assert.ok(!/(?:window\.)?location\.(?:href|assign|replace)\s*=(?!=)/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')) || /openInAppUrl|ikamobileapp/.test(src) || f.includes('/components/') || f.includes('/lib/'), `${f}: assigning location.href is reviewed by hand`)
  }
  for (const f of ['src/lib/signupFlow.js', 'src/pages/signup/SignupGate.jsx', 'src/pages/LinkPage.jsx', 'src/components/guest/GatePage.jsx', 'src/components/guest/GateHost.jsx']) {
    const src = read(f)
    assert.ok(!/(?:navigate|Navigate)[^;\n]*(?:searchParams|URLSearchParams)/.test(src), `${f}: navigation never takes its target from the URL query`)
  }
  assert.match(read('src/lib/guest/afterAuth.js'), /runReplay/)
  assert.match(read('src/lib/guest/guestStore.js'), /sanitizeReturnTo\(path\)/)
})
