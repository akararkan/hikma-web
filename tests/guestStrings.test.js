// Guest strings: every gated action's sheet text exists, no key is missing or empty, nothing shows a raw key.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const { GUEST_STRINGS, GATE_KEYS, guestText, waitMessage, guestKeysOf } = await import('../src/lib/guestStrings.js')
const { GATED_ACTIONS } = await import('../src/lib/guest/guest.js')
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('every gated action has copy, and every copy key is a defined string', () => {
  for (const [action, rule] of Object.entries(GATED_ACTIONS)) {
    assert.ok(GATE_KEYS.includes(rule.copy), `${action}: ${rule.copy} listed`)
    assert.ok(GUEST_STRINGS.en[rule.copy], `${action}: ${rule.copy} defined`)
  }
  for (const k of GATE_KEYS) assert.ok(GUEST_STRINGS.en[k], k)
})

test('no empty strings; English only (no ar / ckb / kmr drafts)', () => {
  for (const k of guestKeysOf()) assert.ok(String(GUEST_STRINGS.en[k]).trim().length > 0, k)
  assert.deepEqual(Object.keys(GUEST_STRINGS), ['en'])
})

test('an unknown key shows nothing, never the key; variables are filled', () => {
  assert.equal(guestText('nope.nothing'), '')
  assert.equal(guestText('net.wait', { n: 7 }), 'Please wait 7 seconds')
  assert.equal(waitMessage(1), 'Please wait 1 second')
  assert.equal(waitMessage(0), 'Please wait 1 second')
  assert.equal(waitMessage(12.2), 'Please wait 13 seconds')
})

test('the brief texts for the main gates are exactly the drafted ones', () => {
  assert.equal(GUEST_STRINGS.en['gate.like'], 'Sign up to like this')
  assert.equal(GUEST_STRINGS.en['gate.comment'], 'Sign up to join the conversation')
  assert.equal(GUEST_STRINGS.en['net.offline'], 'No connection')
})

test('every guestText key used in the guest sources exists', () => {
  const files = ['src/components/guest/GateHost.jsx', 'src/components/guest/GatePage.jsx', 'src/components/guest/GuestLayout.jsx', 'src/components/guest/JoinRow.jsx', 'src/components/guest/GuestShare.jsx', 'src/components/guest/GuestState.jsx', 'src/components/guest/AppBanner.jsx', 'src/components/guest/GuestSettingsSheet.jsx', 'src/components/guest/NotAvailable.jsx', 'src/pages/guest/GuestHomePage.jsx', 'src/pages/guest/GuestExplorePage.jsx', 'src/pages/guest/GuestSearchPage.jsx', 'src/pages/guest/GuestTagPage.jsx', 'src/pages/guest/GuestPostPage.jsx', 'src/pages/guest/GuestProfilePage.jsx', 'src/pages/guest/InfoPage.jsx', 'src/pages/signup/InterestsPage.jsx']
  const missing = []
  for (const f of files) {
    const src = readFileSync(join(ROOT, f), 'utf8')
    for (const m of src.matchAll(/\bg?t\(\s*'([a-zA-Z]+\.[a-zA-Z.]+)'/gu)) {
      const key = m[1]
      if (/^(gate|gatePage|unavailable|nav|settings|composer|comments|home|explore|search|tag|profile|reels|net|banner|replay|interests|info|share|more)\./u.test(key) && !GUEST_STRINGS.en[key]) missing.push(`${f}: ${key}`)
    }
  }
  assert.deepEqual(missing, [])
})
