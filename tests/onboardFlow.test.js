// Steps 7-11 logic: what follows each step, the resume decision (a pure function), the topic picker rules (limits come from
// signup-core), the notification denial flag, the one-number lookup reading, the starter list cleaning, wiring, and privacy.
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()

const F = await import('../src/lib/onboardFlow.js')
const core = await import('../src/lib/signup/index.js')
const { TOPIC_IDS, onboardText } = await import('../src/lib/onboardStrings.js')

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const code = (p) => read(p).replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '')
const walk = (dir, out = []) => { for (const f of readdirSync(dir)) { const p = join(dir, f); statSync(p).isDirectory() ? walk(p, out) : out.push(p) } return out }
beforeEach(() => { globalThis.localStorage = mem(); globalThis.sessionStorage = mem() })

/* ---- the steps ---- */
test('the personalise steps are the five signup-core steps, in order', () => {
  assert.deepEqual(F.ONBOARD_STEPS, ['interests', 'avatar', 'contacts', 'follow', 'notifications'])
  assert.equal(F.isOnboardStep('follow'), true)
  assert.equal(F.isOnboardStep('secure'), false)
  assert.equal(F.isOnboardStep('done'), false)
})

test('what follows each step: the next page and the step the server is told; after the last, done and home', () => {
  assert.deepEqual(F.stepAfter('interests'), { step: 'avatar', to: '/signup/photo' })
  assert.deepEqual(F.stepAfter('avatar'), { step: 'contacts', to: '/signup/contacts' })
  assert.deepEqual(F.stepAfter('contacts'), { step: 'follow', to: '/signup/follow' })
  assert.deepEqual(F.stepAfter('follow'), { step: 'notifications', to: '/signup/notifications' })
  assert.deepEqual(F.stepAfter('notifications'), { step: 'done', to: '/' })
  assert.deepEqual(F.stepAfter('garbage'), { step: 'done', to: '/' }, 'never trap on an unknown step')
})

test('every step id the server is told is one the server accepts', () => {
  const accepted = new Set([...F.ONBOARD_STEPS, 'done'])
  for (const id of F.ONBOARD_STEPS) assert.ok(accepted.has(F.stepAfter(id).step), id)
})

test('Back: interests has none (the account exists); the others go one page back', () => {
  assert.equal(F.stepBefore('interests'), null)
  assert.equal(F.stepBefore('avatar'), '/signup/interests')
  assert.equal(F.stepBefore('contacts'), '/signup/photo')
  assert.equal(F.stepBefore('follow'), '/signup/contacts')
  assert.equal(F.stepBefore('notifications'), '/signup/follow')
})

test('a minor has no contacts step; an adult or unknown age does', () => {
  assert.equal(F.skipsContacts('minor'), true)
  assert.equal(F.skipsContacts('MINOR'), true)
  assert.equal(F.skipsContacts('adult'), false)
  assert.equal(F.skipsContacts(undefined), false)
  assert.deepEqual(F.discoverableChoices('minor'), ['nobody'])
  assert.deepEqual(F.discoverableChoices('adult'), ['everyone', 'mutual', 'nobody'])
})

/* ---- resume ---- */
test('resume: a waiting step opens its page once; null, done, unknown or an identity step never do', () => {
  const at = (step, extra = {}) => F.resumeTarget({ step, pathname: '/', checked: false, ...extra })
  assert.equal(at('interests'), '/signup/interests')
  assert.equal(at('avatar'), '/signup/photo')
  assert.equal(at('contacts'), '/signup/contacts')
  assert.equal(at('follow'), '/signup/follow')
  assert.equal(at('notifications'), '/signup/notifications')
  for (const none of [null, undefined, '', 'done', 'secure', 'phone', 'garbage', 7, {}]) assert.equal(at(none), null, String(none))
})

test('resume: legacy accounts (step null) are never bothered, even on a first visit', () => {
  assert.equal(F.resumeTarget({ step: null, pathname: '/', checked: false }), null)
  assert.equal(F.resumeTarget({ step: null, pathname: '/settings/privacy', checked: false }), null)
})

