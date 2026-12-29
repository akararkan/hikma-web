// What a visitor keeps on the device: id, intent (TTL, hostile input), return path, nudge counters, watch events, cleanup.
import test from 'node:test'
import assert from 'node:assert/strict'

const { createGuestStore, GUEST_KEYS, CLEANUP_AFTER_MS, localDay } = await import('../src/lib/guest/guestStore.js')
const { isValidGuestId, INTENT_TTL_MS } = await import('../src/lib/guest/guest.js')

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m } }
function make(start = Date.UTC(2026, 11, 29, 12, 0, 0)) {
  const env = { local: mem(), session: mem(), t: start }
  const bytes = () => Uint8Array.from({ length: 16 }, (_, i) => (i * 17 + env.t) % 256)
  env.store = createGuestStore({ local: env.local, session: env.session, now: () => env.t, random: bytes })
  return env
}

test('the guest id is valid, created once, and persisted', () => {
  const e = make()
  assert.equal(e.store.peekGuestId(), null)
  const id = e.store.guestId()
  assert.ok(isValidGuestId(id))
  assert.equal(e.store.guestId(), id)
  assert.equal(e.local.getItem(GUEST_KEYS.id), id)
})

test('a junk stored id is replaced, never echoed', () => {
  const e = make()
  e.local.setItem(GUEST_KEYS.id, '<script>alert(1)</script>')
  const id = e.store.guestId()
  assert.ok(isValidGuestId(id))
  assert.notEqual(id, '<script>alert(1)</script>')
})

test('an intent is held in memory first; persisted only on request; read back once', () => {
  const e = make()
  e.store.holdIntent('like', { kind: 'reel', id: 'r1' }, '/reels/r1')
  assert.equal(e.session.getItem(GUEST_KEYS.intent), null, 'nothing written yet')
  e.store.persistIntent()
  assert.ok(e.session.getItem(GUEST_KEYS.intent))
  const got = e.store.takeIntent()
  assert.equal(got.action, 'like')
  assert.deepEqual(got.target, { kind: 'reel', id: 'r1' })
  assert.equal(e.store.takeIntent(), null, 'taken once')
  assert.equal(e.session.getItem(GUEST_KEYS.intent), null)
})

test('an intent older than 30 minutes is dropped; a future-dated one too', () => {
  const e = make()
  e.store.holdIntent('follow', { kind: 'profile', id: 'u1' }, '/u/someone'); e.store.persistIntent()
  e.t += INTENT_TTL_MS + 1000
  assert.equal(e.store.takeIntent(), null)
  e.store.holdIntent('follow', { kind: 'profile', id: 'u1' }, '/u/someone'); e.store.persistIntent()
  e.t -= 10 * 60_000
  assert.equal(e.store.takeIntent(), null)
})

test('hostile stored intents are refused: bad json, wrong shapes, evil return paths, huge strings', () => {
  const e = make()
  const hostile = [
    'not json', '[]', 'null', '"x"', '{"v":1}',
    JSON.stringify({ v: 1, action: 'like', target: { kind: 'reel', id: '../../x' }, returnTo: '/reels/r1', createdAt: e.t }),
    JSON.stringify({ v: 1, action: 'teleport', target: null, returnTo: '/reels', createdAt: e.t }),
    JSON.stringify({ v: 1, action: 'like', target: { kind: 'reel', id: 'r1' }, returnTo: 'https://evil.example/', createdAt: e.t }),
    JSON.stringify({ v: 1, action: 'like', target: { kind: 'reel', id: 'r1' }, returnTo: '//evil.example', createdAt: e.t }),
    JSON.stringify({ v: 1, action: 'like', target: { kind: 'reel', id: 'r1' }, returnTo: 'javascript:alert(1)', createdAt: e.t }),
    JSON.stringify({ v: 1, action: 'x'.repeat(100000), target: null, returnTo: '/reels', createdAt: e.t }),
  ]
  for (const raw of hostile) {
    e.session.setItem(GUEST_KEYS.intent, raw)
    const got = e.store.takeIntent()
    if (got) assert.ok(!/evil|javascript/u.test(JSON.stringify(got)), raw.slice(0, 40))
    else assert.equal(got, null)
  }
})

