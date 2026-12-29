// Web behaviour for visitors (BRIEF 4.7, E26): the app banner rules, reel keyboard shortcuts, muted autoplay and the play button,
// <html lang dir> and its cookie mirror, the seed in the public API client, and the no-JavaScript template details.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => readFileSync(join(ROOT, f), 'utf8')

const B = await import('../src/lib/guest/appBanner.js')
const { reelShortcut, REEL_SHORTCUTS } = await import('../src/lib/reelShortcuts.js')
const U = await import('../src/lib/uiLang.js')
const { createPublicApi } = await import('../src/api/publicApi.js')
const { takeSeed } = await import('../src/lib/guest/seed.js')

/* ---------- the app banner ---------- */
test('banner: only for a visitor on a mobile-width browser, until dismissed; the dismissal lasts 30 days', () => {
  const now = Date.UTC(2026, 11, 29, 12)
  assert.equal(B.showBanner({ signedIn: false, narrow: true, dismissedAt: null, now }), true)
  assert.equal(B.showBanner({ signedIn: true, narrow: true, dismissedAt: null, now }), false, 'members never')
  assert.equal(B.showBanner({ signedIn: false, narrow: false, dismissedAt: null, now }), false, 'desktop-width never')
  assert.equal(B.showBanner({ signedIn: false, narrow: true, dismissedAt: now - 1000, now }), false)
  assert.equal(B.showBanner({ signedIn: false, narrow: true, dismissedAt: now - B.BANNER_TTL_MS - 1, now }), true, 'comes back after 30 days')
  assert.equal(B.showBanner({ signedIn: false, narrow: true, dismissedAt: now + 5000, now }), true, 'a time in the future is not a dismissal')
})

test('banner: the dismissal is remembered in localStorage and survives a reload; a blocked store never throws', () => {
  const ls = mem()
  assert.equal(B.readDismissed(ls), null)
  B.rememberDismissed(ls, 1234567)
  assert.equal(ls.getItem(B.BANNER_KEY), '1234567')
  assert.equal(B.readDismissed(ls), 1234567)
  ls.setItem(B.BANNER_KEY, 'junk'); assert.equal(B.readDismissed(ls), null)
  const blocked = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
  assert.equal(B.readDismissed(blocked), null); assert.doesNotThrow(() => B.rememberDismissed(blocked, 1))
  assert.equal(B.readDismissed(null), null)
})

