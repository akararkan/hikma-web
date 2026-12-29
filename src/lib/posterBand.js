/* =========================================================
   Poster band — find the real picture inside a letterboxed poster.

   Some reels are a landscape clip placed in the middle of a portrait frame, with a blurred copy of itself filling the
   space above and below. In a small Explore tile that leaves two soft bands and a thin strip of picture. Nothing in
   the API says which reels are built like that, so the poster's own pixels are read (a tiny canvas copy):

     · the picture sits in the middle, so its top and bottom edges are the same distance from the centre;
     · each edge is a hard line across the whole width (blur on one side, picture on the other);
     · the bands are smoother than the picture between them.

   All three must hold or the answer is null and the tile is left exactly as it was. A poster the page is not allowed
   to read (another origin without CORS) also gives null. `findBand` is pure, so it is unit-tested with plain arrays.
   ========================================================= */

export const BAND_W = 24, BAND_H = 64

const mean = (a, from, to) => { let s = 0, n = 0; for (let i = from; i < to; i++) { s += a[i]; n++ } return n ? s / n : 0 }

/**
 * @param {number[][]} lum rows of luminance (0–255), every row the same length
 * @returns {{ top: number, bottom: number } | null} the picture's top and bottom as fractions of the height
 */
export function findBand(lum) {
  const h = lum?.length || 0, w = lum?.[0]?.length || 0
  if (h < 16 || w < 8) return null
  const edge = new Array(h).fill(0)      // how hard the line between row y-1 and row y is, across the width
  const detail = new Array(h).fill(0)    // how much changes along row y
  for (let y = 0; y < h; y++) {
    let d = 0, e = 0
    for (let x = 0; x < w; x++) {
      if (x) d += Math.abs(lum[y][x] - lum[y][x - 1])
      if (y) e += Math.abs(lum[y][x] - lum[y - 1][x])
    }
    detail[y] = d / (w - 1); edge[y] = e / w
  }
  const typical = [...edge].sort((a, b) => a - b)[Math.floor(h / 2)]
  /* From the outside in: the first centred pair of hard lines with smooth bands outside it and a busier picture
     inside it is the letterbox. (A hard line inside the picture, a horizon say, comes later and is never reached.) */
  for (let k = Math.round(h * 0.12); k <= Math.round(h * 0.42); k++) {
    for (const slip of [0, -1, 1]) {
      const top = k, bottom = h - k + slip
      if (bottom - top < h * 0.16 || bottom >= h) continue
      const score = Math.min(edge[top], edge[bottom])
      if (score < 6 || score < typical * 2.5) continue
      const inside = mean(detail, top, bottom)
      const outside = (mean(detail, 1, top - 1) + mean(detail, bottom + 1, h - 1)) / 2
      if (inside < 2 || outside > inside * 0.5) continue
      return { top: top / h, bottom: bottom / h }
    }
  }
  return null
}

/** Read a loaded <img> → band or null. Never throws. */
export function posterBand(img) {
  try {
    if (!img?.naturalWidth || img.naturalHeight <= img.naturalWidth) return null      // only portrait posters are letterboxed this way
    const c = document.createElement('canvas')
    c.width = BAND_W; c.height = BAND_H
    const g = c.getContext('2d', { willReadFrequently: true })
    g.drawImage(img, 0, 0, BAND_W, BAND_H)
    const px = g.getImageData(0, 0, BAND_W, BAND_H).data
    const lum = []
    for (let y = 0; y < BAND_H; y++) {
      const row = new Array(BAND_W)
      for (let x = 0; x < BAND_W; x++) { const i = (y * BAND_W + x) * 4; row[x] = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] }
      lum.push(row)
    }
    return findBand(lum)
  } catch { return null }
}

/**
 * How much to enlarge an `object-fit: cover` poster so its picture band fills the box (1 = leave it alone).
 * Capped: past the cap too much of the picture's sides would be lost, so the band is only brought closer.
 */
export function bandZoom(band, { imgW, imgH, boxW, boxH }, cap = 2.4) {
  if (!band || !(imgW > 0 && imgH > 0 && boxW > 0 && boxH > 0)) return 1
  const cover = Math.max(boxW / imgW, boxH / imgH)
  const shown = (band.bottom - band.top) * imgH * cover
  if (!(shown > 0) || shown >= boxH) return 1
  return Math.min(cap, Math.round((boxH / shown) * 100) / 100)
}
