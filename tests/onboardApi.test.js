// Personalise + contacts API client (src/api/onboarding.js) against a fake fetch: every endpoint's method, URL and body, that nothing
// is ever uploaded in bulk, and what each server error turns into. No network, no real storage. Nothing here prints a phone number.
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()
localStorage.setItem('ika_mock', 'off')

const { onboarding } = await import('../src/api/onboarding.js')
const { api } = await import('../src/api/index.js')
const { onboardErrorInfo } = await import('../src/lib/onboardFlow.js')
const { onboardErrorText } = await import('../src/lib/onboardStrings.js')

let calls = []
let answer = () => ({ status: 200, body: {} })
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : undefined, credentials: init.credentials })
  const a = await answer(String(url), init)
  if (a instanceof Error) throw a
  return new Response(a.status === 204 ? null : JSON.stringify(a.body ?? {}), { status: a.status, headers: { 'Content-Type': 'application/json' } })
}
beforeEach(() => { calls = []; answer = () => ({ status: 200, body: {} }) })

const NUMBER = '+9647501234567'

test('the client is part of the api barrel', () => { assert.equal(api.onboarding, onboarding) })

test('every endpoint: method, path and body exactly as docs/signup/API.md says', async () => {
  const table = [
    [() => onboarding.topics(), 'GET', '/api/v1/interests/topics', null],
    [() => onboarding.interests(), 'GET', '/api/v1/me/interests', null],
    [() => onboarding.saveInterests({ more: ['music', 'travel', 'cars'], less: ['gaming'] }), 'PUT', '/api/v1/me/interests', { more: ['music', 'travel', 'cars'], less: ['gaming'] }],
    [() => onboarding.step(), 'GET', '/api/v1/me/onboarding', null],
    [() => onboarding.setStep('avatar'), 'PUT', '/api/v1/me/onboarding', { step: 'avatar' }],
    [() => onboarding.setStep('done'), 'PUT', '/api/v1/me/onboarding', { step: 'done' }],
    [() => onboarding.contactsStatus(), 'GET', '/api/v1/me/contacts/status', null],
    [() => onboarding.contactsConsent({ syncEnabled: false, notifyJoined: false, discoverableBy: 'mutual' }), 'PUT', '/api/v1/me/contacts/consent', { syncEnabled: false, notifyJoined: false, discoverableBy: 'mutual' }],
    [() => onboarding.lookup({ phone: NUMBER, region: 'IQ' }), 'POST', '/api/v1/me/contacts/lookup', { phone: NUMBER, region: 'IQ' }],
    [() => onboarding.deleteContacts(), 'DELETE', '/api/v1/me/contacts', null],
    [() => onboarding.starterFollows(), 'GET', '/api/v1/me/starter-follows', null],
  ]
  for (const [run, method, path, body] of table) {
    calls = []
    answer = () => ({ status: 200, body: { ok: true } })
    await run()
    assert.equal(calls.length, 1, path)
    const c = calls[0]
    assert.equal(c.method, method, path)
    assert.ok(c.url.endsWith(path), `${c.url} ends with ${path}`)
    assert.equal(c.credentials, 'include', path)
    if (body) assert.deepEqual(c.body, body, path); else assert.equal(c.body, undefined, path)
  }
})

test('the consent call always sends all three fields as the right types; a missing flag is false', async () => {
  await onboarding.contactsConsent({ discoverableBy: 'nobody' })
  assert.deepEqual(calls[0].body, { syncEnabled: false, notifyJoined: false, discoverableBy: 'nobody' })
})

test('an empty choice is sent as two empty lists (it clears the choice)', async () => {
  await onboarding.saveInterests({})
  assert.deepEqual(calls[0].body, { more: [], less: [] })
})

