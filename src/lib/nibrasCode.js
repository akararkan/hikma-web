/* The Nibras research code (NIBRAS-XXXX-XXXX-XXXX), the same algorithm as the server's NibrasCode.java, for demo
   data only: the real code always comes from the server. Pinned test vectors keep the two in step
   (tests/nibrasCode.test.js and NibrasCodeTest.java). */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const HALF_BITS = 27n
const HALF_MASK = (1n << HALF_BITS) - 1n
const M64 = (1n << 64n) - 1n
export const CAPACITY = 1n << (2n * HALF_BITS)
const KEYS = [0x4E49425241535F31n, 0x9E3779B97F4A7C15n, 0xC2B2AE3D27D4EB4Fn, 0x165667B19E3779F9n]

function round(half, key) {
  let z = ((half * 0x9E3779B97F4A7C15n) & M64) ^ key
  z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & M64
  z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & M64
  z ^= z >> 31n
  return z & HALF_MASK
}

function permute(x) {
  let left = (x >> HALF_BITS) & HALF_MASK
  let right = x & HALF_MASK
  for (const k of KEYS) { const next = left ^ round(right, k); left = right; right = next }
  return (left << HALF_BITS) | right
}

function checkValue(data) {
  let factor = 2
  let sum = 0
  for (let i = data.length - 1; i >= 0; i--) {
    const addend = factor * ALPHABET.indexOf(data[i])
    factor = factor === 2 ? 1 : 2
    sum += Math.floor(addend / 32) + (addend % 32)
  }
  return (32 - (sum % 32)) % 32
}

/** The code for a paper's sequence number (1 … 2^54 − 1). */
export function nibrasCode(sequenceNumber) {
  const n = BigInt(sequenceNumber)
  if (n < 1n || n >= CAPACITY) throw new RangeError('research sequence number out of range')
  let v = permute(n)
  let data = ''
  for (let i = 0; i < 11; i++) { data = ALPHABET[Number(v & 31n)] + data; v >>= 5n }
  const body = data + ALPHABET[checkValue(data)]
  return `NIBRAS-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`
}
