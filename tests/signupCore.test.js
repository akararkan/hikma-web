// The shared sign-up rules, generated from nibras-mobile/packages/signup-core (npm run signup:sync). The server's golden.json is replayed
// against the generated JavaScript, and the built-in phone parser is held to phone-vectors.json (the same file the Java port reads).
// hmacNumber is server/test only (node:crypto) and is not part of the web copy, so the "hmac" golden section is not replayed here.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as core from '../src/lib/signup/index.js'

const {
  RESERVED_USERNAMES, usernameSkeleton, normalizeUsername, validateNames, nameSearchKey, validateUsername, usernameCandidates, seededRandom, checkBirthDate,
  validatePassword, validateInterests, coldStartMix, STEPS, START, nextStep, completeStep, skipStep, blockUnderage, decideOtpSend,
  looksLikeEnumeration, uploadBudget, matchRefusal, defaultDiscoverability, buildStarterFollowList, contactsAction, maskPhone, prepareUpload,
  parseNumber, regionOf, splitCountry,
} = core

const read = (name) => JSON.parse(readFileSync(new URL(`../src/lib/signup/${name}`, import.meta.url), 'utf8'))
const golden = read('golden.json')
const vectors = read('phone-vectors.json')
const same = (actual, expected, label) => assert.deepEqual(JSON.parse(JSON.stringify(actual ?? null)), expected, label)
const flow = (steps) => steps.reduce((st, id) => { const r = completeStep(st, id); return r.ok ? r.value : st }, START)
const IDENT = ['phone', 'otp', 'name', 'birthday', 'username', 'secure']
const catalog = new Set(['music', 'food', 'tech', 'sport', 'art', 'travel'])

