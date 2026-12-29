// requireAccount: the one decision for all 16 gated actions, the open actions, and refusals (unknown action, bad target).
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()
globalThis.window = { location: { pathname: '/reels/abc', search: '' } }

const RA = await import('../src/lib/guest/requireAccount.js')
const { GATED_ACTIONS, OPEN_ACTIONS } = await import('../src/lib/guest/guest.js')

const opened = []
let t = 1000
beforeEach(() => {
  opened.length = 0
  RA.resetGate(); t = 1000; RA.setGateClock(() => t)
  RA.registerGateHost({ open: (r) => opened.push(r) })
})

const TARGET = { reel: 'r1', post: 'p1', comment: 'c1', profile: 'u1', tag: 'tag', store: 's1', product: 'x1' }
const targetFor = (rule) => (rule.kinds.length ? { kind: rule.kinds[0], id: TARGET[rule.kinds[0]] } : null)

test('all 16 gated actions: a visitor gets exactly one gate carrying the action, copy and return path', () => {
  const names = Object.keys(GATED_ACTIONS)
  assert.equal(names.length, 16)
  for (const a of names) {
    RA.resetGate(); RA.registerGateHost({ open: (r) => opened.push(r) }); opened.length = 0
    const ok = RA.requireAccount(a, targetFor(GATED_ACTIONS[a]), { signedIn: false })
    assert.equal(ok, false, a)
    assert.equal(opened.length, 1, a)
    assert.equal(opened[0].action, a)
    assert.equal(opened[0].copy, GATED_ACTIONS[a].copy)
    assert.equal(opened[0].returnTo, '/reels/abc')
  }
})

test('signed in: every gated action is allowed and nothing opens', () => {
  for (const a of Object.keys(GATED_ACTIONS)) assert.equal(RA.requireAccount(a, targetFor(GATED_ACTIONS[a]), { signedIn: true }), true, a)
  assert.equal(opened.length, 0)
})

test('open actions are always allowed, for a visitor too', () => {
  for (const a of OPEN_ACTIONS) assert.equal(RA.requireAccount(a, null, { signedIn: false }), true, a)
  assert.equal(opened.length, 0)
})

test('unknown action and a bad target are refused for everybody and open nothing', () => {
  for (const signedIn of [true, false]) {
    assert.equal(RA.requireAccount('teleport', null, { signedIn }), false)
    assert.equal(RA.requireAccount('like', { kind: 'reel', id: '../etc' }, { signedIn }), false)
    assert.equal(RA.requireAccount('like', { kind: 'profile', id: 'u1' }, { signedIn }), false)
    assert.equal(RA.requireAccount('like', null, { signedIn }), false)
    assert.equal(RA.requireAccount('create', { kind: 'reel', id: 'r1' }, { signedIn }), false)
  }
  assert.equal(opened.length, 0)
})

test('a double tap opens ONE sheet; after it closes the same action does not reopen at once', () => {
  const target = { kind: 'reel', id: 'r1' }
  RA.requireAccount('like', target, { signedIn: false })
  RA.requireAccount('like', target, { signedIn: false })
  assert.equal(opened.length, 1)
  RA.gateClosed(opened[0]); t += 300
  RA.requireAccount('like', target, { signedIn: false })
  assert.equal(opened.length, 1, 'quiet period')
  t += 2000
  RA.requireAccount('like', target, { signedIn: false })
  assert.equal(opened.length, 2)
})

test('a different action may open while nothing is open; only one at a time', () => {
  RA.requireAccount('like', { kind: 'reel', id: 'r1' }, { signedIn: false })
  RA.requireAccount('follow', { kind: 'profile', id: 'u1' }, { signedIn: false })
  assert.equal(opened.length, 1)
  assert.equal(RA.gateIsOpen(), true)
})

test('gateForPath: account-only addresses give a gate with a safe return path', () => {
  RA.gateForPath('/chats', { signedIn: false })
  assert.equal(opened.length, 1)
  assert.equal(opened[0].kind, 'path')
  assert.equal(opened[0].returnTo, '/chats')
})

test('no host mounted: nothing throws, nothing opens', () => {
  RA.resetGate()
  assert.equal(RA.requireAccount('like', { kind: 'reel', id: 'r1' }, { signedIn: false }), false)
})
