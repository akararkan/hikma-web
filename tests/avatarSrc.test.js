import test from 'node:test'
import assert from 'node:assert/strict'
import { avatarSrcFor } from '../src/lib/avatarSrc.js'

const A = '/api/v1/media/media/225f9a68-ab77-4d52-9eb9-d3b28ebf44a1/avatar_512.jpg'
const T = '/api/v1/media/media/225f9a68-ab77-4d52-9eb9-d3b28ebf44a1/thumb_sq150.jpg'

test('small avatars use the micro thumbnail', () => {
  assert.equal(avatarSrcFor(A, 38, 1), T)
  assert.equal(avatarSrcFor(A, 48, 2), T)          // 96 px
  assert.equal(avatarSrcFor(A, 50, 3), T)          // exactly 150 px
})
test('large avatars keep the full image', () => {
  assert.equal(avatarSrcFor(A, 64, 3), A)          // 192 px
  assert.equal(avatarSrcFor(A, 160, 1), A)
  assert.equal(avatarSrcFor(A, 120, 1), T)          // 120 px still fits the 150-px thumbnail
})
test('absolute URLs and query strings are preserved', () => {
  assert.equal(avatarSrcFor('https://cdn.example.test/m/9/avatar_512.jpg?v=3', 40, 2), 'https://cdn.example.test/m/9/thumb_sq150.jpg?v=3')
})
test('anything that is not the avatar rendition passes through', () => {
  for (const u of ['', null, undefined, 'https://picsum.photos/seed/x/200/200', '/m/1/thumb_320.jpg', '/m/1/avatar_512.png', '/m/1/avatar_5120.jpg'])
    assert.equal(avatarSrcFor(u, 38, 1), u)
})
test('an unknown size is not guessed at', () => {
  assert.equal(avatarSrcFor(A, 0, 1), A)
  assert.equal(avatarSrcFor(A, undefined, 2), A)
})
