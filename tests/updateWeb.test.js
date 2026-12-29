// The web update prompt: the controller (lib/update/updateWeb.js) with a fake clock, fake fetch, fake storage and fake timers.
// Covers AC12 (poll rules, Later), AC13 (force), AC14 (failed chunk, no loop in 20 tries), E22, E23 and the storage rules.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebUpdater, FORCE_BUSY_MAX_MS, CHUNK_DEDUPE_MS, FETCH_TIMEOUT_MS } from '../src/lib/update/updateWeb.js'
import { readWebState, writeWebState, readChunkReload, writeChunkReload, WEB_STATE_KEY, CHUNK_RELOAD_KEY } from '../src/lib/update/webStore.js'
import { isChunkError, installChunkGuard } from '../src/lib/update/chunkGuard.js'
import { WEB_POLL_MIN_MS, WEB_SNOOZE_MS, WEB_UPDATE_START } from '../src/lib/update/update.js'

const T0 = Date.UTC(2026, 11, 29, 12, 0, 0)
const MIN = 60_000

const memory = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)) }, removeItem: k => { m.delete(k) }, _m: m } }
const throwing = () => ({ getItem() { throw new Error('blocked') }, setItem() { throw new Error('quota') }, removeItem() { throw new Error('blocked') } })

/* Fake timers driven by the fake clock: advance(ms) fires due timers in order. */
function world(opts = {}) {
  const w = {
    t: T0, visible: true, busy: false, answers: [], fetches: [], reloads: 0, saved: 0, timers: new Map(), nextId: 1,
    local: opts.local ?? memory(), session: opts.session ?? memory(),
    visibilityHandlers: [],
  }
  const timers = {
    setTimeout: (f, ms) => { const id = w.nextId++; w.timers.set(id, { at: w.t + ms, f }); return id },
    clearTimeout: (id) => { w.timers.delete(id) },
  }
  w.fetchFn = async (url, init) => {
    w.fetches.push({ url, init, at: w.t })
    const a = w.answers.length > 1 ? w.answers.shift() : w.answers[0]
    if (a instanceof Error) throw a
    if (a === 'hang') return new Promise(() => {})
    return { ok: a.ok ?? true, json: async () => { if (a.bad) throw new Error('not json'); return a.body } }
  }
  w.advance = async (ms) => {
    const end = w.t + ms
    for (;;) {
      const due = [...w.timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      w.t = Math.max(w.t, due[1].at); w.timers.delete(due[0]); due[1].f()
      await flush()
    }
    w.t = end
    await flush()
  }
  w.make = (extra = {}) => createWebUpdater({
    current: 100, url: '/version.json', fetchFn: w.fetchFn, now: () => w.t, local: w.local, session: w.session,
    isVisible: () => w.visible, isBusy: () => w.busy, saveDrafts: async () => { w.saved += 1 }, reload: () => { w.reloads += 1 },
    timers, events: { on: (n, f) => { w.visibilityHandlers.push(f); return () => {} } }, ...extra,
  })
  w.show = async (v) => { w.visible = v; for (const f of w.visibilityHandlers) f(); await flush() }
  return w
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
const ok = (build, minBuild = 0) => ({ body: { build, minBuild } })

test('page load fetches /version.json once with no-store, no cookies, no custom headers', async () => {
  const w = world(); w.answers = [ok(100)]
  const u = w.make(); u.start(); await flush()
  assert.equal(w.fetches.length, 1)
  assert.equal(w.fetches[0].url, '/version.json')
  assert.equal(w.fetches[0].init.cache, 'no-store')
  assert.equal(w.fetches[0].init.credentials, 'omit')
  assert.deepEqual(Object.keys(w.fetches[0].init.headers), ['Accept'])
  assert.equal(u.getSnapshot().mode, 'none', 'same build: up to date')
  u.stop()
})

test('a newer build shows the soft toast; Later hides it for exactly one hour for that build', async () => {
  const w = world(); w.answers = [ok(101)]
  const u = w.make(); u.start(); await flush()
  assert.deepEqual(u.getSnapshot(), { mode: 'soft', reason: 'available', target: 101 })
  u.later()
  assert.equal(u.getSnapshot().mode, 'none')
  assert.deepEqual(JSON.parse(w.local._m.get(WEB_STATE_KEY)), { snoozedBuild: 101, snoozeUntil: T0 + WEB_SNOOZE_MS })
  await w.advance(WEB_SNOOZE_MS - MIN)            // polls happen every ~5 min: still hidden at 59 minutes
  assert.equal(u.getSnapshot().mode, 'none', 'hidden for the hour')
  await w.advance(2 * MIN + 2 * MIN)              // past the hour and past the next tick
  assert.equal(u.getSnapshot().mode, 'soft', 'back after the hour')
  u.stop()
})

test('Later is for that build only: a newer deploy shows the toast again at once', async () => {
  const w = world(); w.answers = [ok(101), ok(102)]
  const u = w.make(); u.start(); await flush()
  u.later()
  await w.advance(WEB_POLL_MIN_MS + 2000)
  assert.deepEqual(u.getSnapshot(), { mode: 'soft', reason: 'available', target: 102 })
  u.stop()
})

test('polling: visible tab only, never twice inside 5 minutes, a hidden tab never fetches', async () => {
  const w = world(); w.answers = [ok(100)]
  const u = w.make(); u.start(); await flush()
  assert.equal(w.fetches.length, 1)
  await u.poll(); await u.poll()
  assert.equal(w.fetches.length, 1, 'asking again at once does nothing')
  await w.show(true)
  assert.equal(w.fetches.length, 1, 'becoming visible inside 5 minutes does not fetch again')
  await w.advance(WEB_POLL_MIN_MS - 5000)
  assert.equal(w.fetches.length, 1)
  await w.advance(10_000)
  assert.equal(w.fetches.length, 2, 'the 5 minute tick fetches')
  await w.show(false)
  await w.advance(30 * MIN)
  assert.equal(w.fetches.length, 2, 'a hidden tab is never polled')
  await w.show(true)
  assert.equal(w.fetches.length, 3, 'visible again and 5 minutes are long gone: one fetch')
  await w.advance(14 * MIN)
  assert.equal(w.fetches.length, 5, 'then once per 5 minutes while visible')
  u.stop()
})

test('a hidden tab at page load does not fetch until it is seen', async () => {
  const w = world(); w.visible = false; w.answers = [ok(105)]
  const u = w.make(); u.start(); await flush()
  assert.equal(w.fetches.length, 0)
  await w.show(true)
  assert.equal(w.fetches.length, 1)
  assert.equal(u.getSnapshot().mode, 'soft')
  u.stop()
})

test('a failed, slow, wrong or invalid answer is silent and keeps the last good one; nothing throws', async () => {
  const w = world(); w.answers = [ok(101), new Error('offline'), { ok: false }, { bad: true }, ok(), { body: { build: 5, minBuild: 9 } }]
  const u = w.make(); u.start(); await flush()
  assert.equal(u.getSnapshot().mode, 'soft')
  for (let i = 0; i < 5; i++) { await w.advance(WEB_POLL_MIN_MS + 2000); assert.equal(u.getSnapshot().mode, 'soft', `bad answer ${i} keeps the toast`) }
  u.stop()
})

test('a slow answer is cut off after the timeout and a build that never answered never prompts', async () => {
  const w = world(); w.answers = ['hang']
  const u = w.make(); u.start(); await flush()
  await w.advance(FETCH_TIMEOUT_MS + 1)
  assert.equal(u.getSnapshot().mode, 'none')
  assert.ok(FETCH_TIMEOUT_MS >= 1500 && FETCH_TIMEOUT_MS <= 5000, 'timeout is 1.5 to 5 seconds')
  u.stop()
})

test('FORCE: a build below minBuild shows the dialog; it stays; Refresh saves drafts then reloads, once', async () => {
  const w = world(); w.answers = [ok(120, 110)]
  const u = w.make(); u.start(); await flush()
  assert.deepEqual(u.getSnapshot(), { mode: 'force', reason: 'below_min', target: 120 })
  u.later()                                           // there is no Later for a forced person
  assert.equal(u.getSnapshot().mode, 'force')
  assert.equal(w.local._m.has(WEB_STATE_KEY), false)
  await Promise.all([u.refresh(), u.refresh(), u.refresh()])
  assert.equal(w.saved, 1, 'drafts saved first, once')
  assert.equal(w.reloads, 1, 'a double click reloads once')
  u.stop()
})

test('Refresh reloads even when saving the drafts throws', async () => {
  const w = world()
  const u = w.make({ saveDrafts: async () => { throw new Error('disk full') } })
  await u.refresh()
  assert.equal(w.reloads, 1)
})

test('BUSY: no toast over a busy person; it appears after the action ends', async () => {
  const w = world(); w.answers = [ok(101)]; w.busy = true
  const u = w.make(); u.start(); await flush()
  assert.equal(u.getSnapshot().mode, 'none', 'busy: wait')
  w.busy = false; u.recheck()
  assert.equal(u.getSnapshot().mode, 'soft', 'after the action: show')
  u.stop()
})

test('BUSY: a forced person waits for the action, at most 5 minutes, then sees the dialog anyway', async () => {
  const w = world(); w.answers = [ok(120, 110)]; w.busy = true
  const u = w.make(); u.start(); await flush()
  assert.equal(u.getSnapshot().mode, 'none')
  u.recheck(); await w.advance(FORCE_BUSY_MAX_MS - MIN); u.recheck()
  assert.equal(u.getSnapshot().mode, 'none', 'still waiting at 4 minutes')
  await w.advance(2 * MIN); u.recheck()
  assert.equal(u.getSnapshot().mode, 'force', 'after 5 minutes: shown anyway')
  u.stop()
})

test('BUSY: a forced person whose action ends sees the dialog at once', async () => {
  const w = world(); w.answers = [ok(120, 110)]; w.busy = true
  const u = w.make(); u.start(); await flush()
  w.busy = false; u.recheck()
  assert.equal(u.getSnapshot().mode, 'force')
  u.stop()
})

test('a hidden tab is never prompted (E23): the prompt waits until the tab is seen', async () => {
  const w = world(); w.answers = [ok(101)]
  const u = w.make(); u.start(); await flush()
  u.later(); w.local._m.clear()                      // clean slate: no snooze
  await w.show(false)
  w.answers = [ok(130, 110)]
  await w.advance(20 * MIN); u.recheck()
  assert.equal(u.getSnapshot().mode, 'none', 'hidden: nothing, not even force')
  await w.show(true)
  assert.equal(u.getSnapshot().mode, 'force')
  u.stop()
})

test('development builds and builds that do not know their number never prompt and never fetch', async () => {
  for (const extra of [{ devBuild: true }, { current: null }, { current: -1 }, { current: 1.5 }]) {
    const w = world(); w.answers = [ok(999, 500)]
    const u = w.make(extra); u.start(); await flush()
    assert.equal(w.fetches.length, 0, JSON.stringify(extra))
    assert.equal(u.getSnapshot().mode, 'none')
    u.stop()
  }
})

test('E22: the very first visit, same build as the server: nothing to say', async () => {
  const w = world(); w.answers = [ok(100, 0)]
  const u = w.make(); u.start(); await flush()
  assert.equal(u.getSnapshot().mode, 'none')
  u.stop()
})

// ── storage ──
test('storage that throws never breaks anything (every read and write is guarded)', async () => {
  assert.deepEqual(readWebState(throwing()), WEB_UPDATE_START)
  assert.deepEqual(readWebState(null), WEB_UPDATE_START)
  assert.equal(writeWebState({ snoozedBuild: 1, snoozeUntil: 2 }, throwing()), false)
  assert.equal(readChunkReload(throwing()), null)
  assert.equal(writeChunkReload(5, throwing()), false)
  const w = world({ local: throwing(), session: throwing() }); w.answers = [ok(101)]
  const u = w.make(); u.start(); await flush()
  assert.equal(u.getSnapshot().mode, 'soft')
  u.later()                                          // cannot be saved: still hidden for this page life, and nothing throws
  assert.equal(u.getSnapshot().mode, 'none')
  await w.advance(WEB_POLL_MIN_MS + 2000)
  assert.equal(u.getSnapshot().mode, 'none', 'the in-memory Later holds')
  u.stop()
})

test('stored values of the wrong shape count as nothing saved', () => {
  for (const raw of ['', 'x', '{', '[]', 'null', '{"snoozedBuild":"a","snoozeUntil":"b"}', '{"snoozedBuild":-1,"snoozeUntil":1.5}']) {
    const s = memory(); s.setItem(WEB_STATE_KEY, raw)
    assert.deepEqual(readWebState(s), { snoozedBuild: null, snoozeUntil: 0 }, raw)
  }
  const s = memory(); s.setItem(CHUNK_RELOAD_KEY, 'abc'); assert.equal(readChunkReload(s), null)
  s.setItem(CHUNK_RELOAD_KEY, '123'); assert.equal(readChunkReload(s), 123)
})

// ── failed chunk ──
test('AC14: a failed chunk reloads ONCE, the second failure within 5 minutes shows the dialog', () => {
  const w = world(); const u = w.make()
  assert.equal(u.onChunkError(), 'reload')
  assert.equal(w.reloads, 1)
  assert.equal(readChunkReload(w.session), T0)
  // the page reloads: a brand new controller, the same sessionStorage, 30 seconds later
  w.t += 30_000
  const u2 = w.make()
  assert.equal(u2.onChunkError(), 'prompt')
  assert.equal(w.reloads, 1, 'no second reload')
  assert.deepEqual(u2.getSnapshot(), { mode: 'force', reason: 'chunk', target: null })
})

test('a chunk failure after 5 minutes reloads once more (a later deploy), not forever', () => {
  const w = world(); w.session.setItem(CHUNK_RELOAD_KEY, String(T0)); w.t = T0 + 5 * MIN
  assert.equal(w.make().onChunkError(), 'reload')
  assert.equal(w.reloads, 1)
})

test('a busy person gets the dialog on the FIRST chunk failure, with no reload', () => {
  const w = world(); w.busy = true
  const u = w.make()
  assert.equal(u.onChunkError(), 'prompt')
  assert.equal(w.reloads, 0)
  assert.equal(u.getSnapshot().mode, 'force')
})

test('the event and the error boundary reporting ONE failure count once', () => {
  const w = world(); const u = w.make()
  assert.equal(u.onChunkError(), 'reload')
  w.t += CHUNK_DEDUPE_MS - 1
  assert.equal(u.onChunkError(), 'duplicate')
  assert.equal(w.reloads, 1)
})

test('no reload loop in 20 tries: whatever happens, at most one reload per 5 minutes', () => {
  const w = world()
  let page = w.make()
  for (let i = 0; i < 20; i++) {
    w.t += 10_000                                        // each try: the page reloads, loads, fails again 10 s later
    const r = page.onChunkError()
    if (r === 'reload') page = w.make()                  // a reload makes a fresh controller (memory gone, sessionStorage kept)
  }
  assert.equal(w.reloads, 1, '20 failures in 200 seconds cause exactly one reload')
})

test('over a long broken day the reloads are at least 5 minutes apart', () => {
  const w = world(); const at = []
  let page = w.make()
  for (let i = 0; i < 400; i++) {
    w.t += 10_000
    if (page.onChunkError() === 'reload') { at.push(w.t); page = w.make() }
  }
  assert.ok(at.length >= 2)
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 5 * MIN, `reload ${i} came ${(at[i] - at[i - 1]) / 1000}s after the previous`)
})

test('no reload loop when sessionStorage refuses the write: the dialog, never a reload', () => {
  const w = world({ session: throwing() })
  for (let i = 0; i < 20; i++) { w.t += 20_000; assert.equal(w.make().onChunkError(), 'prompt') }
  assert.equal(w.reloads, 0)
})

test('development builds ignore chunk errors', () => {
  const w = world(); assert.equal(w.make({ devBuild: true }).onChunkError(), 'ignored'); assert.equal(w.reloads, 0)
})

test('the chunk guard recognises the browsers\' wording and listens to vite:preloadError', () => {
  for (const m of ['Failed to fetch dynamically imported module: https://x/assets/a-1.js', 'error loading dynamically imported module', 'Importing a module script failed.', 'Unable to preload CSS for /assets/a.css']) assert.equal(isChunkError(new TypeError(m)), true, m)
  for (const e of [new Error('x is not a function'), null, undefined, {}, 'boom']) assert.equal(isChunkError(e), false)
  const handlers = {}
  const target = { addEventListener: (n, f) => { handlers[n] = f }, removeEventListener: (n) => { delete handlers[n] } }
  const seen = []
  const stop = installChunkGuard(p => seen.push(p), target)
  handlers['vite:preloadError']({ payload: 'p' }); assert.deepEqual(seen, ['p'])
  stop(); assert.equal(handlers['vite:preloadError'], undefined)
  installChunkGuard(() => { throw new Error('boom') }, target); assert.doesNotThrow(() => handlers['vite:preloadError']({}))
  assert.doesNotThrow(() => installChunkGuard(() => {}, null))
})
