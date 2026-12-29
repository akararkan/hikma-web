// Phone sign-up API client (src/api/signup.js) against a fake fetch: every endpoint's method, URL and body, the headers that must
// (and must not) go out, and what each server error turns into. No network, no real storage. Nothing here prints a number, code or password.
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()
localStorage.setItem('ika_mock', 'off')          // the app's mock layer must not answer for us

const { signup } = await import('../src/api/signup.js')
const { errorInfo } = await import('../src/lib/signupFlow.js')
const { signupErrorText, SIGNUP_CODES } = await import('../src/lib/signupStrings.js')

let calls = []
let answer = () => ({ status: 200, body: {} })
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method, headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : undefined, credentials: init.credentials })
  const a = await answer(String(url), init)
  if (a instanceof Error) throw a
  return new Response(a.status === 204 ? null : JSON.stringify(a.body ?? {}), { status: a.status, headers: { 'Content-Type': 'application/json' } })
}
beforeEach(() => { calls = []; answer = () => ({ status: 200, body: {} }) })

const PHONE = '+9647501234567'
const SID = 'sess-1234567890'

test('every endpoint: method, path, body, cookies on, no token header', async () => {
  const table = [
    [() => signup.sendCode({ phone: PHONE, region: 'IQ' }), 'POST', '/api/v1/signup/phone', ['phone', 'region', 'device']],
    [() => signup.verifyCode({ phone: PHONE, region: 'IQ', code: '123456' }), 'POST', '/api/v1/signup/otp/verify', ['phone', 'region', 'code', 'device']],
    [() => signup.session(SID), 'GET', `/api/v1/signup/session/${SID}`, null],
    [() => signup.discard(SID), 'DELETE', `/api/v1/signup/session/${SID}`, null],
    [() => signup.saveName(SID, { first: 'Aso', last: 'Karim' }), 'PUT', '/api/v1/signup/name', ['sessionId', 'first', 'last']],
    [() => signup.saveBirthday(SID, '2000-02-29'), 'PUT', '/api/v1/signup/birthday', ['sessionId', 'birthDate']],
    [() => signup.checkUsername(SID, ['a.b']), 'POST', '/api/v1/signup/check-username', ['sessionId', 'candidates']],
    [() => signup.saveUsername(SID, 'aso.karim'), 'PUT', '/api/v1/signup/username', ['sessionId', 'username']],
    [() => signup.complete(SID, { password: 'correct horse battery', locale: 'en' }), 'POST', '/api/v1/signup/complete', ['sessionId', 'password', 'locale']],
  ]
  for (const [run, method, path, keys] of table) {
    calls = []
    answer = () => ({ status: method === 'DELETE' ? 204 : 200, body: { ok: true } })
    await run()
    assert.equal(calls.length, 1, path)
    const c = calls[0]
    assert.equal(c.method, method, path)
    assert.ok(c.url.endsWith(path), `${c.url} ends with ${path}`)
    assert.equal(c.credentials, 'include', path)
    assert.equal(c.headers.Authorization, undefined, `${path} must not send a token`)
    if (keys) assert.deepEqual(Object.keys(c.body).sort(), [...keys].sort(), path)
    else assert.equal(c.body, undefined, path)
  }
})

test('the device id is random, at least 16 characters, created once and sent on the two calls that need it', async () => {
  await signup.sendCode({ phone: PHONE, region: 'IQ' })
  await signup.verifyCode({ phone: PHONE, region: 'IQ', code: '000000' })
  const [a, b] = calls.map(c => c.body.device)
  assert.ok(a.length >= 16)
  assert.equal(a, b)
  assert.equal(localStorage.getItem('nibras:signup:device'), a)
})

test('the code is sent as six ASCII digits however it was typed (spaces, Arabic-Indic, Persian)', async () => {
  for (const typed of ['123 456', '١٢٣٤٥٦', '۱۲۳-۴۵۶', '12345678']) {
    calls = []
    await signup.verifyCode({ phone: PHONE, region: 'IQ', code: typed })
    assert.match(calls[0].body.code, /^\d{1,6}$/u, typed)
  }
  calls = []
  await signup.verifyCode({ phone: PHONE, region: 'IQ', code: '١٢٣ ٤٥٦' })
  assert.equal(calls[0].body.code, '123456')
})

test('last name is left out of the body when empty; at most 7 candidates go to check-username', async () => {
  await signup.saveName(SID, { first: 'Aso', last: null })
  assert.equal('last' in calls[0].body, false)
  calls = []
  await signup.checkUsername(SID, Array.from({ length: 12 }, (_, i) => `n${i}`))
  assert.equal(calls[0].body.candidates.length, 7)
})

test('answers are returned as the server sent them; 204 is null', async () => {
  answer = () => ({ status: 202, body: { sent: true, resendAfterMs: 30000 } })
  assert.deepEqual(await signup.sendCode({ phone: PHONE, region: 'IQ' }), { sent: true, resendAfterMs: 30000 })
  answer = () => ({ status: 200, body: { sessionId: SID, resumeStep: 'name', expiresAt: 'x' } })
  assert.equal((await signup.verifyCode({ phone: PHONE, region: 'IQ', code: '123456' })).sessionId, SID)
  answer = () => ({ status: 200, body: { blocked: 'underage' } })
  assert.equal((await signup.saveBirthday(SID, '2020-01-01')).blocked, 'underage')
  answer = () => ({ status: 204 })
  assert.equal(await signup.discard(SID), null)
})

