/* The story player's fail-closed rule (components/story/storyGate.js): a frame that is not approved never plays. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { frameGate, framePlayable } from '../src/components/story/storyGate.js'
import { mapContractItem, mapLegacyRow } from '../src/lib/storyItems.js'

const contract = (moderation) => mapContractItem({ id: 's1', authorId: 'a1', type: 'VIDEO', media: { url: '/m/x.mp4' }, moderation })
const legacy = (moderationStatus) => mapLegacyRow({ storyId: 's1', authorId: 'a1', storyType: 'IMAGE', mediaUrl: '/m/x.jpg', moderationStatus })

test('an approved frame (or one with no marker) is open for everyone', () => {
  for (const it of [contract('APPROVED'), contract(undefined), legacy(null), legacy('APPROVED')]) {
    assert.equal(frameGate(it, false).gate, 'open')
    assert.equal(frameGate(it, true).gate, 'open')
    assert.equal(framePlayable(it, false), true)
  }
})

test('a frame that is waiting is held for its author and closed for everyone else', () => {
  for (const [it, state] of [[contract('PENDING'), 'checking'], [contract('UNDER_REVIEW'), 'review'], [legacy('PENDING'), 'checking'], [legacy('IN_REVIEW'), 'review'], [legacy('PENDING_REVIEW'), 'checking']]) {
    assert.deepEqual(frameGate(it, true), { gate: 'held', state })
    assert.deepEqual(frameGate(it, false), { gate: 'closed', state })
    assert.equal(framePlayable(it, true), false)
    assert.equal(framePlayable(it, false), false)
  }
})

test('a rejected frame shows no content to anyone', () => {
  for (const it of [contract('REJECTED'), legacy('REJECTED')]) {
    assert.deepEqual(frameGate(it, true), { gate: 'removed', state: 'removed' })
    assert.deepEqual(frameGate(it, false), { gate: 'closed', state: 'removed' })
  }
})

test('a marker this client does not know is not approval', () => {
  for (const marker of ['SCAN_FAILED', 'PENDING_SCAN', 'BLOCKED', 'something-new']) {
    assert.equal(frameGate(contract(marker), false).gate, 'closed', marker)
    assert.equal(frameGate(contract(marker), true).gate, 'held', marker)
    assert.equal(frameGate(legacy(marker), false).gate, 'closed', marker)
  }
})

test('no frame at all is closed', () => {
  assert.equal(frameGate(null, false).gate, 'closed')
  assert.equal(framePlayable(undefined, true), false)
})
