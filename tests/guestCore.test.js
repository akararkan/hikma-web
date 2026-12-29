// Guest-mode rules, generated from nibras-backend/docs/guest/code/guest.ts (npm run guest:sync). The server's golden.json is replayed
// against the generated JavaScript, section by section: the Java port, the phone and this browser copy must give the same answers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as g from '../src/lib/guest/guest.js'

const golden = JSON.parse(readFileSync(new URL('../src/lib/guest/golden.json', import.meta.url), 'utf8'))
/* Compare through JSON, exactly as golden.json was written (undefined keys vanish, Infinity is not expected). */
const same = (actual, expected, label) => assert.deepEqual(JSON.parse(JSON.stringify(actual ?? null)), expected, label)
const NOW = golden.now
const GUEST = g.GUEST, MEMBER = g.MEMBER
const sessionOf = (signedIn) => (signedIn ? MEMBER : GUEST)

test('golden has every section this test replays', () => {
  for (const k of ['now', 'actions', 'badTargets', 'routes', 'landing', 'intents', 'intentParse', 'nudge', 'guestId', 'topics', 'visibility', 'visibilityCounts', 'profiles', 'budgets', 'cache', 'strip', 'routeTable']) assert.ok(k in golden, k)
})

test('golden: actions (68 decisions for guests and members) and bad targets', () => {
  assert.equal(golden.actions.length, 68)
  for (const c of golden.actions) same(g.decideAction(sessionOf(c.signedIn), c.action, c.target), c.decision, `${c.action} signedIn=${c.signedIn}`)
  assert.equal(golden.badTargets.length, 8)
  for (const c of golden.badTargets) same(g.decideAction(sessionOf(c.signedIn), c.action, c.target), c.decision, `bad ${c.action}`)
})

test('golden: routes, hostile paths, return paths and access', () => {
  assert.equal(golden.routes.length, 26)
  for (const c of golden.routes) {
    same(g.parseRoute(c.input), c.parsed, `parse ${c.input}`)
    assert.equal(g.sanitizeReturnTo(c.input), c.sanitized, `sanitize ${c.input}`)
    same(g.accessFor(GUEST, c.input), c.guest, `guest ${c.input}`)
    same(g.accessFor(MEMBER, c.input), c.member, `member ${c.input}`)
  }
})

test('golden: landing', () => {
  assert.equal(golden.landing.length, 10)
  for (const c of golden.landing) assert.equal(g.resolveLanding(c.input), c.path, JSON.stringify(c.input))
})

test('golden: intents build and replay plan', () => {
  assert.equal(golden.intents.length, 14)
  for (const c of golden.intents) {
    const built = g.buildIntent(c.action, c.target, c.returnTo, NOW)
    same(built, c.built, `build ${c.action}`)
    same(built.ok ? g.planReplay(built.value) : null, c.plan, `plan ${c.action}`)
  }
})

test('golden: intents read back (hostile input)', () => {
  assert.equal(golden.intentParse.length, 12)
  for (const c of golden.intentParse) same(g.parseIntent(c.raw, c.now), c.result, c.name)
})

test('golden: the nudge sessions', () => {
  const session = (n, cfg = g.NUDGE, start = g.NUDGE_START, today = '2026-12-29', t0 = NOW, step = 20_000, dismissAfterEachSoft = false) => {
    let s = start, t = t0
    const shown = []
    for (let i = 1; i <= n; i++) {
      const r = g.onReelViewed(s, today, t, cfg); s = r.state
      if (r.show !== 'none') { shown.push([i, r.show]); if (dismissAfterEachSoft && r.show === 'soft') s = g.onNudgeDismissed(s) }
      t += step
    }
    return { shown, final: s }
  }
  const hard = { ...g.NUDGE, hardWallPerDay: 50 }
  same(session(70), golden.nudge.plain, 'plain')
  same(session(150, g.NUDGE, g.NUDGE_START, '2026-12-29', NOW, 20_000, true), golden.nudge.dismissing, 'dismissing')
  same(session(30, g.NUDGE, g.NUDGE_START, '2026-12-29', NOW, 1_000), golden.nudge.fastThenCooldown, 'fast then cooldown')
  same(session(60, hard), golden.nudge.hardWall, 'hard wall')
  same(g.onReelViewed(session(60, hard).final, '2026-12-30', NOW + 86_400_000, hard), golden.nudge.nextDay, 'next day')
  assert.deepEqual(golden.nudge.plain.shown.map(x => x[0]), [8, 18, 28, 38, 48, 58, 68], 'first at 8, then every 10')
  assert.equal(g.NUDGE.hardWallPerDay, null, 'no hard wall')
})

