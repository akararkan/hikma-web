// Guest mode, owners (docs/guest/BRIEF.md 5.2, AC20): the two switches in Settings > Privacy and the one-time notice.
// API calls against a fake fetch (path, method, partial body), the switch rules, the notice decision, the strings, and privacy
// (nothing logs). No network, no real storage.
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()
localStorage.setItem('ika_mock', 'off')

const { api } = await import('../src/api/index.js')
const S = await import('../src/lib/guest/ownerSwitches.js')
const N = await import('../src/lib/guest/guestNotice.js')
const { OWNER_GUEST_STRINGS, ownerGuestText, ownerGuestKeysOf } = await import('../src/lib/ownerGuestStrings.js')
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')

let calls = []
let answer = () => ({ status: 200, body: {} })
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : undefined })
  const a = await answer(String(url), init)
  return new Response(JSON.stringify(a.body ?? {}), { status: a.status, headers: { 'Content-Type': 'application/json' } })
}
beforeEach(() => { calls = []; answer = () => ({ status: 200, body: {} }); N.resetNotice() })
const path = (c) => new URL(c.url, 'http://x').pathname

/* ---------- API ---------- */
test('the discovery client reads both switches and writes ONE key per call (partial PUT)', async () => {
  answer = () => ({ status: 200, body: { guestVisible: true, searchIndexable: true } })
  await api.settings.discovery.get()
  await api.settings.discovery.setGuestVisible(false)
  await api.settings.discovery.setSearchIndexable(false)
  assert.deepEqual(calls.map(c => [c.method, path(c), c.body]), [
    ['GET', '/api/v1/settings/discovery', undefined],
    ['PUT', '/api/v1/settings/discovery', { guestVisible: false }],
    ['PUT', '/api/v1/settings/discovery', { searchIndexable: false }],
  ])
})

test('the notice is read from GET /me/onboarding and closed with POST /me/guest-notice/ack', async () => {
  answer = () => ({ status: 200, body: { step: null, guestNotice: { needed: true } } })
  const res = await api.onboarding.step()
  assert.equal(res.guestNotice.needed, true)
  await api.settings.guestNotice.ack()
  assert.deepEqual(calls.map(c => [c.method, path(c)]), [['GET', '/api/v1/me/onboarding'], ['POST', '/api/v1/me/guest-notice/ack']])
})

/* ---------- switch rules ---------- */
test('a public account with both on: both rows on and enabled, no note', () => {
  const v = S.ownerSwitchView({ data: { guestVisible: true, searchIndexable: true }, privateAccount: false })
  assert.deepEqual(v, { guestOn: true, searchOn: true, guestDisabled: false, searchDisabled: false, note: '' })
})

test('guest off: the search row is off and disabled, with the explanation', () => {
  const v = S.ownerSwitchView({ data: { guestVisible: false, searchIndexable: true }, privateAccount: false })
  assert.equal(v.guestOn, false); assert.equal(v.guestDisabled, false)
  assert.equal(v.searchOn, false); assert.equal(v.searchDisabled, true)
  assert.equal(v.note, 'needsGuest')
})

test('a private account: both rows off and disabled, with the private line', () => {
  const v = S.ownerSwitchView({ data: { guestVisible: true, searchIndexable: true }, privateAccount: true })
  assert.deepEqual(v, { guestOn: false, searchOn: false, guestDisabled: true, searchDisabled: true, note: 'private' })
  assert.equal(S.tapIgnored('guestVisible', v), true)
  assert.equal(S.tapIgnored('searchIndexable', v), true)
  assert.equal(ownerGuestText('private.note'), "Private accounts are never shown to people who aren't signed in")
})

test('an unknown private state or a missing field reads as the default (on, not private)', () => {
  assert.equal(S.ownerSwitchView({ data: {}, privateAccount: undefined }).guestOn, true)
  assert.equal(S.ownerSwitchView({ data: null, privateAccount: undefined }).searchDisabled, false)
})

test('switchPatch sends one key; an unknown key throws', () => {
  assert.deepEqual(S.switchPatch('guestVisible', false), { guestVisible: false })
  assert.deepEqual(S.switchPatch('searchIndexable', 1), { searchIndexable: true })
  assert.throws(() => S.switchPatch('indexable', true))
})

test('optimistic update: turning guest off shows search off too, and the old object is untouched', () => {
  const before = { guestVisible: true, searchIndexable: true, byQr: true }
  const next = S.applyOptimistic(before, { guestVisible: false })
  assert.deepEqual(next, { guestVisible: false, searchIndexable: false, byQr: true })
  assert.equal(before.guestVisible, true)
  assert.deepEqual(S.applyOptimistic(before, { searchIndexable: false }), { guestVisible: true, searchIndexable: false, byQr: true })
})

