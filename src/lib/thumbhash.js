/* =========================================================
   ThumbHash → pixels (paint-before-bytes placeholder).

   The backend's optimized-image pipeline stores a ~25-byte ThumbHash per image (base64) and a
   dominantColor; legacy media carries BlurHash instead. ThumbHash is a published algorithm by
   Evan Wallace (github.com/evanw/thumbhash, MIT); this is an independent decoder written from the
   format description so the web needs no dependency. Output is a tiny (<=32px) RGBA bitmap that the
   browser scales up with smoothing — which IS the blur.

   Pure core (`thumbHashToRGBA`, `thumbHashToAspectRatio`) is unit-tested; `thumbHashToDataURL`
   needs a canvas and is browser-only.
   ========================================================= */

import { blurHashToDataURL } from './blurhash.js'

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** base64 (standard or url-safe, padded or not) → Uint8Array, or null when it is not base64. */
export function base64ToBytes(b64) {
  try {
    const s = String(b64 || '').replace(/-/g, '+').replace(/_/g, '/')
    const bin = typeof atob === 'function' ? atob(s) : globalThis.Buffer.from(s, 'base64').toString('binary')
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch { return null }
}

/** Approximate width/height encoded in the header (the decoder uses it to pick the bitmap shape). */
export function thumbHashToAspectRatio(hash) {
  const header = hash[3]
  const hasAlpha = (hash[2] & 0x80) !== 0
  const isLandscape = (hash[4] & 0x80) !== 0
  const lx = isLandscape ? (hasAlpha ? 5 : 7) : header & 7
  const ly = isLandscape ? header & 7 : (hasAlpha ? 5 : 7)
  return lx / ly
}

/** Decode to { w, h, rgba } (rgba: Uint8ClampedArray, w*h*4). Throws on a hash that is too short. */
export function thumbHashToRGBA(hash) {
  if (!hash || hash.length < 5) throw new Error('thumbhash too short')
  const header24 = hash[0] | (hash[1] << 8) | (hash[2] << 16)
  const header16 = hash[3] | (hash[4] << 8)
  const lDc = (header24 & 63) / 63
  const pDc = ((header24 >> 6) & 63) / 31.5 - 1
  const qDc = ((header24 >> 12) & 63) / 31.5 - 1
  const lScale = ((header24 >> 18) & 31) / 31
  const hasAlpha = (header24 >> 23) !== 0
  const pScale = ((header16 >> 3) & 63) / 63
  const qScale = ((header16 >> 9) & 63) / 63
  const isLandscape = (header16 >> 15) !== 0
  const lx = Math.max(3, isLandscape ? (hasAlpha ? 5 : 7) : header16 & 7)
  const ly = Math.max(3, isLandscape ? header16 & 7 : (hasAlpha ? 5 : 7))
  const aDc = hasAlpha ? (hash[5] & 15) / 15 : 1
  const aScale = hasAlpha ? (hash[5] >> 4) / 15 : 0

  const acStart = hasAlpha ? 6 : 5
  let acIndex = 0
  const channel = (nx, ny, scale) => {
    const ac = []
    for (let cy = 0; cy < ny; cy++) {
      for (let cx = cy ? 0 : 1; cx * ny < nx * (ny - cy); cx++) {
        const byte = hash[acStart + (acIndex >> 1)] || 0
        const nib = (byte >> ((acIndex & 1) << 2)) & 15
        acIndex++
        ac.push(((nib / 7.5) - 1) * scale)
      }
    }
    return ac
  }
  const lAc = channel(lx, ly, lScale)
  const pAc = channel(3, 3, pScale * 1.25)   // saturation boost compensates quantisation
  const qAc = channel(3, 3, qScale * 1.25)
  const aAc = hasAlpha ? channel(5, 5, aScale) : null

  const ratio = thumbHashToAspectRatio(hash)
  const w = Math.max(1, Math.round(ratio > 1 ? 32 : 32 * ratio))
  const h = Math.max(1, Math.round(ratio > 1 ? 32 / ratio : 32))
  const rgba = new Uint8ClampedArray(w * h * 4)
  const fx = [], fy = []
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      let l = lDc, p = pDc, q = qDc, a = aDc
      for (let cx = 0, n = Math.max(lx, hasAlpha ? 5 : 3); cx < n; cx++) fx[cx] = Math.cos(Math.PI / w * (x + 0.5) * cx)
      for (let cy = 0, n = Math.max(ly, hasAlpha ? 5 : 3); cy < n; cy++) fy[cy] = Math.cos(Math.PI / h * (y + 0.5) * cy)

      for (let cy = 0, j = 0; cy < ly; cy++) {
        for (let cx = cy ? 0 : 1, fy2 = fy[cy] * 2; cx * ly < lx * (ly - cy); cx++, j++) l += lAc[j] * fx[cx] * fy2
      }
      for (let cy = 0, j = 0; cy < 3; cy++) {
        for (let cx = cy ? 0 : 1, fy2 = fy[cy] * 2; cx < 3 - cy; cx++, j++) {
          const f = fx[cx] * fy2
          p += pAc[j] * f
          q += qAc[j] * f
        }
      }
      if (aAc) {
        for (let cy = 0, j = 0; cy < 5; cy++) {
          for (let cx = cy ? 0 : 1, fy2 = fy[cy] * 2; cx < 5 - cy; cx++, j++) a += aAc[j] * fx[cx] * fy2
        }
      }
      const b = l - (2 / 3) * p
      const r = (3 * l - b + q) / 2
      const g = r - q
      rgba[i] = 255 * clamp01(r)
      rgba[i + 1] = 255 * clamp01(g)
      rgba[i + 2] = 255 * clamp01(b)
      rgba[i + 3] = 255 * clamp01(a)
    }
  }
  return { w, h, rgba }
}

const cache = new Map()

/** base64 ThumbHash → `data:image/png` URL (cached), or null when the hash is unusable / no canvas. */
export function thumbHashToDataURL(b64) {
  if (!b64) return null
  if (cache.has(b64)) return cache.get(b64)
  let url = null
  try {
    const bytes = base64ToBytes(b64)
    if (bytes && typeof document !== 'undefined') {
      const { w, h, rgba } = thumbHashToRGBA(bytes)
      const canvas = document.createElement('canvas')
      canvas.width = w; canvas.height = h
      const ctx = canvas.getContext('2d')
      const data = ctx.createImageData(w, h)
      data.data.set(rgba)
      ctx.putImageData(data, 0, 0)
      url = canvas.toDataURL()
    }
  } catch { url = null }
  if (cache.size > 300) cache.delete(cache.keys().next().value)
  cache.set(b64, url)
  return url
}

const HEX = /^#[0-9a-f]{6}$/i
/**
 * A safe CSS background for a placeholder: the ThumbHash bitmap when it decodes (optimized pipeline), else the
 * legacy BlurHash bitmap, else the dominant colour, else null. `ratio` (w/h) shapes the BlurHash bitmap.
 */
export function placeholderBackground({ thumbhash, blurhash, dominantColor, ratio } = {}) {
  const color = HEX.test(dominantColor || '') ? dominantColor : undefined
  const url = thumbHashToDataURL(thumbhash) || blurHashToDataURL(blurhash, ratio)
  if (url) return { backgroundImage: `url("${url}")`, backgroundSize: 'cover', backgroundPosition: 'center', backgroundColor: color }
  if (color) return { backgroundColor: color }
  return null
}