test('the web never uploads an address book: no match, no edges, no sync call exists in the client', () => {
  assert.deepEqual(Object.keys(onboarding).sort(), ['contactsConsent', 'contactsStatus', 'deleteContacts', 'interests', 'lookup', 'saveInterests', 'setStep', 'starterFollows', 'step', 'topics'])
  const src = readFileSync(new URL('../src/api/onboarding.js', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//gu, '')
  assert.doesNotMatch(src, /contacts\/(?:match|edges|sync)|numbers\s*:/u)
})

test('the lookup sends ONE number: the body has exactly phone and region', async () => {
  answer = () => ({ status: 200, body: { message: 'If this person is on Nibras and allows it, they will appear.', results: [] } })
  const res = await onboarding.lookup({ phone: NUMBER, region: 'IQ' })
  assert.deepEqual(Object.keys(calls[0].body).sort(), ['phone', 'region'])
  assert.equal(typeof res.message, 'string')
})

test('answers come back as the server sent them', async () => {
  answer = () => ({ status: 200, body: { step: 'contacts' } })
  assert.equal((await onboarding.step()).step, 'contacts')
  answer = () => ({ status: 200, body: { step: null } })
  assert.equal((await onboarding.step()).step, null)
  answer = () => ({ status: 200, body: { edgesDeleted: 12 } })
  assert.equal((await onboarding.deleteContacts()).edgesDeleted, 12)
})

/* ---- errors ---- */
const fail = (status, errorCode, details) => { answer = () => ({ status, body: { status, errorCode, message: `server text ${errorCode}`, details } }) }
const caught = async (run) => { try { await run() } catch (e) { return e } throw new Error('expected a failure') }
const CASES = [
  [400, 'INTERESTS_INVALID', { code: 'too_few' }, 'interests', 'interests.too_few', () => onboarding.saveInterests({ more: ['music'], less: [] })],
  [400, 'INTERESTS_INVALID', { code: 'conflict' }, 'interests', 'interests.conflict', () => onboarding.saveInterests({ more: ['music'], less: ['music'] })],
  [400, 'INTERESTS_INVALID', { code: 'unknown_topic' }, 'interests', 'interests.unknown_topic', () => onboarding.saveInterests({ more: ['x'], less: [] })],
  [400, 'INTERESTS_INVALID', { code: 'brand_new' }, 'interests', 'api.INTERESTS_INVALID', () => onboarding.saveInterests({ more: [], less: [] })],
  [400, 'ONBOARDING_STEP_INVALID', undefined, 'step', 'api.ONBOARDING_STEP_INVALID', () => onboarding.setStep('nope')],
  [400, 'CONTACTS_MINOR', undefined, 'minor', 'api.CONTACTS_MINOR', () => onboarding.contactsConsent({ discoverableBy: 'everyone' })],
  [429, 'CONTACTS_BUDGET', { retryAfterMs: 3600000 }, 'rate', 'api.CONTACTS_BUDGET', () => onboarding.lookup({ phone: NUMBER, region: 'IQ' })],
  [403, 'CONTACTS_FLAGGED', undefined, 'flagged', 'api.CONTACTS_FLAGGED', () => onboarding.lookup({ phone: NUMBER, region: 'IQ' })],
  [400, 'VALIDATION_FAILED', undefined, 'other', 'api.VALIDATION_FAILED', () => onboarding.lookup({ phone: 'x', region: 'IQ' })],
]
for (const [status, code, details, kind, key, run] of CASES) {
  test(`error ${status} ${code}${details?.code ? ` (${details.code})` : ''} → ${key}`, async () => {
    fail(status, code, details)
    const info = onboardErrorInfo(await caught(run), 'lookup')
    assert.equal(info.kind, kind)
    assert.equal(info.key, key)
    const text = onboardErrorText(info)
    assert.ok(text.length > 8)
    assert.doesNotMatch(text, /INTERESTS_|CONTACTS_|ONBOARDING_|VALIDATION_|undefined|\{/u, 'never a raw code or placeholder')
    assert.doesNotMatch(text, /server text/u, 'the server message is not shown for these')
  })
}

test('the daily-limit sentence says tomorrow; a bare 429 reads as the lookup limit only for a lookup, and a generic 429 carries its wait', async () => {
  fail(429, 'CONTACTS_BUDGET', { retryAfterMs: 3 * 3600_000 })
  assert.match(onboardErrorText(onboardErrorInfo(await caught(() => onboarding.lookup({ phone: NUMBER, region: 'IQ' })), 'lookup')), /tomorrow/u)
  fail(429, 'RATE_LIMITED', { retryAfterMs: 3 * 3600_000 })
  assert.match(onboardErrorText(onboardErrorInfo(await caught(() => onboarding.step()))), /3 hours/u)
  answer = () => ({ status: 429, body: {} })
  const err = await caught(() => onboarding.lookup({ phone: NUMBER, region: 'IQ' }))
  assert.equal(onboardErrorInfo(err, 'lookup').key, 'api.CONTACTS_BUDGET')
  assert.equal(onboardErrorInfo(err).key, 'api.RATE_LIMITED')
})

test('network failure, 5xx and an unknown 4xx each get a calm sentence', async () => {
  answer = () => new TypeError('fetch failed')
  assert.equal(onboardErrorInfo(await caught(() => onboarding.step())).kind, 'network')
  answer = () => ({ status: 503, body: {} })
  assert.equal(onboardErrorInfo(await caught(() => onboarding.step())).kind, 'server')
  answer = () => ({ status: 418, body: { errorCode: 'TEAPOT' } })
  const info = onboardErrorInfo(await caught(() => onboarding.step()))
  assert.equal(info.key, 'api.UNKNOWN')
  assert.ok(onboardErrorText(info).length > 8)
  assert.equal(onboardErrorInfo(undefined).key, 'api.NETWORK')
})