test('return path: only a rules-approved path is saved and read back', () => {
  const e = make()
  e.store.saveReturn('/chats')
  assert.equal(e.store.takeReturn(), '/chats')
  assert.equal(e.store.takeReturn(), null)
  e.store.saveReturn('https://evil.example/x')
  const back = e.store.takeReturn()
  assert.ok(back === null || back === '/reels', 'never the foreign address')
})

test('nudge: counts only views of 1.5 s or more; first at the 8th view; no hard wall', () => {
  const e = make()
  for (let i = 0; i < 20; i++) assert.equal(e.store.countReelView(1000), 'none')
  assert.equal(e.store.nudgeState().viewedToday, 0)
  let shown = 0, firstAt = 0
  for (let i = 1; i <= 7; i++) { if (e.store.countReelView(2000) === 'soft') { shown++; firstAt = firstAt || i } }
  assert.equal(shown, 0, 'seven views: nothing yet')
  assert.equal(e.store.countReelView(2000), 'soft', 'the eighth')
  e.t += 1000
  for (let i = 0; i < 9; i++) assert.equal(e.store.countReelView(2000), 'none', 'cooldown and spacing')
})

test('nudge: a new local day starts the count again; dismissals are remembered', () => {
  const e = make()
  for (let i = 0; i < 8; i++) e.store.countReelView(2000)
  assert.equal(e.store.nudgeState().viewedToday, 8)
  e.store.nudgeDismissed()
  assert.equal(e.store.nudgeState().dismissals, 1)
  e.t += 26 * 3600_000
  e.store.countReelView(2000)
  assert.equal(e.store.nudgeState().viewedToday, 1)
  assert.equal(e.store.nudgeState().day, localDay(e.t))
})

test('a corrupt nudge record falls back to the start state', () => {
  const e = make()
  e.local.setItem(GUEST_KEYS.nudge, '{"viewedToday":-5,"sinceNudge":"x","dismissals":1e99}')
  const s = e.store.nudgeState()
  assert.ok(Number.isSafeInteger(s.viewedToday) && s.viewedToday >= 0)
  assert.ok(Number.isSafeInteger(s.dismissals) && s.dismissals >= 0)
})

test('watch events: capped, tags bounded, topics come from the rules, and endGuestSession deletes everything', () => {
  const e = make()
  for (let i = 0; i < 300; i++) e.store.recordWatch(['fiqh', 'seerah', 'tafsir'], 9000, 10000)
  assert.ok(e.store.readWatch().length <= 200)
  e.store.recordWatch([], 5000, 10000)            // no tags: not kept
  e.store.recordWatch(['x'], -1, 10000)           // nonsense: not kept
  assert.ok(e.store.topics().length <= 8)
  e.store.endGuestSession()
  assert.equal(e.store.readWatch().length, 0)
  assert.equal(e.local.getItem(GUEST_KEYS.id), null)
  assert.equal(e.local.getItem(GUEST_KEYS.nudge), null)
})

test('cleanup: 14 days of silence forgets everything; older watch events are dropped', () => {
  const e = make()
  e.store.guestId(); e.store.recordWatch(['a', 'b'], 8000, 10000); e.store.touch()
  e.t += CLEANUP_AFTER_MS + 1000
  e.store.cleanup()
  assert.equal(e.local.getItem(GUEST_KEYS.id), null)
  assert.equal(e.store.readWatch().length, 0)
  const f = make()
  f.store.recordWatch(['a', 'b'], 8000, 10000); f.store.touch()
  f.t += 10 * 24 * 3600_000
  f.store.recordWatch(['c', 'd'], 8000, 10000); f.store.touch()
  f.t += 6 * 24 * 3600_000                      // the first is 16 days old, the second 6
  f.store.cleanup()
  assert.equal(f.store.readWatch().length, 1)
})

test('private mode: storage that throws never breaks the store', () => {
  const boom = { getItem() { throw new Error('x') }, setItem() { throw new Error('x') }, removeItem() { throw new Error('x') } }
  const store = createGuestStore({ local: boom, session: boom, now: () => 1, random: () => new Uint8Array(16) })
  assert.doesNotThrow(() => { store.guestId(); store.holdIntent('like', { kind: 'reel', id: 'r1' }, '/reels/r1'); store.persistIntent(); store.takeIntent(); store.countReelView(2000); store.recordWatch(['a'], 1000, 2000); store.cleanup() })
})