/* ---- errors: what the server can answer → kind + friendly sentence ---- */
const fail = (status, errorCode, details) => { answer = () => ({ status, body: { status, errorCode, message: `server text ${errorCode}`, details } }) }
const caught = async (run) => { try { await run(); } catch (e) { return e } throw new Error('expected a failure') }
const CASES = [
  [400, 'SIGNUP_PHONE_INVALID', { code: 'invalid' }, 'field', 'phone.invalid'],
  [400, 'SIGNUP_PHONE_INVALID', { code: 'not_mobile' }, 'field', 'phone.not_mobile'],
  [400, 'SIGNUP_COUNTRY_UNSUPPORTED', undefined, 'field', 'api.SIGNUP_COUNTRY_UNSUPPORTED'],
  [429, 'SIGNUP_RATE_LIMITED', { why: 'too_soon', retryAfterMs: 45000 }, 'rate', 'rate.too_soon'],
  [429, 'SIGNUP_RATE_LIMITED', { why: 'locked', retryAfterMs: 1800000 }, 'rate', 'rate.locked'],
  [429, 'SIGNUP_RATE_LIMITED', { why: 'something_new' }, 'rate', 'api.SIGNUP_RATE_LIMITED'],
  [400, 'SIGNUP_CODE_INVALID', { attemptsLeft: 3 }, 'field', 'api.SIGNUP_CODE_INVALID'],
  [403, 'SIGNUP_BLOCKED', undefined, 'blocked', 'api.SIGNUP_BLOCKED'],
  [410, 'SIGNUP_SESSION_EXPIRED', undefined, 'expired', 'api.SIGNUP_SESSION_EXPIRED'],
  [400, 'SIGNUP_NAME_INVALID', { code: 'first:too_long' }, 'field', 'name.first:too_long'],
  [400, 'SIGNUP_NAME_INVALID', { code: 'last:mixed_script' }, 'field', 'name.last:mixed_script'],
  [400, 'SIGNUP_BIRTHDATE_INVALID', { code: 'future' }, 'field', 'birth.future'],
  [400, 'SIGNUP_BIRTHDATE_INVALID', { code: 'too_old' }, 'field', 'birth.too_old'],
  [400, 'SIGNUP_USERNAME_INVALID', { code: 'reserved' }, 'field', 'user.reserved'],
  [409, 'SIGNUP_USERNAME_UNAVAILABLE', undefined, 'username_taken', 'api.SIGNUP_USERNAME_UNAVAILABLE'],
  [400, 'SIGNUP_PASSWORD_INVALID', { code: 'common' }, 'field', 'pw.common'],
  [409, 'SIGNUP_PHONE_TAKEN', undefined, 'phone_taken', 'api.SIGNUP_PHONE_TAKEN'],
  [409, 'SIGNUP_STEP_ORDER', undefined, 'step_order', 'api.SIGNUP_STEP_ORDER'],
  [400, 'VALIDATION_FAILED', undefined, 'other', 'api.VALIDATION_FAILED'],
]
for (const [status, code, details, kind, key] of CASES) {
  test(`error ${status} ${code}${details?.code ? ` (${details.code})` : details?.why ? ` (${details.why})` : ''} → ${key}`, async () => {
    fail(status, code, details)
    const err = await caught(() => signup.complete(SID, { password: 'x', locale: 'en' }))
    const info = errorInfo(err)
    assert.equal(info.kind, kind)
    assert.equal(info.key, key)
    const text = signupErrorText(info)
    assert.ok(text.length > 8, 'a sentence')
    assert.doesNotMatch(text, /SIGNUP_|VALIDATION_|_INVALID|undefined|\{/u, 'never a raw code or placeholder')
    assert.doesNotMatch(text, /server text/u, 'the server message is not shown')
  })
}

test('the rate-limit sentence carries the wait; the code sentence carries the tries left', async () => {
  fail(429, 'SIGNUP_RATE_LIMITED', { why: 'too_soon', retryAfterMs: 45000 })
  const rate = signupErrorText(errorInfo(await caught(() => signup.sendCode({ phone: PHONE, region: 'IQ' }))))
  assert.match(rate, /45 seconds/u)
  fail(400, 'SIGNUP_CODE_INVALID', { attemptsLeft: 3 })
  assert.match(signupErrorText(errorInfo(await caught(() => signup.verifyCode({ phone: PHONE, region: 'IQ', code: '111111' })))), /3 tries left/u)
  fail(400, 'SIGNUP_CODE_INVALID', { attemptsLeft: 0 })
  assert.match(signupErrorText(errorInfo(await caught(() => signup.verifyCode({ phone: PHONE, region: 'IQ', code: '111111' })))), /new code/u)
})

test('network failure, 5xx, unknown 4xx and a bare 429 all get a calm sentence', async () => {
  answer = () => new TypeError('fetch failed')
  const net = errorInfo(await caught(() => signup.sendCode({ phone: PHONE, region: 'IQ' })))
  assert.equal(net.kind, 'network')
  answer = () => ({ status: 503, body: {} })
  assert.equal(errorInfo(await caught(() => signup.session(SID))).kind, 'server')
  answer = () => ({ status: 418, body: { errorCode: 'TEAPOT' } })
  assert.equal(errorInfo(await caught(() => signup.session(SID))).key, 'api.UNKNOWN')
  answer = () => ({ status: 429, body: {} })
  const bare = errorInfo(await caught(() => signup.sendCode({ phone: PHONE, region: 'IQ' })))
  assert.equal(bare.kind, 'rate')
  assert.ok(signupErrorText(bare).length > 8)
  answer = () => ({ status: 410, body: {} })
  assert.equal(errorInfo(await caught(() => signup.session(SID))).kind, 'expired')
})

test('errorInfo of nothing is a calm unknown, never a throw', () => {
  assert.equal(errorInfo(undefined).key, 'api.NETWORK')
  assert.ok(SIGNUP_CODES.api.includes('UNKNOWN'))
})
