// The demo copy of the research code matches the server's pinned codes (NibrasCodeTest.java).
import test from 'node:test'
import assert from 'node:assert/strict'
import { nibrasCode, CAPACITY } from '../src/lib/nibrasCode.js'

test('demo codes match the server, paper for paper', () => {
  assert.equal(nibrasCode(1), 'NIBRAS-BHAA-YWWG-DM51')
  assert.equal(nibrasCode(2), 'NIBRAS-41F3-HDNM-BC5V')
  assert.equal(nibrasCode(42), 'NIBRAS-APJH-DHCM-2N1E')
  assert.equal(nibrasCode(1_000_000_000_000), 'NIBRAS-38G3-ZGN0-QY8Q')
  assert.equal(nibrasCode(CAPACITY - 1n), 'NIBRAS-9XP0-WKHW-V7X0')
})

test('codes are unique and out-of-range numbers are refused', () => {
  const seen = new Set()
  for (let n = 1; n <= 5000; n++) seen.add(nibrasCode(n))
  assert.equal(seen.size, 5000)
  assert.throws(() => nibrasCode(0), RangeError)
  assert.throws(() => nibrasCode(CAPACITY), RangeError)
})