test('resume: once per session — after the answer is in, nothing is offered again', () => {
  assert.equal(F.isResumeChecked(), false)
  assert.equal(F.resumeTarget({ step: 'interests', pathname: '/', checked: F.isResumeChecked() }), '/signup/interests')
  F.markResumeChecked()
  assert.equal(F.isResumeChecked(), true)
  assert.equal(F.resumeTarget({ step: 'interests', pathname: '/', checked: F.isResumeChecked() }), null)
  assert.deepEqual([...sessionStorage._m.keys()], ['nibras:onboarding:resume-checked'])
  assert.equal(localStorage._m.size, 0, 'the resume flag is per session, never kept for good')
})

test('resume: a person already on a step page is not sent to it again', () => {
  assert.equal(F.resumeTarget({ step: 'follow', pathname: '/signup/follow', checked: false }), null)
  assert.equal(F.resumeTarget({ step: 'follow', pathname: '/signup/photo/', checked: false }), null)
})

test('resume storage that throws is survivable', () => {
  const boom = { getItem() { throw new Error('no') }, setItem() { throw new Error('no') } }
  globalThis.sessionStorage = boom; globalThis.localStorage = boom
  assert.equal(F.isResumeChecked(), false)
  F.markResumeChecked()
  assert.equal(F.notifDenied(), false)
  F.rememberNotifDenied()
})

/* ---- notifications ---- */
test('browser notifications: ask only when nothing was decided; a denial is remembered and never asked about again', () => {
  assert.equal(F.notifView({ permission: 'default', denied: false }), 'ask')
  assert.equal(F.notifView({ permission: 'granted', denied: false }), 'granted')
  assert.equal(F.notifView({ permission: 'denied', denied: false }), 'denied')
  assert.equal(F.notifView({ permission: 'default', denied: true }), 'denied', 'the flag alone stops the ask (the browser may have reset the site)')
  assert.equal(F.notifView({ permission: 'unsupported', denied: false }), 'unsupported')
  assert.equal(F.notifDenied(), false)
  F.rememberNotifDenied()
  assert.equal(F.notifDenied(), true)
  assert.deepEqual([...localStorage._m.entries()], [['nibras:onboarding:notif-denied', '1']])
})

/* ---- interests ---- */
test('topics: the server order, only ids this build has a label for', () => {
  const rows = [{ id: 'travel', sortOrder: 3 }, { id: 'music', sortOrder: 1 }, { id: 'unheard_of', sortOrder: 2 }, { id: 'cars', sortOrder: 5 }, null, { id: 'comedy' }]
  assert.deepEqual(F.visibleTopics(rows), ['comedy', 'music', 'travel', 'cars'])
  assert.deepEqual(F.visibleTopics(undefined), [])
  assert.deepEqual(F.visibleTopics(TOPIC_IDS.map((id, i) => ({ id, sortOrder: i }))), TOPIC_IDS)
})

test('picking: at most 10, unpicking works, a topic moved to "more" leaves "less"', () => {
  let s = { more: [], less: ['gaming'] }
  for (const id of TOPIC_IDS.slice(0, 12)) s = F.toggleMore(s, id)
  assert.equal(s.more.length, core.INTEREST_RULES.max)
  assert.deepEqual(s.more, TOPIC_IDS.slice(0, 10))
  const same = F.toggleMore(s, 'cars')
  assert.equal(same, s, 'at the maximum a new pick changes nothing')
  s = F.toggleMore(s, 'music')
  assert.equal(s.more.length, 9)
  s = F.toggleMore(s, 'cars')
  assert.equal(s.more.length, 10)
  let t = F.toggleMore({ more: [], less: ['gaming'] }, 'gaming')
  assert.deepEqual(t, { more: ['gaming'], less: [] })
})

test('"less of": not offered for a topic you want to see, capped at 10, unpick works', () => {
  let s = { more: ['music'], less: [] }
  assert.equal(F.toggleLess(s, 'music'), s)
  for (const id of TOPIC_IDS.filter(x => x !== 'music').slice(0, 12)) s = F.toggleLess(s, id)
  assert.equal(s.less.length, core.INTEREST_RULES.maxLess)
  const first = s.less[0]
  s = F.toggleLess(s, first)
  assert.equal(s.less.length, 9)
  assert.ok(!s.less.includes(first))
})

