// Letterboxed reel posters (Explore): the picture band is found only when it is centred, hard-edged and sharper than
// the bands around it; everything else is left alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { findBand, bandZoom } from '../src/lib/posterBand.js'

const W = 24, H = 64
const noise = (x, y) => ((x * 37 + y * 91) % 17) * 9          // busy picture rows
function poster({ top, bottom, bandLum = 90, picture = noise }) {
  const rows = []
  for (let y = 0; y < H; y++) rows.push(Array.from({ length: W }, (_, x) => (y >= top && y < bottom ? picture(x, y) : bandLum + (y % 3))))
  return rows
}

test('a centred picture between two smooth bands is found', () => {
  const b = findBand(poster({ top: 22, bottom: 42 }))
  assert.ok(b)
  assert.ok(Math.abs(b.top - 22 / H) < 0.03 && Math.abs(b.bottom - 42 / H) < 0.03)
})

test('a full-frame picture is left alone', () => {
  assert.equal(findBand(poster({ top: 0, bottom: H })), null)
})

test('a flat image is left alone', () => {
  assert.equal(findBand(Array.from({ length: H }, () => new Array(W).fill(120))), null)
})

test('a picture that is not centred is left alone', () => {
  assert.equal(findBand(poster({ top: 6, bottom: 30 })), null)
})

test('bands as busy as the picture are left alone (a collage, not a letterbox)', () => {
  const rows = poster({ top: 22, bottom: 42 }).map((r, y) => (y >= 22 && y < 42 ? r : r.map((_, x) => noise(x + 5, y))))
  assert.equal(findBand(rows), null)
})

test('too small or empty input is null', () => {
  assert.equal(findBand([]), null)
  assert.equal(findBand(null), null)
  assert.equal(findBand([[1, 2], [3, 4]]), null)
})

test('zoom brings the band to the box height, within the cap', () => {
  const band = { top: 0.34, bottom: 0.66 }                        // a 16:9 picture in a 9:16 frame
  const z = bandZoom(band, { imgW: 720, imgH: 1280, boxW: 300, boxH: 300 })
  assert.ok(z > 1.7 && z < 1.85)
  assert.equal(bandZoom(band, { imgW: 720, imgH: 1280, boxW: 300, boxH: 600 }), 2.4)   // tall tile: capped
  assert.equal(bandZoom(null, { imgW: 720, imgH: 1280, boxW: 300, boxH: 300 }), 1)
  assert.equal(bandZoom({ top: 0, bottom: 1 }, { imgW: 720, imgH: 1280, boxW: 300, boxH: 300 }), 1)
  assert.equal(bandZoom(band, { imgW: 0, imgH: 0, boxW: 300, boxH: 300 }), 1)
})
