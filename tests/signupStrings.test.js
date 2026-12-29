// Sign-up copy: every code the server or the shared rules can produce has a friendly sentence, and none of it leaks a raw code,
// a placeholder, a number, a birth date or a password.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { SIGNUP_CODES, SIGNUP_STRINGS, signupKeysOf, signupText, signupErrorText, waitText, clockText } from '../src/lib/signupStrings.js'
import { errorInfo, ruleKey } from '../src/lib/signupFlow.js'

const golden = JSON.parse(readFileSync(new URL('../src/lib/signup/golden.json', import.meta.url), 'utf8'))
const EN = SIGNUP_STRINGS.en

test('every code group has a sentence, and the sentence is not a raw key', () => {
  const keys = signupKeysOf()
  assert.ok(keys.length > 60)
  for (const k of keys) {
    const s = signupText(k)
    assert.ok(s.length > 8, `${k} has no sentence`)
    assert.notEqual(s, k)
    assert.doesNotMatch(s, /SIGNUP_|^[a-z]+\.[a-z_:]+$/u, `${k} reads like a code`)
  }
})

test('every result code of the shared rules (golden.json) maps to a sentence', () => {
  const seen = { name: new Set(), user: new Set(), pw: new Set(), birth: new Set() }
  const add = (set, r) => { if (r && r.ok === false) set.add(r.code) }
  for (const c of [...golden.names, ...golden.namesRequireLast]) add(seen.name, c.result)
  for (const c of golden.usernames) add(seen.user, c.result)
  for (const c of golden.passwords) add(seen.pw, c.result)
  for (const c of golden.births) add(seen.birth, c.result)
  let n = 0
  for (const [group, codes] of Object.entries(seen)) {
    for (const code of codes) { n++; assert.ok(signupText(ruleKey(group, code)).length > 8, `${group}.${code}`); assert.ok(SIGNUP_CODES[group].includes(code), `${group}.${code} is listed`) }
  }
  assert.ok(n >= 12, `golden covered ${n} codes`)
})

test('every name code of both parts, and every code the rules can return, is listed', () => {
  for (const part of ['first', 'last']) for (const c of ['empty', 'too_long', 'bad_char', 'no_letter', 'bad_punctuation', 'repeated', 'mixed_script', 'blocked_word']) assert.ok(SIGNUP_CODES.name.includes(`${part}:${c}`))
  for (const c of ['too_short', 'too_long', 'bad_char', 'bad_edge', 'double_dot', 'all_digits', 'too_many_digits', 'reserved']) assert.ok(SIGNUP_CODES.user.includes(c))
  for (const c of ['too_short', 'too_long', 'common', 'repeated', 'contains_identity']) assert.ok(SIGNUP_CODES.pw.includes(c))
  for (const c of ['invalid_date', 'future', 'too_young', 'too_old']) assert.ok(SIGNUP_CODES.birth.includes(c))
  for (const c of ['country', 'locked', 'too_soon', 'number_hour', 'number_day', 'ip', 'device', 'country_budget']) assert.ok(SIGNUP_CODES.rate.includes(c))
  for (const c of ['taken', 'reserved', 'held', 'invalid']) assert.ok(SIGNUP_CODES.check.includes(c))
})

const API_MD = '/Users/khi/Documents/nibras-backend/docs/signup/API.md'
test('every errorCode written in the backend API.md is known (skipped when that file is not on this machine)', { skip: !existsSync(API_MD) }, () => {
  const md = readFileSync(API_MD, 'utf8')
  const codes = [...new Set([...md.matchAll(/`(SIGNUP_[A-Z_]+)`/gu)].map(m => m[1]))]
  assert.ok(codes.length >= 10)
  const known = new Set([...SIGNUP_CODES.api, 'SIGNUP_PHONE_INVALID', 'SIGNUP_NAME_INVALID', 'SIGNUP_BIRTHDATE_INVALID', 'SIGNUP_USERNAME_INVALID', 'SIGNUP_PASSWORD_INVALID'])
  for (const c of codes) {
    assert.ok(known.has(c), `${c} is in API.md but has no mapping`)
    const info = errorInfo({ status: 400, code: c, details: {} })
    assert.ok(signupErrorText(info).length > 8, c)
  }
})

test('the three details of the API.md rate-limit table that carry "why" are the decideOtpSend reasons', () => {
  assert.deepEqual([...SIGNUP_CODES.rate].sort(), ['country', 'country_budget', 'device', 'ip', 'locked', 'number_day', 'number_hour', 'too_soon'])
})

test('the under-13 screen is neutral: one fixed sentence, no age, no date, no number', () => {
  assert.equal(EN.blockedTitle, 'You can’t create an account yet.')
  for (const k of ['blockedTitle', 'blockedLede', 'blockedAction', 'api.SIGNUP_BLOCKED', 'birth.too_young']) {
    assert.doesNotMatch(EN[k], /\d|13|age|birth|years|old/iu, k)
  }
  assert.equal(EN['birth.too_young'], EN.blockedTitle)
  assert.equal(EN['api.SIGNUP_BLOCKED'], EN.blockedTitle)
})

test('taken, reserved and held all say the same thing (a name that is not available is never explained)', () => {
  assert.equal(EN['check.taken'], EN['check.reserved'])
  assert.equal(EN['check.taken'], EN['check.held'])
  assert.equal(EN['user.reserved'], EN['check.taken'])
  assert.equal(EN.userNotAvailable, EN['check.taken'])
})

test('the required notes are there, word for word', () => {
  assert.equal(EN.phoneFindable, 'People who have your number can find you on Nibras. Change this any time in Settings.')
  assert.match(EN.userAvailable, /10 minutes/u)
  assert.equal(EN.stepOf, 'Step {n} of {total}')
})

test('texts take only counts and times: placeholders are filled, an unknown key is empty (never the key), English is the fallback', () => {
  assert.equal(signupText('stepOf', { n: 3, total: 11 }), 'Step 3 of 11')
  assert.equal(signupText('nope'), '')
  assert.equal(signupText('stepOf', { n: 1, total: 11 }, 'ar'), 'Step 1 of 11')
  for (const [k, v] of Object.entries(EN)) {
    for (const m of v.matchAll(/\{(\w+)\}/gu)) assert.ok(['n', 'total', 'title', 'number', 'time', 'name', 'when', 'what', 'terms', 'guidelines', 'privacy'].includes(m[1]), `${k}: {${m[1]}}`)
  }
})

test('waitText and clockText round up and read naturally', () => {
  assert.equal(waitText(1), '1 second')
  assert.equal(waitText(45_000), '45 seconds')
  assert.equal(waitText(61_000), '2 minutes')
  assert.equal(waitText(30 * 60_000), '30 minutes')
  assert.equal(waitText(3 * 3600_000), '3 hours')
  assert.equal(clockText(30_000), '0:30')
  assert.equal(clockText(65_001), '1:06')
  assert.equal(clockText(-5), '0:00')
})

test('English only: no other language table exists yet', () => {
  assert.deepEqual(Object.keys(SIGNUP_STRINGS), ['en'])
})