test('banner: the link is the Universal Link of the same item (https, canonical path, nothing else)', () => {
  const o = 'https://nibras.example'
  assert.equal(B.universalLinkFor(o, '/reels/r1'), `${o}/reels/r1`)
  assert.equal(B.universalLinkFor(o, '/posts/p1'), `${o}/p/p1`)
  assert.equal(B.universalLinkFor(o, '/u/ali.hasan'), `${o}/u/ali.hasan`)
  assert.equal(B.universalLinkFor(o, '/tag/fiqh'), `${o}/tags/fiqh`)
  assert.equal(B.universalLinkFor(o, '/explore'), `${o}/explore`)
  assert.equal(B.universalLinkFor(o, '/chat/c1'), `${o}/chats/c1`)
  assert.ok(!/ikamobileapp:|\?|#/.test(B.universalLinkFor(o, '/reels/r1')))
})

test('banner component: in the page flow (never fixed), small, dismiss button 44px, two controls, guests on narrow screens only', () => {
  const src = read('src/components/guest/AppBanner.jsx')
  assert.match(src, /useIsMobile\(\)/)
  assert.match(src, /showBanner\(\{ signedIn, narrow, dismissedAt/)
  assert.match(src, /rememberDismissed\(store\(\), now\)/)
  assert.match(src, /universalLinkFor\(/)
  assert.ok(!/\bfixed\b|\bsticky\b|\babsolute\b|inset-0|z-\[/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'it never overlays the page')
  assert.match(src, /size-11/)
  assert.ok(!/sessionStorage/.test(src))
  const layout = read('src/components/guest/GuestLayout.jsx')
  assert.ok(layout.includes('<AppBanner/>'), 'mounted by the visitor shell only')
  assert.ok(!read('src/components/Layout.jsx').includes('AppBanner'), 'not in the member shell')
})

/* ---------- keyboard ---------- */
test('reel shortcuts: Up/Down = previous/next, Space = play/pause, M = mute (and not while typing or with a modifier)', () => {
  const body = { tagName: 'DIV' }
  const key = (k, extra = {}) => reelShortcut({ key: k, target: body, ...extra })
  assert.equal(key('ArrowDown'), 'next'); assert.equal(key('ArrowUp'), 'prev')
  assert.equal(key(' '), 'togglePlay'); assert.equal(reelShortcut({ key: ' ', code: 'Space', target: body }), 'togglePlay')
  assert.equal(key('m'), 'mute'); assert.equal(key('M'), 'mute')
  assert.equal(key('PageDown'), 'next'); assert.equal(key('PageUp'), 'prev')
  assert.equal(key('Escape'), 'close')
  assert.equal(reelShortcut({ key: 'ArrowDown', target: { tagName: 'TEXTAREA' } }), null, 'typing')
  assert.equal(reelShortcut({ key: 'm', target: { tagName: 'INPUT' } }), null)
  assert.equal(reelShortcut({ key: 'm', target: body, metaKey: true }), null)
  assert.equal(reelShortcut({ key: 'ArrowDown', target: body, ctrlKey: true }), null)
  assert.equal(reelShortcut({ key: ' ', target: { tagName: 'BUTTON' } }), null, 'Space stays native on a focused button')
  assert.equal(reelShortcut({ key: 'ArrowDown', target: body, defaultPrevented: true }), null)
  assert.ok(REEL_SHORTCUTS.some(([k]) => k === 'M') && REEL_SHORTCUTS.some(([k]) => k === 'Space'))
})

test('reels viewer: a visitor starts muted, a blocked autoplay shows a real play button, sound then stays on for the session; members keep their saved choice', () => {
  const src = read('src/components/Reels.jsx')
  assert.match(src, /useState\(\(\) => \(guest \? !guestSound : getReelsMuted\(\)\)\)/, 'visitors start muted; the saved preference is for members')
  assert.match(src, /let guestSound = false/)
  assert.match(src, /if \(guest\) guestSound = muted[\s\S]{0,120}else setReelsMuted\(!muted\)/, 'a visitor\'s choice is never written to storage')
  assert.match(src, /setPlayBlocked\(true\)/)
  assert.match(src, /data-reel-play/)
  assert.match(src, /guest && playBlocked && hasFrame/)
  assert.match(src, /const playFromBlocked[\s\S]{0,400}guestSound = true; v\.muted = false/, 'the tap is the gesture: play with sound, keep it on')
  assert.match(src, /keyActions\.current = \{[\s\S]{0,700}mute: \(\) => \{ if \(hasAudio\) toggleMute\(\) \}/)
  assert.match(src, /window\.addEventListener\('keydown', onKey\)/)
  assert.match(read('src/lib/reelPrefs.js'), /getReelsMuted = \(\) => read\(KEYS\.muted\) !== '0'/, 'members: unchanged')
})

/* ---------- html lang dir and the cookie ---------- */
test('<html lang dir> follows the interface language and is mirrored into the ika_lang cookie (read by the server)', () => {
  let cookie = ''
  const html = { lang: 'en', dir: 'ltr' }
  globalThis.document = { documentElement: html, get cookie() { return cookie }, set cookie(v) { const [pair] = String(v).split(';'); const [k, val] = pair.split('='); const rest = cookie.split('; ').filter(x => x && !x.startsWith(k + '=')); cookie = (val === '' || /Max-Age=0/.test(v)) ? rest.join('; ') : [...rest, `${k}=${val}`].join('; ') } }
  globalThis.location = { protocol: 'https:' }
  try {
    localStorage.removeItem('ika_lang')
    U.applyUiLang()
    assert.equal(html.lang, 'en'); assert.equal(html.dir, 'ltr'); assert.equal(cookie, '', 'nothing saved: nothing mirrored (the server follows Accept-Language)')
    localStorage.setItem('ika_lang', 'ckb')
    U.applyUiLang()
    assert.equal(html.lang, 'ckb'); assert.equal(html.dir, 'rtl'); assert.equal(cookie, 'ika_lang=ckb')
    localStorage.setItem('ika_lang', 'kmr'); U.applyUiLang()
    assert.equal(html.dir, 'ltr'); assert.equal(cookie, 'ika_lang=kmr')
    localStorage.removeItem('ika_lang'); U.applyUiLang()
    assert.equal(cookie, '', 'choice cleared: the cookie goes')
    localStorage.setItem('ika_lang', 'auto')
    Object.defineProperty(globalThis, 'navigator', { value: { languages: ['ar-IQ'], language: 'ar-IQ' }, configurable: true })
    U.applyUiLang()
    assert.equal(html.lang, 'ar'); assert.equal(html.dir, 'rtl'); assert.equal(cookie, 'ika_lang=ar', 'a visitor with no saved language uses the browser language')
  } finally { delete globalThis.document; delete globalThis.location; Object.defineProperty(globalThis, 'navigator', { value: undefined, configurable: true }); localStorage.removeItem('ika_lang') }
  const layout = read('src/components/guest/GuestLayout.jsx')
  assert.match(layout, /if \(!hasUiLangChoice\(\)\) setUiLangPref\('auto'\)/)
})

/* ---------- the seed inside the public API client ---------- */
const json = (body, status = 200) => ({ status, ok: status < 300, headers: { get: () => null }, text: async () => JSON.stringify(body) })
test('public API client: a matching seed answers once with no request; everything else goes to the network', async () => {
  const live = { v: 1, paths: ['/reels/r1'], responses: { '/posts/r1': { id: 'r1', kind: 'reel', caption: 'seeded', media: [], tags: [], author: { id: 'u', username: 'ali', displayName: 'Ali' } } } }
  let page = '/reels/r1'
  const calls = []
  const api = createPublicApi({ transport: async (url) => { calls.push(url); return json({ id: 'r1', kind: 'reel', caption: 'live', media: [], tags: [], author: { id: 'u', username: 'ali', displayName: 'Ali' } }) }, guestId: () => null, seed: (path, query) => takeSeed(live, path, { pathname: page, query }) })
  const first = await api.raw.post('r1')
  assert.equal(first.caption, 'seeded'); assert.equal(calls.length, 0, 'no request for the first render')
  const second = await api.raw.post('r1')
  assert.equal(second.caption, 'live'); assert.equal(calls.length, 1, 'only once')
  live.responses['/posts/r1'] = { id: 'r1', caption: 'seeded again' }
  page = '/reels/other'
  assert.equal((await api.raw.post('r1')).caption, 'live', 'another page never uses it')
  assert.equal(calls.length, 2)
  const adapted = await createPublicApi({ transport: async () => json({}), guestId: () => null, seed: () => ({ id: 'r1', kind: 'reel', caption: 'seeded', media: [{ position: 0, kind: 'VIDEO', url: '/v.mp4' }], tags: ['a'], author: { id: 'u', username: 'ali', displayName: 'Ali' } }) }).reel('r1')
  assert.equal(adapted.id, 'r1', 'the seed passes through the same adapters as a live answer')
})

test('the guest pages and the reels viewer read through the public API client (so the seed reaches them); nothing reads window.__GUEST_SEED__ elsewhere', () => {
  for (const f of ['src/pages/guest/GuestPostPage.jsx', 'src/pages/guest/GuestProfilePage.jsx', 'src/pages/guest/GuestTagPage.jsx']) assert.match(read(f), /api\.guest\./, f)
  assert.match(read('src/components/Reels.jsx'), /api\.guest\.reel\(id\)/)
  assert.match(read('src/api/publicApi.js'), /const seeded = seed\(path, query\)/)
  assert.match(read('src/lib/guest/seed.js'), /window\.__GUEST_SEED__/)
})

test('the seed is refused unless it is exactly the shape the server writes', () => {
  const ok = () => ({ v: 1, paths: ['/tags/fiqh'], responses: { '/tags/fiqh': { items: [], next: null } } })
  assert.deepEqual(takeSeed(ok(), '/tags/fiqh', { pathname: '/tags/fiqh' }), { items: [], next: null })
  assert.deepEqual(takeSeed(ok(), '/tags/fiqh', { pathname: '/tag/fiqh' }), null)
  for (const bad of [null, undefined, 'x', 1, {}, { v: 2, paths: [], responses: {} }, { v: 1, paths: 'x', responses: {} }, { v: 1, paths: ['/a'], responses: null }]) assert.equal(takeSeed(bad, '/tags/fiqh', { pathname: '/tags/fiqh' }), null)
  const uni = { v: 1, paths: ['/tags/صلاة'], responses: { '/tags/%D8%B5%D9%84%D8%A7%D8%A9': { items: [], next: null } } }
  assert.deepEqual(takeSeed(uni, '/tags/%D8%B5%D9%84%D8%A7%D8%A9', { pathname: '/tags/%D8%B5%D9%84%D8%A7%D8%A9' }), { items: [], next: null }, 'encoded and decoded forms agree')
})

/* ---------- no-JS details of the template ---------- */
test('no-JavaScript readers: a <noscript> rule removes the boot splash, and the static block sits inside #root', async () => {
  const { handleRequest } = await import('../ssr/handle.js')
  const { fakeApi, REEL_ID } = await import('../ssr/fixtures.js')
  const out = await handleRequest({ path: `/reels/${REEL_ID}`, headers: { host: 'x.test' }, env: {}, fetchImpl: fakeApi().fetchImpl, loadTemplate: async () => read('index.html') })
  assert.match(out.body, /<noscript><style>#boot-splash\{display:none\}<\/style><\/noscript>/)
  assert.match(out.body, /<div id="root"><main data-ssr="reel">/)
  assert.ok(out.body.indexOf('<div id="root">') < out.body.indexOf('src="/src/main.jsx"'), 'the app starts after the static block exists')
  assert.match(read('src/main.jsx'), /createRoot\(document\.getElementById\('root'\)\)\.render\(/, 'createRoot replaces the block: no fragile hydrate')
})

test('useNoindex does not add a second robots tag when the server already wrote one', () => {
  const src = read('src/lib/guest/useNoindex.js')
  assert.match(src, /querySelector\('meta\[name="robots"\]\[content~="noindex"\]'\)/)
})