/* ---------- the notice decision ---------- */
test('only an exact needed:true shows the notice', () => {
  const base = { step: null, pathname: '/' }
  assert.equal(N.noticeVisible({ ...base, needed: true }), true)
  for (const needed of [false, undefined, null, 'true', 1]) assert.equal(N.noticeVisible({ ...base, needed }), false, String(needed))
})

test('never when already closed, during an onboarding step, or on a sign-up page', () => {
  assert.equal(N.noticeVisible({ needed: true, step: null, pathname: '/', acked: true }), false)
  assert.equal(N.noticeVisible({ needed: true, step: 'interests', pathname: '/' }), false)
  assert.equal(N.noticeVisible({ needed: true, step: null, pathname: '/signup/interests' }), false)
  assert.equal(N.noticeVisible({ needed: true, step: null, pathname: '/signup/phone' }), false)
  assert.equal(N.noticeVisible({ needed: true, step: null, pathname: '/reels', hiddenPath: N.noticeHiddenPath('/reels') }), false)
  assert.equal(N.noticeVisible({ needed: true, step: null, pathname: '/settings/privacy' }), true)
})

test('the store: feeding the answer, closing, and failing quiet', () => {
  assert.equal(N.getNotice().needed, undefined)
  N.feedNotice({ step: null, guestNotice: { needed: true } })
  assert.equal(N.getNotice().needed, true)
  assert.equal(N.isNoticeSettled(), false)           // still waiting: a reload asks again
  let hits = 0
  const off = N.subscribeNotice(() => { hits++ })
  N.closeNotice()
  assert.equal(N.noticeVisible({ ...N.getNotice(), pathname: '/' }), false)
  assert.equal(N.isNoticeSettled(), true)            // closed: no more questions this session
  assert.ok(hits >= 1); off()
  N.resetNotice()
  N.feedNotice(undefined)                            // a failed or old-server answer
  assert.equal(N.noticeVisible({ ...N.getNotice(), pathname: '/' }), false)
  N.resetNotice()
  N.feedNotice({ step: 'avatar', guestNotice: { needed: false } })
  assert.equal(N.isNoticeSettled(), true)
})

test('one question per page load', () => {
  assert.equal(N.noticeAsked(), false)
  N.markNoticeAsked()
  assert.equal(N.noticeAsked(), true)
  N.resetNotice()
  assert.equal(N.noticeAsked(), false)
})

/* ---------- strings ---------- */
test('the texts are the brief\'s, English only, none empty, a missing key shows nothing', () => {
  assert.deepEqual(Object.keys(OWNER_GUEST_STRINGS), ['en'])
  for (const k of ownerGuestKeysOf()) assert.ok(ownerGuestText(k).trim().length > 3, k)
  assert.equal(ownerGuestText('guest.title'), "Show my profile and posts to people who aren't signed in")
  assert.equal(ownerGuestText('search.title'), 'Let search engines show my profile and posts')
  assert.equal(ownerGuestText('timing'), 'Takes effect within a minute')
  assert.equal(ownerGuestText('notice.text'), "People who aren't signed in can now see your public profile and posts. Change this in Settings.")
  assert.equal(ownerGuestText('notice.open'), 'Open settings')
  assert.equal(ownerGuestText('notice.gotIt'), 'Got it')
  assert.equal(ownerGuestText('nope'), '')
})

test('every key the two components ask for exists', () => {
  for (const f of ['src/components/settings/GuestVisibilityCard.jsx', 'src/components/GuestNoticeHost.jsx']) {
    const keys = [...read(f).matchAll(/\bt\('([^']+)'/g)].map(m => m[1])
    assert.ok(keys.length > 0, f)
    for (const k of keys) assert.ok(OWNER_GUEST_STRINGS.en[k], `${f}: ${k}`)
  }
})

/* ---------- privacy and shape ---------- */
test('nothing logs, and the cards are square (no pills, no round corners)', () => {
  for (const f of ['src/lib/guest/ownerSwitches.js', 'src/lib/guest/guestNotice.js', 'src/lib/ownerGuestStrings.js', 'src/components/settings/GuestVisibilityCard.jsx', 'src/components/GuestNoticeHost.jsx']) {
    const src = read(f)
    assert.doesNotMatch(src, /console\.(log|info|warn|error|debug)/, f)
    assert.doesNotMatch(src, /rounded-(full|pill|xl|2xl|3xl|lg|md)\b/, f)
  }
  assert.match(read('src/components/GuestNoticeHost.jsx'), /rounded-card/)
})

test('the notice is mounted in the member shell and fed by the one onboarding request', () => {
  assert.match(read('src/components/Layout.jsx'), /<GuestNoticeHost\/>/)
  const hook = read('src/components/nibras/onboarding/useOnboardingResume.js')
  assert.match(hook, /feedNotice\(res\)/)
  assert.equal((hook.match(/api\.onboarding\.step\(/g) || []).length, 1)
  assert.match(read('src/components/settings/PrivacyPanel.jsx'), /<GuestVisibilityCard\/>/)
})
