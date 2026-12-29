// Sign-up flow logic: the URL of each step, resume + guard, phone reading, the in-memory number, the session id store,
// route registration in App.jsx, and the privacy rules (no logging, nothing sensitive stored).
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()

const F = await import('../src/lib/signupFlow.js')
const core = await import('../src/lib/signup/index.js')
const { STEPS } = core

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const walk = (dir, out = []) => { for (const f of readdirSync(dir)) { const p = join(dir, f); statSync(p).isDirectory() ? walk(p, out) : out.push(p) } return out }

beforeEach(() => { globalThis.localStorage = mem(); globalThis.sessionStorage = mem(); F.clearPending(); F.endCompletion() })

test('steps 1-11 each have a route; the routes are the ones in the brief', () => {
  assert.deepEqual(STEPS.slice(0, 6).map(s => F.routeFor(s.id)), ['/signup', '/signup/code', '/signup/name', '/signup/birthday', '/signup/username', '/signup/password'])
  assert.deepEqual(STEPS.slice(6).map(s => F.routeFor(s.id)), ['/signup/interests', '/signup/photo', '/signup/contacts', '/signup/follow', '/signup/notifications'])
  assert.equal(F.routeFor('nonsense'), null)
  assert.equal(F.nextRoute('phone'), '/signup/code')
  assert.equal(F.nextRoute('username'), '/signup/password')
  assert.equal(F.nextRoute('secure'), '/signup/interests', 'after step 6 come the personalise steps')
  assert.equal(F.nextRoute('notifications'), null, 'after step 11 there is no page: the person goes home')
  assert.equal(F.prevRoute('name'), '/signup/code')
  assert.equal(F.prevRoute('phone'), null)
})

test('the progress bar counts ALL eleven steps', () => {
  assert.deepEqual(F.stepPosition('phone'), { n: 1, total: 11 })
  assert.deepEqual(F.stepPosition('secure'), { n: 6, total: 11 })
})

test('identity paths are the pages a signed-in person is sent away from; later steps are not', () => {
  for (const p of ['/signup', '/signup/', '/signup/code', '/signup/password', '/signup/blocked']) assert.ok(F.isIdentityPath(p), p)
  for (const p of ['/signup/interests', '/signup/photo', '/signup/contacts', '/signup/follow', '/signup/notifications', '/', '/login', '/signups']) assert.ok(!F.isIdentityPath(p), p)
  for (const p of ['/signup/interests', '/signup/photo/', '/signup/contacts', '/signup/follow', '/signup/notifications']) assert.ok(F.isOnboardingPath(p), p)
  for (const p of ['/signup', '/signup/password', '/', '/settings/interests']) assert.ok(!F.isOnboardingPath(p), p)
})

test('resume: each server resumeStep stands for the right finished steps', () => {
  assert.deepEqual(F.stateFromResume('name').done, ['phone', 'otp'])
  assert.deepEqual(F.stateFromResume('birthday').done, ['phone', 'otp', 'name'])
  assert.deepEqual(F.stateFromResume('username').done, ['phone', 'otp', 'name', 'birthday'])
  assert.deepEqual(F.stateFromResume('secure').done, ['phone', 'otp', 'name', 'birthday', 'username'])
  assert.equal(F.stateFromResume('interests'), null)
  assert.equal(F.stateFromResume(undefined), null)
})

test('guard: a person may be on the step they are at or any earlier one, never later; unknown resume → phone', () => {
  const order = ['name', 'birthday', 'username', 'secure']
  for (const [i, resume] of order.entries()) {
    for (const [j, step] of order.entries()) {
      const g = F.guardStep(resume, step)
      if (j <= i) assert.equal(g.ok, true, `${resume} may be on ${step}`)
      else assert.deepEqual(g, { ok: false, to: F.routeFor(resume) }, `${resume} must be sent from ${step} to ${resume}`)
    }
  }
  assert.deepEqual(F.guardStep('garbage', 'name'), { ok: false, to: '/signup' })
  // the code and phone screens are not entered with a session (there is no earlier page to guard)
  assert.equal(F.guardStep('birthday', 'username').to, '/signup/birthday')
})