test('the counter line: none, few, ok, max', () => {
  assert.deepEqual(F.countLine(0), { key: 'intCountNone', vars: {} })
  assert.deepEqual(F.countLine(1), { key: 'intCountFew', vars: { n: 1, more: 2 } })
  assert.deepEqual(F.countLine(2), { key: 'intCountFew', vars: { n: 2, more: 1 } })
  assert.deepEqual(F.countLine(3), { key: 'intCountOk', vars: { n: 3, max: 10 } })
  assert.deepEqual(F.countLine(10), { key: 'intCountMax', vars: { n: 10 } })
  for (const n of [0, 1, 2, 3, 7, 10]) { const l = F.countLine(n); assert.ok(onboardText(l.key, l.vars).length > 8) }
})

test('the choice is checked by the shared rules: 3 to 10, known topics, none in both lists', () => {
  const ids = TOPIC_IDS
  /* what the page hands to PUT /me/interests must be { more, less } — not the shared validator's own { selected, lessOf } */
  assert.deepEqual(F.checkInterests({ more: ['music', 'travel', 'cars', 'music'], less: ['gaming'] }, ids).value, { more: ['music', 'travel', 'cars'], less: ['gaming'] })
  assert.equal(F.checkInterests({ more: ['music', 'travel'], less: [] }, ids).key, 'interests.too_few')
  assert.equal(F.checkInterests({ more: ids.slice(0, 11), less: [] }, ids).key, 'interests.too_many')
  assert.equal(F.checkInterests({ more: ['music', 'travel', 'cars'], less: ['music'] }, ids).key, 'interests.conflict')
  assert.equal(F.checkInterests({ more: ['music', 'travel', 'religion'], less: [] }, ids).key, 'interests.unknown_topic')
  assert.equal(F.checkInterests({ more: ['music', 'travel', 'cars'], less: ids.slice(3, 14) }, ids).key, 'interests.too_many_less')
  const ok = F.checkInterests({ more: ['music', 'travel', 'cars', 'music'], less: ['gaming', 'gaming'] }, ids)
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.value, { more: ['music', 'travel', 'cars'], less: ['gaming'] }, 'duplicates dropped, order kept')
  for (const k of ['too_few', 'too_many', 'conflict', 'unknown_topic', 'too_many_less']) assert.ok(onboardText(`interests.${k}`).length > 8)
})

test('what is sent to the server is {more, less} built from the checked value — including 3 and 10 exactly', () => {
  for (const n of [3, 10]) {
    const r = F.checkInterests({ more: TOPIC_IDS.slice(0, n), less: [] }, TOPIC_IDS)
    assert.equal(r.ok, true, `${n}`)
    assert.equal(r.value.more.length, n)
  }
})

test('same choice: order does not matter', () => {
  assert.equal(F.sameChoice({ more: ['a', 'b'], less: [] }, { more: ['b', 'a'], less: [] }), true)
  assert.equal(F.sameChoice({ more: ['a'], less: [] }, { more: ['a'], less: ['b'] }), false)
  assert.equal(F.sameChoice({ more: ['a'], less: [] }, { more: ['b'], less: [] }), false)
})

/* ---- the one-number lookup ---- */
test('lookup: every way of typing an Iraqi mobile number is one E.164 + region; bad input never reaches the server', () => {
  for (const raw of ['0750 123 4567', '+964 750 123 4567', '٠٧٥٠١٢٣٤٥٦٧']) {
    const r = F.readLookup(raw, 'IQ')
    assert.equal(r.state, 'ok', raw)
    assert.deepEqual(F.lookupBody(r), { phone: '+9647501234567', region: 'IQ' }, raw)
  }
  assert.equal(F.readLookup('', 'IQ').key, 'lookup.empty')
  assert.equal(F.readLookup('12', 'IQ').key, 'lookup.invalid')
  assert.equal(F.readLookup('01 234 5678', 'IQ').key, 'lookup.not_mobile')
  for (const raw of ['', '12', '01 234 5678']) assert.equal(F.lookupBody(F.readLookup(raw, 'IQ')), null)
  for (const k of ['empty', 'invalid', 'not_mobile']) assert.ok(onboardText(`lookup.${k}`).length > 8)
})

