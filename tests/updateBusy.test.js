// "Busy" for the update prompt (BRIEF 4.8): sign-in/up pages, typing, recording, uploading, the guest gate; and the draft savers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdBusy, isBusy, busyReasons, pageBusy, isAuthPath, resetBusy, subscribeBusy, registerDraftSaver, saveAllDrafts } from '../src/lib/update/busy.js'

const doc = (...els) => ({ querySelectorAll: () => els })

test('sign-in, sign-up and every sign-up step are auth pages; nothing else is', () => {
  for (const p of ['/login', '/login/', '/register', '/signup', '/signup/code', '/signup/birthday', '/signup/blocked']) assert.equal(isAuthPath(p), true, p)
  for (const p of ['/', '/home', '/reels', '/explore', '/loginx', '/signups', '/settings/login', '/posts/signup', '', null, undefined]) assert.equal(isAuthPath(p), false, String(p))
})

test('holding and releasing busy, counted per holder, release is idempotent', () => {
  resetBusy()
  assert.equal(isBusy(doc()), false)
  const a = holdBusy('recording'), b = holdBusy('recording'), c = holdBusy('gate')
  assert.deepEqual(busyReasons().sort(), ['gate', 'recording'])
  a(); a()
  assert.equal(isBusy(doc()), true, 'the second recording holder is still there')
  b(); c()
  assert.equal(isBusy(doc()), false)
  assert.deepEqual(busyReasons(), [])
})

test('subscribers hear about every change and a bad subscriber does not break the others', () => {
  resetBusy()
  let n = 0
  subscribeBusy(() => { throw new Error('bad') }); subscribeBusy(() => { n += 1 })
  const r = holdBusy('camera'); r()
  assert.equal(n, 2)
  resetBusy()
})

test('an unsent text anywhere on the page is busy; empty, read-only and disabled boxes are not', () => {
  resetBusy()
  assert.equal(pageBusy(doc({ value: 'half a post' })), true)
  assert.equal(pageBusy(doc({ value: '   ' })), false)
  assert.equal(pageBusy(doc({ value: 'x', readOnly: true })), false)
  assert.equal(pageBusy(doc({ value: 'x', disabled: true })), false)
  assert.equal(pageBusy(doc({ textContent: 'rich text in a contenteditable' })), true)
  assert.equal(pageBusy(doc({ textContent: '' })), false)
  assert.equal(pageBusy(null), false)
  assert.equal(pageBusy({ querySelectorAll: () => { throw new Error('odd dom') } }), false)
  assert.equal(isBusy(doc({ value: 'typing' })), true)
})

test('draft savers: all run, a failing or hanging one cannot stop the others or the reload', async () => {
  resetBusy()
  const ran = []
  registerDraftSaver(async () => { ran.push('a') })
  registerDraftSaver(() => { throw new Error('sync boom') })
  registerDraftSaver(async () => { throw new Error('async boom') })
  registerDraftSaver(() => new Promise(() => {}))
  const off = registerDraftSaver(async () => { ran.push('gone') }); off()
  const timers = []
  await saveAllDrafts({ limitMs: 10, setTimer: (f, ms) => { const id = setTimeout(f, ms); timers.push(id); return id }, clearTimer: clearTimeout })
  assert.deepEqual(ran, ['a'])
  resetBusy()
})
