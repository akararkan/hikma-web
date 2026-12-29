// BlurHash decoder tests (pure core). Run: `node --test tests/`
import test from 'node:test'
import assert from 'node:assert/strict'
import { decode83, blurHashInfo, isBlurHash, decodeBlurHash, blurHashSize } from '../src/lib/blurhash.js'
import { placeholderBackground } from '../src/lib/thumbhash.js'

const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~'
const encode83 = (value, length) => {
  let out = ''
  for (let i = 1; i <= length; i++) out += CHARS[Math.floor(value / Math.pow(83, length - i)) % 83]
  return out
}

test('base83 round trip', () => {
  for (const v of [0, 1, 82, 83, 6888, 16777215]) assert.equal(decode83(encode83(v, 4)), v)
  assert.ok(Number.isNaN(decode83('a b')))
})

test('header: the canonical example is 4×3 components and 28 chars', () => {
  assert.deepEqual(blurHashInfo('LEHV6nWB2yk8pyo0adR*.7kCMdnj'), { numX: 4, numY: 3 })
  assert.equal(isBlurHash('LEHV6nWB2yk8pyo0adR*.7kCMdnj'), true)
})

test('malformed hashes are rejected, never thrown', () => {
  for (const bad of [null, undefined, '', 'abc', 'LEHV6nWB2yk8pyo0adR*.7kCMdn', 'LEHV6nWB2yk8pyo0adR*.7kCMdnjX', 'LEHV6nWB2yk8pyo0adR*.7kCMd j'])
    assert.equal(decodeBlurHash(bad, 8, 8), null)
})

test('a DC-only hash decodes to a uniform image of exactly that colour', () => {
  const rgb = (0x40 << 16) | (0x80 << 8) | 0xc0
  const hash = '00' + encode83(rgb, 4)        // size flag 0 → 1×1 component; quantised max irrelevant
  const px = decodeBlurHash(hash, 5, 3)
  assert.equal(px.length, 5 * 3 * 4)
  for (let i = 0; i < px.length; i += 4) assert.deepEqual([px[i], px[i + 1], px[i + 2], px[i + 3]], [0x40, 0x80, 0xc0, 255])
})

test('the canonical example decodes to a full, opaque, non-uniform bitmap', () => {
  const px = decodeBlurHash('LEHV6nWB2yk8pyo0adR*.7kCMdnj', 32, 32)
  assert.equal(px.length, 32 * 32 * 4)
  let min = 255, max = 0
  for (let i = 0; i < px.length; i += 4) { assert.equal(px[i + 3], 255); min = Math.min(min, px[i]); max = Math.max(max, px[i]) }
  assert.ok(max - min > 20, 'AC components must vary the picture')
})

test('bitmap keeps the aspect ratio with a 32px long edge', () => {
  assert.deepEqual(blurHashSize(2), { w: 32, h: 16 })
  assert.deepEqual(blurHashSize(0.5), { w: 16, h: 32 })
  assert.deepEqual(blurHashSize(undefined), { w: 32, h: 32 })
})

test('placeholder without a canvas degrades to the dominant colour, never to garbage', () => {
  assert.deepEqual(placeholderBackground({ blurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj', dominantColor: '#002147' }), { backgroundColor: '#002147' })
  assert.equal(placeholderBackground({ blurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj' }), null)
})