test('lookup answer: the server sentence is kept as it is; 0 or 1 account', () => {
  const none = F.lookupResult({ message: 'If this person is on Nibras and allows it, they will appear.', results: [] })
  assert.equal(none.message, 'If this person is on Nibras and allows it, they will appear.')
  assert.equal(none.person, null)
  const one = F.lookupResult({ message: 'Found.', results: [{ id: 'u1', username: 'aso.karim', displayName: 'Aso Karim', avatarUrl: null, verified: true, isPrivate: true, followStatus: 'NONE' }] })
  assert.equal(one.person.id, 'u1')
  assert.equal(one.person.full, 'Aso Karim')
  assert.equal(one.person.handle, 'aso.karim')
  assert.equal(one.person.verified, true)
  assert.equal(one.person.isPrivate, true)
  assert.deepEqual(F.lookupResult(undefined), { message: '', card: null, person: null })
})

/* ---- the starter list ---- */
test('starter list: reasons by source; duplicates and rows without a card are dropped; at most 30', () => {
  const t = (k) => onboardText(k)
  assert.deepEqual(F.starterReason({ source: 'contact' }, t), { key: 'folSrcContact', vars: {} })
  assert.deepEqual(F.starterReason({ source: 'popular' }, t), { key: 'folSrcPopular', vars: {} })
  assert.deepEqual(F.starterReason({ source: 'interest', topic: 'football' }, t), { key: 'folSrcInterest', vars: { topic: 'football' } })
  assert.equal(F.starterReason({ source: 'interest', topic: 'nope' }, t).key, 'folSrcInterestAny')
  assert.equal(onboardText('folSrcInterest', { topic: 'books and poetry' }), 'Because you like books and poetry')
  const items = [{ userId: 'a', card: { id: 'a' } }, { userId: 'a', card: { id: 'a' } }, { userId: 'b' }, { card: { id: 'c' } }, ...Array.from({ length: 40 }, (_, i) => ({ userId: `x${i}`, card: { id: `x${i}` } }))]
  const out = F.cleanStarter(items)
  assert.equal(out.length, 30)
  assert.equal(new Set(out.map(i => i.userId)).size, 30)
  assert.deepEqual(F.cleanStarter(null), [])
})

test('the server list has the shape the shared builder produces: contacts first, then topics, then popular (no "follow all")', () => {
  const list = core.buildStarterFollowList({ contacts: [{ id: 'c1' }], popular: [{ id: 'p1' }, { id: 'p2' }], topicOrder: ['music'], byTopic: { music: [{ id: 'm1' }] } })
  assert.deepEqual(list.map(x => x.source), ['contact', 'interest', 'popular', 'popular'])
})

/* ---- who can find me ---- */
test('discoverability: the web keeps the account\'s own sync switches and only changes who can find me', () => {
  assert.deepEqual(F.consentBody({ syncEnabled: true, notifyJoined: true, discoverableBy: 'everyone' }, 'nobody'), { syncEnabled: true, notifyJoined: true, discoverableBy: 'nobody' })
  assert.deepEqual(F.consentBody({}, 'mutual'), { syncEnabled: false, notifyJoined: false, discoverableBy: 'mutual' })
  assert.deepEqual(F.consentBody(undefined, 'everyone'), { syncEnabled: false, notifyJoined: false, discoverableBy: 'everyone' })
  assert.equal(core.contactsAction({ platform: 'web', status: 'unknown', explainerAccepted: true }), 'manual_only')
  assert.equal(core.defaultDiscoverability('minor'), 'nobody')
})