test('the session id is the only thing remembered across a reload; clearing really clears it', () => {
  assert.equal(F.getSessionId(), '')
  F.setSessionId('abc-session-id-123456')
  assert.equal(F.getSessionId(), 'abc-session-id-123456')
  assert.deepEqual([...sessionStorage._m.keys()], ['nibras:signup:session'])
  assert.equal(localStorage._m.size, 0)
  F.resetFlow()
  assert.equal(F.getSessionId(), '')
  assert.equal(sessionStorage._m.size, 0)
})

test('the number between the phone and code screens lives in memory only', () => {
  F.setPending({ phone: '+9647501234567', region: 'IQ', resendAt: 5, sends: 1 })
  assert.equal(F.getPending().phone, '+9647501234567')
  assert.equal(sessionStorage._m.size + localStorage._m.size, 0)
  F.clearPending()
  assert.equal(F.getPending(), null)
})

test('the device id is made once, random, 16+ characters; storage failing still gives an id', () => {
  const a = F.deviceId(), b = F.deviceId()
  assert.ok(a.length >= 16)
  assert.equal(a, b)
  globalThis.localStorage = { getItem() { throw new Error('no') }, setItem() { throw new Error('no') } }
  assert.ok(F.deviceId().length >= 16)
})

test('phone reading: every way of typing the same Iraqi number gives one E.164 (edge case E1); landlines are refused (E2)', () => {
  for (const raw of ['0750 123 4567', '+964 750 123 4567', '00964750 123 4567', '٠٧٥٠١٢٣٤٥٦٧', '+964 (0) 750 123 4567', '750-123-4567']) {
    const r = F.readPhone(raw, 'IQ')
    assert.equal(r.state, 'ok', raw)
    assert.equal(r.e164, '+9647501234567', raw)
    assert.equal(r.region, 'IQ', raw)
  }
  assert.equal(F.readPhone('', 'IQ').state, 'empty')
  assert.equal(F.readPhone('   ', 'IQ').state, 'empty')
  assert.equal(F.readPhone('12', 'IQ').state, 'invalid')
  assert.equal(F.readPhone('abc', 'IQ').state, 'invalid')
  assert.equal(F.readPhone('01 234 5678', 'IQ').state, 'not_mobile')   // a Baghdad-style landline
})

test('phone reading: an international number overrides the picker for the region; a national one keeps it', () => {
  assert.equal(F.readPhone('+1 415 555 2671', 'IQ').region, 'US')
  assert.equal(F.readPhone('+44 7911 123456', 'IQ').region, 'GB')
  const r = F.readPhone('415 555 2671', 'US')
  assert.deepEqual([r.state, r.e164, r.region], ['ok', '+14155552671', 'US'])
})

test('the cleaned number is shown back in groups', () => {
  assert.equal(F.formatPhone('+9647501234567'), '+964 750 123 4567')
  assert.equal(F.formatPhone('+14155552671'), '+1 415 555 2671')
  assert.equal(F.formatPhone('nonsense'), 'nonsense')
})

test('country picker: Iraq first, then A-Z, only countries the parser can use; default from the browser region, else Iraq', () => {
  const list = F.countryOptions()
  assert.equal(list[0].iso2, 'IQ')
  assert.equal(list[0].calling, '964')
  const rest = list.slice(1).map(c => c.name)
  assert.deepEqual(rest, [...rest].sort((a, b) => a.localeCompare(b)))
  assert.ok(list.every(c => c.calling))
  const have = new Set(list.map(c => c.iso2))
  assert.equal(F.defaultRegion(['en-US', 'ar'], have), 'US')
  assert.equal(F.defaultRegion(['ar-IQ'], have), 'IQ')
  assert.equal(F.defaultRegion(['en'], have), 'IQ')
  assert.equal(F.defaultRegion(['ar', 'de-DE'], have), 'DE')
  assert.equal(F.defaultRegion(['zh-Hans-CN'], have), 'CN')
  assert.equal(F.defaultRegion(['xx-ZZ'], have), 'IQ')
  assert.equal(F.defaultRegion(undefined, have), 'IQ')
})