test('golden: guest ids (the browser copy must not need Buffer)', () => {
  const bytes = (f) => Uint8Array.from({ length: 16 }, (_, i) => f(i))
  const made = [g.generateGuestId(bytes(i => i * 17)), g.generateGuestId(new Uint8Array(16)), g.generateGuestId(new Uint8Array(16).fill(255)), g.generateGuestId(new Uint8Array(15))]
  same(made, golden.guestId.generated, 'generated')
  for (const c of golden.guestId.valid) assert.equal(g.isValidGuestId(c.s), c.valid, c.s)
  const saved = globalThis.Buffer
  try {
    globalThis.Buffer = undefined
    same(g.generateGuestId(bytes(i => i * 17)), golden.guestId.generated[0], 'works with no Buffer')
  } finally { globalThis.Buffer = saved }
})

test('golden: topics from watching', () => {
  assert.equal(golden.topics.length, 8)
  for (const c of golden.topics) same(g.topicsFromWatch(c.events), c.topics, JSON.stringify(c.events).slice(0, 60))
})

test('golden: visibility (249 cases) and the counts', () => {
  assert.equal(golden.visibility.length, 249)
  for (const c of golden.visibility) {
    const abs = { ...c.item, publishedAt: c.item.publishedAt === null ? null : NOW + c.item.publishedAt * 1000, expiresAt: c.item.expiresAt === null ? null : NOW + c.item.expiresAt * 1000 }
    assert.equal(g.itemGuestVisible(abs, c.owner, NOW), c.visible, `visible ${c.name}`)
    assert.equal(g.itemIndexable(abs, c.owner, NOW), c.indexable, `indexable ${c.name}`)
    assert.equal(g.ownerGuestVisible(c.owner), c.ownerVisible, `owner ${c.name}`)
  }
  const v = golden.visibility
  same({ cases: v.length, visible: v.filter(c => c.visible).length, indexable: v.filter(c => c.indexable).length, ownerVisible: v.filter(c => c.ownerVisible).length }, golden.visibilityCounts, 'counts')
})

test('golden: public profiles (the 9-key allow-list)', () => {
  const ROW = { id: 'u1', username: 'aso.karim', displayName: 'Aso  Karim', avatarUrl: 'https://cdn.example.test/a.jpg', bio: 'Hello\nworld', verified: true, followersCount: 10, followingCount: 5, postsCount: 3,
    suspended: false, deleted: false, isPrivate: false, guestVisible: true, ageGroup: 'adult', flagged: false, searchIndexable: true, phone: '+9647501234567', phoneHmac: 'dead', birthDate: '2001-02-03', email: 'a@b.test' }
  assert.equal(golden.profiles.length, 12)
  for (const c of golden.profiles) same(g.toPublicProfile({ ...ROW, ...c.patch }), c.result, JSON.stringify(c.patch))
  const good = g.toPublicProfile(ROW)
  assert.deepEqual(Object.keys(good.value).sort(), [...g.PUBLIC_PROFILE_KEYS].sort())
})

test('golden: abuse budgets', () => {
  const seq = (kind, device, n, step) => {
    let ip = [], dev = device ? [] : null; const allowed = []; let last = 0
    for (let i = 0; i < n; i++) { const r = g.decideGuestBudget(kind, ip, dev, NOW + i * step); ip = r.ipStamps; dev = r.deviceStamps; if (r.allowed) allowed.push(i); last = r.retryAfterMs }
    return { allowedCount: allowed.length, firstRefused: allowed.length < n ? (Array.from({ length: n }, (_, i) => i).find(i => !allowed.includes(i)) ?? null) : null, lastRetryAfterMs: last }
  }
  same(seq('page', true, 100, 100), golden.budgets.page, 'page')
  same(seq('page', false, 100, 100), golden.budgets.pageNoDevice, 'page without a device id')
  same(seq('search', true, 50, 100), golden.budgets.search, 'search')
  same([0, 1, 2, 3, 4, 5].map(i => g.slidingWindow([NOW, NOW + 1, NOW + 2], NOW + i * 500, 3, 1000)), golden.budgets.window, 'window')
})

test('golden: cache policy and viewer-field removal', () => {
  assert.equal(golden.cache.length, 22)
  for (const c of golden.cache) same(g.cachePolicy(c.endpoint, c.credentials), c.policy, `${c.endpoint} ${c.credentials}`)
  for (const c of golden.strip) same(g.stripViewerFields(c.input), c.output, 'strip')
})

test('golden: the route table (26 routes) is the generated one', () => {
  const table = g.ROUTES.map(r => ({ screen: r.screen, seg: r.seg.map(s => (typeof s === 'string' ? s : `<${s.source}>`)), open: r.open }))
  same(table, golden.routeTable, 'routeTable')
  assert.equal(golden.routeTable.length, 26)
})
