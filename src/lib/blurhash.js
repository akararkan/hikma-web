/* =========================================================
   BlurHash → pixels (legacy-media placeholder).

   Legacy media rows carry a standard BlurHash (Wolt's published algorithm, woltapp/blurhash, MIT); the
   optimized-image pipeline sends a ThumbHash instead (lib/thumbhash.js). This is an independent decoder written
   from the public format description so the web needs no dependency. Output is a tiny RGBA bitmap (32px on its
   long edge) that the browser scales up with smoothing — the scaling IS the blur.

   Pure core (`decodeBlurHash`, `isBlurHash`) is unit-tested; `blurHashToDataURL` needs a canvas (browser-only).
   ========================================================= */

const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~'
const INDEX = (() => { const m = new Map(); for (let i = 0; i < CHARS.length; i++) m.set(CHARS[i], i); return m })()

/** base83 substring → integer, or NaN on a character outside the alphabet. */
export function decode83(str) {
  let value = 0
  for (const c of str) {
    const d = INDEX.get(c)
    if (d === undefined) return NaN
    value = value * 83 + d
  }
  return value
}

const sRGBToLinear = (v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4) }
const linearToSRGB = (v) => {
  const x = v < 0 ? 0 : v > 1 ? 1 : v
  return x <= 0.0031308 ? Math.trunc(x * 12.92 * 255 + 0.5) : Math.trunc((1.055 * Math.pow(x, 1 / 2.4) - 0.055) * 255 + 0.5)
}
const signPow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e)

/** Header facts, or null when `hash` is not a well-formed BlurHash. */
export function blurHashInfo(hash) {
  if (typeof hash !== 'string' || hash.length < 6) return null
  const size = decode83(hash[0])
  if (!Number.isFinite(size)) return null
  const numY = Math.floor(size / 9) + 1
  const numX = (size % 9) + 1
  if (hash.length !== 4 + 2 * numX * numY) return null
  if (!Number.isFinite(decode83(hash))) return null
  return { numX, numY }
}

export const isBlurHash = (hash) => blurHashInfo(hash) !== null

/**
 * Decode to an RGBA bitmap of `width`×`height`. `punch` (>1) exaggerates contrast, as in the reference decoder.
 * Returns null for a malformed hash — callers fall back to the colour wash, never throw.
 */
export function decodeBlurHash(hash, width = 32, height = 32, punch = 1) {
  const info = blurHashInfo(hash)
  if (!info || width < 1 || height < 1) return null
  const { numX, numY } = info
  const maximumValue = (decode83(hash[1]) + 1) / 166

  const colors = new Array(numX * numY)
  const dc = decode83(hash.substring(2, 6))
  colors[0] = [sRGBToLinear(dc >> 16), sRGBToLinear((dc >> 8) & 255), sRGBToLinear(dc & 255)]
  for (let i = 1; i < colors.length; i++) {
    const v = decode83(hash.substring(4 + i * 2, 6 + i * 2))
    const qr = Math.floor(v / (19 * 19)), qg = Math.floor(v / 19) % 19, qb = v % 19
    const m = maximumValue * punch
    colors[i] = [signPow((qr - 9) / 9, 2) * m, signPow((qg - 9) / 9, 2) * m, signPow((qb - 9) / 9, 2) * m]
  }

  const pixels = new Uint8ClampedArray(width * height * 4)
  // Pre-compute the cosine tables once per axis — the hot loop is then multiply-adds only.
  const cosX = new Float64Array(width * numX)
  for (let x = 0; x < width; x++) for (let i = 0; i < numX; i++) cosX[x * numX + i] = Math.cos((Math.PI * x * i) / width)
  const cosY = new Float64Array(height * numY)
  for (let y = 0; y < height; y++) for (let j = 0; j < numY; j++) cosY[y * numY + j] = Math.cos((Math.PI * y * j) / height)

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0
      for (let j = 0; j < numY; j++) {
        const cy = cosY[y * numY + j]
        for (let i = 0; i < numX; i++) {
          const basis = cosX[x * numX + i] * cy
          const c = colors[i + j * numX]
          r += c[0] * basis; g += c[1] * basis; b += c[2] * basis
        }
      }
      const p = 4 * (x + y * width)
      pixels[p] = linearToSRGB(r); pixels[p + 1] = linearToSRGB(g); pixels[p + 2] = linearToSRGB(b); pixels[p + 3] = 255
    }
  }
  return pixels
}

/** Bitmap shape that keeps the image's aspect ratio with a 32px long edge (tiny = fast; the browser smooths it). */
export function blurHashSize(ratio) {
  const r = Number.isFinite(ratio) && ratio > 0 ? ratio : 1
  return r >= 1 ? { w: 32, h: Math.max(1, Math.round(32 / r)) } : { w: Math.max(1, Math.round(32 * r)), h: 32 }
}

const cache = new Map()

/** BlurHash → `data:image/png` URL (cached), or null when the hash is unusable / there is no canvas. */
export function blurHashToDataURL(hash, ratio) {
  if (!hash) return null
  const key = `${hash}|${ratio || ''}`
  if (cache.has(key)) return cache.get(key)
  let url = null
  try {
    if (typeof document !== 'undefined') {
      const { w, h } = blurHashSize(ratio)
      const rgba = decodeBlurHash(hash, w, h)
      if (rgba) {
        const canvas = document.createElement('canvas')
        canvas.width = w; canvas.height = h
        const ctx = canvas.getContext('2d')
        const data = ctx.createImageData(w, h)
        data.data.set(rgba)
        ctx.putImageData(data, 0, 0)
        url = canvas.toDataURL()
      }
    }
  } catch { url = null }
  if (cache.size > 300) cache.delete(cache.keys().next().value)
  cache.set(key, url)
  return url
}
