/* =========================================================
   Does this browser decode AVIF / WebP?  Asked once, answered from a 1×1 image each,
   memoized. Used only where a plain URL is needed (lightbox, background-image, downloads);
   `<picture>` (OptimizedImage) lets the browser choose by `type` and needs none of this.

   A failed or slow probe resolves to "no" — the cost of a wrong "no" is a slightly larger file
   (WebP/JPEG instead of AVIF), never a broken image.
   ========================================================= */

const PROBES = {
  webp: 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==',
  avif: 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADybWV0YQAAAAAAAAAoaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAGxpYmF2aWYAAAAADnBpdG0AAAAAAAEAAAAeaWxvYwAAAABEAAABAAEAAAABAAABGgAAAB0AAAAoaWluZgAAAAAAAQAAABppbmZlAgAAAAABAABhdjAxQ29sb3IAAAAAamlwcnAAAABLaXBjbwAAABRpc3BlAAAAAAAAAAIAAAACAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgQAcAAAAABNjb2xybmNseAACAAIAAYAAAAAXaXBtYQAAAAAAAAABAAEEAQKDBAAAAB9tZGF0EgAKCBgANogQEAwgMg8f8D///8WfhwB8+ErK42A=',
}

let result = { avif: false, webp: true }   // conservative until the probes answer: WebP is universal in supported browsers
let started = null

function probe(uri) {
  return new Promise(resolve => {
    if (typeof Image === 'undefined') { resolve(false); return }
    const img = new Image()
    const done = (ok) => { img.onload = img.onerror = null; resolve(ok) }
    img.onload = () => done(img.width > 0 && img.height > 0)
    img.onerror = () => done(false)
    setTimeout(() => done(false), 1500)
    img.src = uri
  })
}

/** Resolves { avif, webp } (memoized). */
export function detectImageSupport() {
  if (!started) {
    started = Promise.all([probe(PROBES.webp), probe(PROBES.avif)]).then(([webp, avif]) => {
      result = { webp, avif }
      return result
    })
  }
  return started
}

/** Synchronous best knowledge: the probe result once it has landed, the conservative default before. */
export function imageSupportNow() { return result }

if (typeof window !== 'undefined') detectImageSupport()   // fire-and-forget at import: the answer lands in a few ms