test('golden: names, search keys', () => {
  assert.ok(golden.names.length > 5)
  for (const c of golden.names) same(validateNames(c.first, c.last), c.result, `${c.first}|${c.last}`)
  for (const c of golden.namesRequireLast) same(validateNames(c.first, c.last, { requireLast: true }), c.result, `requireLast ${c.first}|${c.last}`)
  for (const c of golden.searchKeys) assert.equal(nameSearchKey(c.input), c.key, c.input)
})
test('golden: usernames, skeletons, reserved list, suggestions', () => {
  assert.ok(golden.usernames.length > 10)
  for (const c of golden.usernames) { assert.equal(normalizeUsername(c.input), c.normalized, c.input); same(validateUsername(c.input), c.result, c.input) }
  for (const c of golden.skeletons) assert.equal(usernameSkeleton(c.input), c.skeleton, c.input)
  assert.deepEqual([...new Set(RESERVED_USERNAMES.map(usernameSkeleton))].sort(), golden.reservedSkeletons)
  assert.ok(golden.candidates.length > 0)
  for (const c of golden.candidates) same(usernameCandidates(c.first, c.last, seededRandom(c.seed), c.count), c.result, `${c.first} seed ${c.seed}`)
})
test('golden: birth dates and the age gate', () => {
  assert.ok(golden.births.length > 5)
  for (const c of golden.births) same(checkBirthDate(c.birth, c.today), c.result, `${c.birth} on ${c.today}`)
})
test('golden: passwords', () => {
  assert.ok(golden.passwords.length > 3)
  for (const c of golden.passwords) {
    same(validatePassword(c.input, { username: 'aso.karim', phoneDigits: '9647501234567', names: ['Aso', 'Karim'], common: new Set(['password1', '12345678ab']) }), c.result, c.input)
  }
})
test('golden: interests and the cold-start mix', () => {
  assert.ok(golden.interests.length > 3)
  for (const c of golden.interests) same(validateInterests(c.selected, c.lessOf, catalog, { min: 3, max: 5, maxLess: 1 }), c.result, JSON.stringify(c.selected))
  for (const c of golden.mix) same(coldStartMix(c.signals, c.hasInterests, c.followCount), c.result, JSON.stringify(c))
})
test('golden: steps (order, walks, skips, under-age block)', () => {
  assert.deepEqual(STEPS.map(s => [s.id, s.phase, s.required]), golden.steps.order)
  for (const w of golden.steps.walks) same(nextStep(flow(w.done)), w.next, w.done.join(','))
  for (const s of golden.steps.skips) {
    same(skipStep(flow(IDENT), s.afterIdentity), s.result, `skip ${s.afterIdentity}`)
    same(skipStep(flow(IDENT.slice(0, 3)), s.afterIdentity), s.beforeAccount, `skip early ${s.afterIdentity}`)
  }
  const blocked = blockUnderage(flow(['phone', 'otp', 'name']))
  same(nextStep(blocked), golden.steps.blocked.next); same(completeStep(blocked, 'birthday'), golden.steps.blocked.complete)
})
test('golden: OTP send decisions', () => {
  assert.ok(golden.otp.length > 10)
  for (const c of golden.otp) same(decideOtpSend(c.context), c.result, JSON.stringify(c.context))
})
test('golden: contacts (enumeration, budgets, match, discoverability, starter list, actions, mask)', () => {
  const g = golden.contacts
  for (const c of g.enumeration) assert.equal(looksLikeEnumeration(c.numbers), c.result, `${c.numbers.length} numbers`)
  for (const c of g.budgets) same(uploadBudget(c.input), c.result, JSON.stringify(c.input))
  for (const c of g.match) assert.equal(matchRefusal(c.input), c.result, JSON.stringify(c.input))
  for (const c of g.discoverability) assert.equal(defaultDiscoverability(c.ageGroup, c.adultDefault), c.result)
  for (const c of g.starter) same(buildStarterFollowList(c.input), c.result)
  assert.equal(g.actions.length, 40)
  for (const c of g.actions) assert.equal(contactsAction({ platform: c.platform, status: c.status, explainerAccepted: c.explainerAccepted, androidMode: c.androidMode }), c.result, JSON.stringify(c))
  for (const c of g.mask) assert.equal(maskPhone(c.input), c.result)
})
test('the web copy has no node-only code', () => {
  assert.equal(core.hmacNumber, undefined)
  for (const f of ['signup.js', 'contacts.js', 'phoneParser.js', 'libphoneParser.js', 'index.js']) {
    const src = readFileSync(new URL(`../src/lib/signup/${f}`, import.meta.url), 'utf8')
    assert.ok(src.startsWith('/* GENERATED from nibras-mobile/packages/signup-core/src/'), f)
    assert.ok(!/^import .*node:|createHmac|require\(/mu.test(src), f)
  }
})
test('phone-vectors.json: the built-in parser gives the exact E.164 number and mobile flag', () => {
  assert.ok(vectors.cases.length >= 30)
  for (const [i, v] of vectors.cases.entries()) {
    const got = parseNumber(v.raw, v.region)
    if (v.e164 === null) assert.equal(got, null, `case ${i}`)
    else assert.deepEqual(got, { e164: v.e164, mobile: v.mobile }, `case ${i}`)
  }
})
test('phone parser: Iraq mobile band, calling codes, regionOf and splitCountry', () => {
  for (let d = 0; d <= 9; d++) assert.deepEqual(parseNumber(`07${d}01234567`, 'IQ'), { e164: `+9647${d}01234567`, mobile: d >= 3 })
  assert.equal(parseNumber('+999 1234567', 'IQ'), null)
  assert.equal(parseNumber('0532 123 45 67', 'tr')?.e164, '+905321234567')
  assert.equal(regionOf('+9647501234567'), 'IQ'); assert.equal(regionOf('+14155552671'), 'US'); assert.equal(regionOf('+18095551234'), 'DO'); assert.equal(regionOf('+9991234567'), null)
  assert.deepEqual(splitCountry('+9647501234567'), { calling: '964', national: '7501234567' })
  assert.equal(splitCountry('9647501234567'), null)
})
test('prepareUpload works with the built-in parser', () => {
  const p = prepareUpload([{ numbers: ['0750 123 4567'] }, { numbers: ['+964 750 123 4567', '01 234 5678'] }, { numbers: ['٠٧٧٠١٢٣٤٥٦٧'] }, { numbers: ['junk'] }],
    { region: 'IQ', parse: parseNumber, ownE164: '+9647701234567' })
  assert.deepEqual(p.numbers, ['+9647501234567'])
  assert.deepEqual(p.stats, { contacts: 4, considered: 4, overCap: 0, numbersSeen: 5, numbersOverLimit: 0, invalid: 1, landline: 1, own: 1, duplicate: 1, unique: 1 })
})
