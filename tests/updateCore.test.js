// Update-prompt rules, generated from nibras-backend/docs/update/code/update.ts (npm run update:sync). The web rules are replayed
// against the server's golden answers (golden.json is what `node out/golden.js` prints) AND against the same hand-written cases
// as update.test.ts, so the browser, the phone and the Java port cannot disagree.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as u from '../src/lib/update/update.js'

const golden = JSON.parse(readFileSync(new URL('../src/lib/update/golden.json', import.meta.url), 'utf8'))
const generated = readFileSync(new URL('../src/lib/update/update.js', import.meta.url), 'utf8')
/* Compare through JSON, exactly as golden.json was written. */
const same = (actual, expected, label) => assert.deepEqual(JSON.parse(JSON.stringify(actual ?? null)), expected, label)
const NOW = golden.now
const H = 3_600_000, D = 24 * H
const val = (r) => (r.ok ? r.value : null)
const code = (r) => (r.ok ? null : r.code)

test('the generated module is browser-safe: no Node API, no import', () => {
  assert.ok(!/\bBuffer\b|\brequire\(|\bprocess\.|^import /m.test(generated.replace(/\/\*[\s\S]*?\*\//g, '')), 'update.js must not need Node')
  assert.match(generated, /^\/\* GENERATED from nibras-backend\/docs\/update\/code\/update\.ts/)
})

test('golden has every section, and the web sections have the sizes the backend wrote', () => {
  for (const k of ['now', 'versions', 'compare', 'policies', 'rollout', 'webVersion', 'web', 'webPoll', 'chunk']) assert.ok(k in golden, k)
  assert.equal(golden.web.length, 7 * 2 * 2 * 2 * 2, 'builds x policies x busy x hidden x state')
  assert.equal(golden.webVersion.length, 7)
  assert.equal(golden.webPoll.length, 8)
  assert.equal(golden.chunk.length, 8)
})

test('golden: version.json parsing', () => {
  for (const c of golden.webVersion) same(u.parseWebVersion(c.input), c.parsed, JSON.stringify(c.input))
})

test('golden: decideWebUpdate (every build x policy x busy x hidden x snooze)', () => {
  for (const c of golden.web) same(u.decideWebUpdate(c.current, c.latest, c.state, c.ctx), c.decision, JSON.stringify(c))
})

test('golden: shouldPollWeb and chunkErrorAction', () => {
  for (const c of golden.webPoll) assert.equal(u.shouldPollWeb(c.last, NOW, c.visible), c.result, JSON.stringify(c))
  for (const c of golden.chunk) assert.equal(u.chunkErrorAction(c.last, NOW, c.busy), c.result, JSON.stringify(c))
})

test('golden: the shared version and policy rules the web copy also carries', () => {
  for (const c of golden.versions) same(u.parseVersion(c.input), c.parsed, `parse ${JSON.stringify(c.input)}`)
  for (const c of golden.policies) same(u.parsePolicy(c.input, 'android'), c.parsed, `policy ${JSON.stringify(c.input)}`)
  for (const c of golden.rollout) assert.equal(u.rolloutBucket(c.id, c.version), c.bucket, `bucket ${c.id} ${c.version}`)
})

// ── the same cases update.test.ts runs ──
test('version.json is two whole numbers', () => {
  assert.deepEqual(val(u.parseWebVersion({ build: 120, minBuild: 100, other: 1 })), { build: 120, minBuild: 100 })
  assert.deepEqual(val(u.parseWebVersion({ build: 0, minBuild: 0 })), { build: 0, minBuild: 0 })
  for (const x of [null, [], 'x']) assert.equal(code(u.parseWebVersion(x)), 'shape')
  for (const b of [-1, 1.5, '5', NaN, undefined, 2 ** 53]) assert.equal(code(u.parseWebVersion({ build: b, minBuild: 0 })), 'build')
  for (const m of [-1, 1.5, '5', undefined, 121]) assert.equal(code(u.parseWebVersion({ build: 120, minBuild: m })), 'min_build')
  assert.deepEqual(val(u.parseWebVersion({ build: 120, minBuild: 120 })), { build: 120, minBuild: 120 })
})

test('web: a new deploy is a soft toast, an old build below the minimum must refresh', () => {
  const W = { build: 120, minBuild: 110 }
  const c = (o = {}) => ({ now: NOW, busy: false, hidden: false, ...o })
  const S = u.WEB_UPDATE_START
  assert.deepEqual(u.decideWebUpdate(120, W, S, c()), { level: 'none', reason: 'up_to_date', target: null, defer: false })
  assert.equal(u.decideWebUpdate(125, W, S, c()).reason, 'up_to_date')
  assert.deepEqual(u.decideWebUpdate(115, W, S, c()), { level: 'soft', reason: 'available', target: 120, defer: false })
  assert.deepEqual(u.decideWebUpdate(109, W, S, c()), { level: 'force', reason: 'below_min', target: 120, defer: false })
  assert.equal(u.decideWebUpdate(110, W, S, c()).level, 'soft')
  for (const cur of [115, 109]) {
    assert.equal(u.decideWebUpdate(cur, W, S, c({ busy: true })).defer, true)
    assert.equal(u.decideWebUpdate(cur, W, S, c({ hidden: true })).defer, true)
  }
  assert.equal(u.decideWebUpdate(120, W, S, c({ busy: true })).defer, false)
  for (const [cur, w] of [[-1, W], [1.5, W], [115, { build: -1, minBuild: 0 }], [115, { build: 120, minBuild: 1.5 }]]) assert.equal(u.decideWebUpdate(cur, w, S, c()).reason, 'invalid_input')
  assert.equal(u.decideWebUpdate(115, W, S, c({ now: NaN })).reason, 'invalid_input')
  assert.equal(u.decideWebUpdate(0, { build: 5, minBuild: 0 }, S, c()).level, 'soft', 'build 0 is a real build')
  assert.equal(u.decideWebUpdate(0, { build: 5, minBuild: 1 }, S, c()).level, 'force')
})

test('web: Later hides the toast for one hour for that build only, and never hides a forced refresh', () => {
  const W = { build: 120, minBuild: 110 }
  const s = u.afterWebLater(120, NOW)
  const c = (now) => ({ now, busy: false, hidden: false })
  assert.deepEqual(s, { snoozedBuild: 120, snoozeUntil: NOW + u.WEB_SNOOZE_MS })
  assert.equal(u.WEB_SNOOZE_MS, H)
  for (const dt of [0, 1, H - 1]) assert.equal(u.decideWebUpdate(115, W, s, c(NOW + dt)).reason, 'snoozed', `dt ${dt}`)
  assert.equal(u.decideWebUpdate(115, W, s, c(NOW + H)).level, 'soft')
  assert.equal(u.decideWebUpdate(115, { build: 121, minBuild: 110 }, s, c(NOW + 1)).level, 'soft', 'a newer build starts again')
  assert.equal(u.decideWebUpdate(109, W, s, c(NOW + 1)).level, 'force')
  assert.equal(u.decideWebUpdate(115, W, { snoozedBuild: 120, snoozeUntil: NOW + H + 1 }, c(NOW)).level, 'soft', 'a clock that went backwards')
})

test('web: poll only in a visible tab, at most every 5 minutes; a failed chunk reloads once then asks', () => {
  assert.equal(u.WEB_POLL_MIN_MS, 300_000)
  assert.equal(u.shouldPollWeb(null, NOW, true), true)
  assert.equal(u.shouldPollWeb(null, NOW, false), false)
  assert.equal(u.shouldPollWeb(NOW - 10 * 60_000, NOW, false), false)
  assert.equal(u.shouldPollWeb(NOW - 300_000 + 1, NOW, true), false)
  assert.equal(u.shouldPollWeb(NOW - 300_000, NOW, true), true)
  assert.equal(u.shouldPollWeb(NOW + 1, NOW, true), true)
  assert.equal(u.CHUNK_RELOAD_GAP_MS, 300_000)
  assert.equal(u.chunkErrorAction(null, NOW, false), 'reload')
  assert.equal(u.chunkErrorAction(NOW - 300_000, NOW, false), 'reload')
  assert.equal(u.chunkErrorAction(NOW - 299_999, NOW, false), 'prompt')
  assert.equal(u.chunkErrorAction(NOW, NOW, false), 'prompt')
  assert.equal(u.chunkErrorAction(null, NOW, true), 'prompt')
  assert.equal(u.chunkErrorAction(NOW - D, NOW, true), 'prompt')
})

test('mutation guard: changing one rule is noticed by the golden replay', () => {
  // The golden replay above would fail if `<` became `<=` in the minimum check: prove the cases exist that tell them apart.
  const W = { build: 120, minBuild: 110 }
  const atMin = golden.web.filter(c => c.current === 110 && c.latest.minBuild === 110 && !c.ctx.busy && !c.ctx.hidden && c.state.snoozedBuild === null)
  assert.ok(atMin.length >= 1 && atMin.every(c => c.decision.level === 'soft'))
  assert.equal(u.decideWebUpdate(110, W, u.WEB_UPDATE_START, { now: NOW, busy: false, hidden: false }).level, 'soft')
})