test('the code is cleaned: spaces, dashes, Arabic-Indic and Persian digits, cut at six', () => {
  assert.equal(F.cleanCode('123 456'), '123456')
  assert.equal(F.cleanCode('١٢٣-٤٥٦٧'), '123456')
  assert.equal(F.cleanCode('۱۲۳۴۵۶'), '123456')
  assert.equal(F.cleanCode('ab'), '')
})

test('birthday parts: iso from selects, month lengths, the UTC today', () => {
  assert.equal(F.isoFromParts('5', '3', '2001'), '2001-03-05')
  assert.equal(F.isoFromParts('', '3', '2001'), '')
  assert.equal(F.daysInMonth(2024, 2), 29)
  assert.equal(F.daysInMonth(2025, 2), 28)
  assert.equal(F.daysInMonth(2025, 4), 30)
  assert.equal(F.daysInMonth(undefined, 2), 29, 'no year yet: leap day stays selectable')
  assert.equal(F.todayUtc(new Date('2026-12-29T23:30:00Z')), '2026-12-29')
  const iso = F.isoFromParts('29', '2', '2000')
  assert.equal(core.checkBirthDate(iso, '2026-12-29').ok, true)
})

test('the blocked flow keeps no trace: resetFlow forgets the session and the number', () => {
  F.setSessionId('s-1234567890123456'); F.setPending({ phone: '+9647501234567', region: 'IQ' })
  F.resetFlow()
  assert.equal(F.getSessionId(), '')
  assert.equal(F.getPending(), null)
})

test('goAfterSecure forgets the flow and hands over to the interests step', () => {
  F.setSessionId('s-1234567890123456')
  const seen = []
  F.goAfterSecure((to, opts) => seen.push([to, opts]))
  assert.deepEqual(seen, [['/signup/interests', { replace: true }]])
  assert.equal(F.getSessionId(), '')
})

test('the completion latch', () => {
  assert.equal(F.isCompleting(), false)
  F.beginCompletion(); assert.equal(F.isCompleting(), true)
  F.endCompletion(); assert.equal(F.isCompleting(), false)
})

test('resend time comes from the server; a missing value falls back to 30 seconds', () => {
  assert.equal(F.resendAtFrom(45_000, 1000), 46_000)
  assert.equal(F.resendAtFrom(undefined, 1000), 31_000)
  assert.equal(F.resendAtFrom(0, 1000), 31_000)
})

/* ---- wiring ---- */
test('App.jsx registers every sign-up route, redirects /register, keeps /login', () => {
  const app = read('src/App.jsx')
  for (const p of ['path="/signup"', 'index element', 'path="code"', 'path="name"', 'path="birthday"', 'path="username"', 'path="password"', 'path="blocked"', 'path="interests"', 'path="photo"', 'path="contacts"', 'path="follow"', 'path="notifications"']) assert.ok(app.includes(p), p)
  assert.match(app, /path="\/register" element=\{<Navigate to="\/signup" replace\/>\}/u)
  assert.match(app, /path="\/login" element=\{<AuthPage\/>\}/u)
  const gate = app.indexOf('path="/signup"'), protectedShell = app.indexOf('<RequireAuth>')
  assert.ok(gate > 0 && gate < protectedShell, 'sign-up routes are public: declared outside the signed-in shell')
})

test('routePreload knows the sign-up pages and no longer sends /register to the sign-in chunk', () => {
  const src = read('src/lib/routePreload.js')
  for (const f of ['PhonePage', 'CodePage', 'NamePage', 'BirthdayPage', 'UsernamePage', 'PasswordPage', 'BlockedPage', 'InterestsPage', 'PhotoPage', 'ContactsPage', 'FollowPage', 'NotifyPage']) assert.ok(src.includes(`signup/${f}.jsx`), f)
  assert.ok(!/login\|register/u.test(src))
})

