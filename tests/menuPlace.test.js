import test from 'node:test'
import assert from 'node:assert/strict'
import { placeMenu } from '../src/lib/menuPlace.js'

const rect = (left, top, w = 36, h = 36) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h })

test('LTR: menu end-aligned to a right-hand trigger', () => {
  assert.deepEqual(placeMenu(rect(1000, 100), { rtl: false, vw: 1440, vh: 900 }), { top: 142, right: 404 })
})
test('RTL: menu opens into the page from a left-hand trigger (UI-W-003)', () => {
  assert.deepEqual(placeMenu(rect(20, 100), { rtl: true, vw: 390, vh: 844 }), { top: 142, left: 20 })
})
test('never leaves the viewport on either side', () => {
  const r = placeMenu(rect(2, 100), { rtl: false, vw: 320, vh: 568, width: 184 })
  assert.ok(320 - r.right - 184 >= 8 || r.right <= 320 - 184 - 8)
  const l = placeMenu(rect(300, 100), { rtl: true, vw: 320, vh: 568, width: 184 })
  assert.ok(l.left + 184 <= 320 - 8 + 0.001)
})
test('flips above when there is no room below', () => {
  const r = placeMenu(rect(1000, 800), { rtl: false, vw: 1440, vh: 900, height: 300 })
  assert.equal(r.top, 800 - 300 - 6)
})