/* ---- wiring ---- */
test('RequireAuth asks the resume hook; the hook only calls GET /me/onboarding and obeys the pure decision', () => {
  assert.match(code('src/context/AuthContext.jsx'), /useOnboardingResume\(ready && signedIn\)/u)
  const hook = code('src/components/nibras/onboarding/useOnboardingResume.js')
  assert.match(hook, /api\.onboarding\.step\(\)/u)
  assert.match(hook, /resumeTarget\(/u)
  assert.match(hook, /markResumeChecked\(\)/u)
  assert.doesNotMatch(hook, /setStep/u, 'resuming never writes')
})

test('SignupGate: a signed-in person reaches steps 7-11; a signed-out one is sent to sign in', () => {
  const gate = code('src/pages/signup/SignupGate.jsx')
  assert.match(gate, /!signedIn && isOnboardingPath\(loc\.pathname\)/u)
  assert.match(gate, /to="\/login"/u)
})

test('every personalise page has Skip (or Not now), and interests also has Skip all', () => {
  const need = { InterestsPage: ['intSkip', 'intSkipAll', 'leaveAll'], PhotoPage: ['photoNotNow'], ContactsPage: ['notNow'], FollowPage: ['folSkip'], NotifyPage: ['notNotNow', 'notFinish'] }
  for (const [page, keys] of Object.entries(need)) {
    const src = code(`src/pages/signup/${page}.jsx`)
    for (const k of keys) assert.ok(src.includes(k), `${page}: ${k}`)
  }
  assert.match(code('src/components/nibras/onboarding/leaveStep.js'), /setStep\('done'\)/u)
})

test('the last step stores done and goes home; every other step stores the next one', () => {
  const src = code('src/components/nibras/onboarding/leaveStep.js')
  assert.match(src, /api\.onboarding\.setStep\(next\.step\)/u)
  assert.match(src, /try \{ await api\.onboarding\.setStep\(next\.step\) \} catch \{\s*\}/u, 'a failed PUT never blocks')
  assert.match(code('src/pages/signup/NotifyPage.jsx'), /leaveStep\('notifications'\)/u)
})

test('notifications: the browser is asked only inside the button handler, never on load', () => {
  const src = code('src/pages/signup/NotifyPage.jsx')
  assert.equal([...src.matchAll(/ensurePermission\(\)/gu)].length, 1)
  assert.equal([...src.matchAll(/Notification\.requestPermission/gu)].length, 0)
  const ask = src.slice(src.indexOf('const ask'), src.indexOf('const finish'))
  assert.match(ask, /ensurePermission\(\)/u)
  assert.match(ask, /rememberNotifDenied\(\)/u)
  assert.doesNotMatch(src.replace(ask, ''), /useEffect\([^)]*ensurePermission/u)
})

test('the settings are reachable and searchable: NAV entry, panels, index rows whose anchors exist', () => {
  const page = code('src/pages/SettingsPage.jsx')
  assert.match(page, /\['interests', 'feed', 'What I want to see'\]/u)
  assert.match(page, /interests: <InterestsPanel\/>/u)
  assert.match(page, /<ContactsDiscoveryPanel\/>/u)
  const idx = code('src/components/settings/index.data.js')
  const panels = code('src/components/settings/InterestsPanel.jsx') + code('src/components/settings/ContactsDiscoveryPanel.jsx')
  for (const [tab, anchor] of [['interests', 'interests'], ['discovery', 'contacts-discoverability'], ['discovery', 'contact-lookup']]) {
    assert.match(idx, new RegExp(`tab: '${tab}', anchor: '${anchor}'`, 'u'))
    assert.ok(panels.includes(`id="${anchor}"`), anchor)
  }
  assert.ok(!idx.includes("anchor: 'contact-matching'"), 'the old card is gone from the index')
})

test('the old bulk contact upload is gone: no SHA-256 contact hashing, no paste/upload UI, no switch on the old byPhone endpoint', () => {
  assert.equal(existsSync(join(ROOT, 'src/lib/contactHash.js')), false)
  const importers = walk(join(ROOT, 'src')).filter(f => /\.jsx?$/.test(f) && /contactHash(?:\.js)?['"]/u.test(readFileSync(f, 'utf8')))
  assert.deepEqual(importers, [])
  for (const f of ['src/pages/PeoplePage.jsx', 'src/pages/SettingsPage.jsx']) {
    assert.doesNotMatch(code(f), /hashContacts|parseContactBlob|contactsSync|api\.users\.contacts|Upload contacts|Delete uploaded contacts/u, f)
  }
  assert.match(code('src/pages/PeoplePage.jsx'), /<ContactLookup /u)
  assert.doesNotMatch(code('src/components/settings/PresencePanel.jsx'), /\['byPhone'/u)
  assert.match(code('src/components/settings/ContactsDiscoveryPanel.jsx'), /api\.onboarding\.deleteContacts\(\)/u)
  assert.match(code('src/components/settings/ContactsDiscoveryPanel.jsx'), /uiConfirm\(/u)
})

/* ---- privacy ---- */
const OWN = [
  ...walk(join(ROOT, 'src/components/nibras/onboarding')), join(ROOT, 'src/api/onboarding.js'), join(ROOT, 'src/lib/onboardFlow.js'), join(ROOT, 'src/lib/onboardStrings.js'),
  ...['InterestsPage', 'PhotoPage', 'ContactsPage', 'FollowPage', 'NotifyPage'].map(n => join(ROOT, `src/pages/signup/${n}.jsx`)),
  join(ROOT, 'src/components/settings/InterestsPanel.jsx'), join(ROOT, 'src/components/settings/ContactsDiscoveryPanel.jsx'),
]
const strip = (p) => readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '')

test('no console output in steps 7-11 (phone numbers, interests and contact data must never be logged)', () => {
  assert.ok(OWN.length >= 18)
  const bad = []
  for (const p of OWN) for (const m of strip(p).matchAll(/\bconsole\s*\.\s*\w+/gu)) bad.push(`${p.slice(ROOT.length + 1)}: ${m[0]}`)
  assert.deepEqual(bad, [])
})

test('the only things remembered are two booleans (resume decided this session; notifications said no) — never a number, a choice or a contact', () => {
  const bad = []
  for (const p of OWN) {
    if (p.endsWith('lib/onboardFlow.js')) continue
    for (const m of strip(p).matchAll(/(?:local|session)Storage\b[^\n]*/gu)) bad.push(`${p.slice(ROOT.length + 1)}: ${m[0]}`)
  }
  assert.deepEqual(bad, [])
  const flow = strip(join(ROOT, 'src/lib/onboardFlow.js'))
  assert.deepEqual([...flow.matchAll(/(?:RESUME|NOTIF)_KEY = '([^']+)'/gu)].map(m => m[1]), ['nibras:onboarding:resume-checked', 'nibras:onboarding:notif-denied'])
})

test('the lookup number never goes into the URL, router state, the document title or a toast', () => {
  const src = strip(join(ROOT, 'src/components/nibras/onboarding/ContactLookup.jsx'))
  assert.doesNotMatch(src, /navigate\(|history\.|location\.|document\.title|showToast|localStorage|sessionStorage/u)
  assert.match(src, /api\.onboarding\.lookup\(body\)/u)
  const bad = []
  for (const p of OWN.filter(f => f.includes('/pages/signup/'))) {
    for (const m of strip(p).matchAll(/navigate\([^)]*\{[^}]*state:\s*\{([^}]*)\}/gu)) if (!/^\s*dir:\s*'(?:back|fwd)'\s*$/u.test(m[1])) bad.push(`${p.slice(ROOT.length + 1)}: ${m[0]}`)
  }
  assert.deepEqual(bad, [])
})

test('no colour literals, physical sides or letter spacing in the new components (the port rules)', () => {
  const bad = []
  for (const p of OWN.filter(f => f.endsWith('.jsx'))) {
    for (const m of strip(p).matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|hsl)a?\(|(?<![\w-])(?:pl|pr|ml|mr)-\d|(?<![\w-])text-(?:left|right)\b|(?<![\w-])tracking-|(?<![\w-])(?:bg|text|border)-(?:yellow|amber)/gu)) bad.push(`${p.slice(ROOT.length + 1)}: ${m[0]}`)
  }
  assert.deepEqual(bad, [])
})

test('the topic chips are real buttons with aria-pressed; the counter and results are polite live regions', () => {
  const picker = strip(join(ROOT, 'src/components/nibras/onboarding/InterestsPicker.jsx'))
  assert.match(picker, /aria-pressed=\{picked\}/u)
  assert.match(picker, /aria-expanded=\{lessOpen\}/u)
  assert.match(picker, /role="status" aria-live="polite"/u)
  assert.match(picker, /useState\(value\.less\.length > 0\)/u, '"less of" starts closed unless there is something in it')
})