test('the login page links to the sign-up and the old e-mail register code is gone', () => {
  const page = read('src/pages/AuthPage.jsx')
  assert.match(page, /to="\/signup"/u)
  assert.ok(!/api\.auth\.register|SIGN_UP|suggestHandle/u.test(page))
  assert.ok(!/register/u.test(read('src/context/AuthContext.jsx').replace(/\/\*[\s\S]*?\*\//gu, '')))
  assert.ok(!/async register\(/u.test(read('src/api/auth.js')))
})

/* ---- privacy ---- */
const OWN = [
  ...walk(join(ROOT, 'src/pages/signup')), ...walk(join(ROOT, 'src/components/nibras/signup')),
  join(ROOT, 'src/api/signup.js'), join(ROOT, 'src/lib/signupFlow.js'), join(ROOT, 'src/lib/signupStrings.js'), join(ROOT, 'src/components/nibras/AuthFrame.jsx'),
]
const code = (p) => readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '')

test('no console output anywhere in the sign-up code (phone, code, birth date and password must never be logged)', () => {
  assert.ok(OWN.length >= 20)
  const bad = []
  for (const p of OWN) for (const m of code(p).matchAll(/\bconsole\s*\.\s*\w+/gu)) bad.push(`${p.slice(ROOT.length + 1)}: ${m[0]}`)
  assert.deepEqual(bad, [])
})

test('the only storage the flow writes is the session id (sessionStorage) and the random device id (localStorage)', () => {
  const bad = []
  for (const p of OWN) {
    const src = code(p)
    for (const m of src.matchAll(/(?:local|session)Storage\b[^\n]*/gu)) {
      if (!p.endsWith('lib/signupFlow.js')) bad.push(`${p.slice(ROOT.length + 1)}: ${m[0]}`)
    }
  }
  assert.deepEqual(bad, [])
  const flow = code(join(ROOT, 'src/lib/signupFlow.js'))
  assert.deepEqual([...flow.matchAll(/(?:SESSION|DEVICE)_KEY = '([^']+)'/gu)].map(m => m[1]), ['nibras:signup:session', 'nibras:signup:device'])
})

test('no page puts the number, the code, the birth date or the password in the URL, router state or document title', () => {
  const bad = []
  for (const p of walk(join(ROOT, 'src/pages/signup'))) {
    const src = code(p)
    for (const m of src.matchAll(/navigate\([^)]*\{[^}]*state:\s*\{([^}]*)\}/gu)) if (!/^\s*notice:\s*'[a-z_]+'\s*$/u.test(m[1])) bad.push(`${p.slice(ROOT.length + 1)}: ${m[0]}`)
    if (/navigate\([^)]*(?:phone|code|birth|iso|pw|password)[^)]*\)/u.test(src.replace(/ROUTES\.\w+|nextRoute\([^)]*\)|prevRoute\([^)]*\)/gu, ''))) bad.push(`${p.slice(ROOT.length + 1)}: navigate with private value`)
    if (/document\.title\s*=[^\n]*(?:phone|birth|pw|password)/u.test(src)) bad.push(`${p.slice(ROOT.length + 1)}: title`)
  }
  assert.deepEqual(bad, [])
})

test('no colour literals, physical sides or letter spacing in the new sign-up components (the port rules)', () => {
  const bad = []
  for (const p of OWN.filter(f => f.endsWith('.jsx'))) {
    const src = code(p)
    for (const m of src.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl)a?\(|(?<![\w-])(?:pl|pr|ml|mr)-\d|(?<![\w-])text-(?:left|right)\b|(?<![\w-])tracking-/gu)) bad.push(`${p.slice(ROOT.length + 1)}: ${m[0]}`)
  }
  assert.deepEqual(bad, [])
})
