/* =========================================================
   Choosing an image URL from a media item's `variants` map.

   The optimized-image pipeline (backend docs/media/IMAGE_OPTIMIZATION.md)
   adds keys named `opt{Variant}{Format}` — optMediumAvif, optMediumWebp,
   optMediumJpeg, optThumb2xWebp, optLargeAvif, optFullWebp, optShareJpeg…
   They are ADDITIVE: legacy media (and servers with the pipeline off) only
   carry `thumb` / `feed` / `full`, so every pick ends in a legacy key and
   finally in the item's own url. Nothing breaks when a key is absent.

   Mirrors the mobile picker (nibras-mobile features/media/services/
   imageVariants.ts); the only difference is the format test: a browser
   either decodes AVIF / WebP or it does not, and we ask it (imageSupport.js)
   instead of guessing from an OS version.

   Pure — no DOM, no network — so it is unit-tested with `node --test`.
   ========================================================= */

/** thumb | feed | large | full | share */

/** Nominal long-edge widths of the variants (backend nibras.images.variants.*); used for srcset `w` descriptors. */
export const NOMINAL_WIDTH = { Thumb: 150, Thumb2x: 300, Small: 320, Medium: 640, Large: 1080, Full: 2048 }

const FIRST = {
  thumb: ['Thumb'],
  feed: ['Medium', 'Large'],
  large: ['Large', 'Medium'],
  full: ['Full', 'Large'],
  share: ['Share'],
}
const LEGACY = {
  thumb: ['thumb', 'feed'],
  feed: ['feed', 'full'],
  large: ['full', 'feed'],
  full: ['full', 'original', 'feed'],
  share: ['full', 'feed'],
}

const MIME = { Avif: 'image/avif', Webp: 'image/webp', Jpeg: 'image/jpeg' }

/** Preferred format order for a browser that decodes what `support` says it decodes. */
export function formatOrder(support = {}) {
  return support.avif ? ['Avif', 'Webp', 'Jpeg'] : support.webp ? ['Webp', 'Jpeg'] : ['Jpeg']
}

/**
 * Best URL for `use`. `env` = { avif, webp, dpr }. Falls back through the legacy keys to `fallback`
 * (the item's own url). Never returns an empty string when `fallback` is non-empty.
 */
export function pickImageUrl(variants, use, fallback, env = {}) {
  if (variants && typeof variants === 'object') {
    const fmts = use === 'share' ? ['Jpeg'] : formatOrder(env)
    const names = [...(FIRST[use] || FIRST.feed)]
    // A 2x/3x screen wants the @2x thumb; a 1x one is served by plain Thumb.
    if (use === 'thumb' && (env.dpr || 1) >= 1.5) names.unshift('Thumb2x')
    for (const n of names) for (const f of fmts) {
      const u = variants[`opt${n}${f}`]
      if (u) return u
    }
    for (const k of LEGACY[use] || LEGACY.feed) if (variants[k]) return variants[k]
  }
  return fallback
}

/**
 * `<picture>` description for `use`: one <source> per format the pipeline produced (browser picks the first it
 * decodes, so NO feature detection is needed here), plus the safest <img> src.
 * → { sources: [{ type, srcSet }], src, hasOptimized }   (`sources` is empty for legacy media)
 */
export function pictureFor(variants, use, fallback) {
  const names = (use === 'feed' ? ['Medium', 'Large'] : use === 'large' ? ['Medium', 'Large'] : use === 'full' ? ['Large', 'Full'] : use === 'thumb' ? ['Thumb', 'Thumb2x'] : [])
  const sources = []
  if (variants && names.length) {
    for (const f of ['Avif', 'Webp']) {
      const parts = []
      const seen = new Set()
      for (const n of names) {
        const u = variants[`opt${n}${f}`]
        if (!u || seen.has(u)) continue
        seen.add(u)
        parts.push(`${u} ${NOMINAL_WIDTH[n]}w`)
      }
      if (parts.length) sources.push({ type: MIME[f], srcSet: parts.join(', ') })
    }
  }
  // <img src>: the JPEG every browser reads, else the legacy variant, else the item's url.
  const jpeg = variants && (names.map(n => variants[`opt${n}Jpeg`]).find(Boolean))
  const src = jpeg || pickImageUrl(variants, use, fallback, { webp: false, avif: false })
  return { sources, src, hasOptimized: sources.length > 0 || !!jpeg }
}

/** Width / height (from the server, so the frame is the right shape BEFORE any byte arrives) → aspect ratio. */
export function ratioFromSize(width, height) {
  const w = Number(width), h = Number(height)
  return w > 0 && h > 0 && Number.isFinite(w) && Number.isFinite(h) ? w / h : null
}
