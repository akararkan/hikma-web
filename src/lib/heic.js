/* =========================================================
   HEIC / HEIF on the web.

   The server's image pipeline refuses HEIC/HEIF (IMAGE_HEIC_UNSUPPORTED) — it is the client's job to
   hand over something universal. Safari (and Chromium on OSes with the HEIF codec) can DECODE a HEIC
   file into a canvas, so there we convert to JPEG here; every other browser cannot decode it at all, and
   we say so plainly instead of uploading a file the server is guaranteed to refuse.

   Pure predicates are unit-tested; `convertHeicToJpeg` needs a browser (createImageBitmap / canvas).
   ========================================================= */

const HEIC_MIME = /^image\/(heic|heif|heic-sequence|heif-sequence)$/i
const HEIC_EXT = /\.(heic|heif)$/i

export const HEIC_UNSUPPORTED_MESSAGE =
  "This photo is in HEIC format, which this browser can't convert. Please choose a JPEG or PNG, or switch your camera's format to \"Most Compatible\"."

/** A HEIC/HEIF file by mime OR extension (Chromium reports an empty type for .heic). */
export function isHeicFile(file) {
  if (!file) return false
  return HEIC_MIME.test(String(file.type || '')) || HEIC_EXT.test(String(file.name || ''))
}

/** The JPEG file name for a HEIC one ("IMG_1.HEIC" → "IMG_1.jpg"). */
export function jpegNameFor(name) {
  const base = String(name || 'photo').replace(/\.[^.]+$/, '') || 'photo'
  return `${base}.jpg`
}

/**
 * HEIC → JPEG File via canvas. Resolves the converted File; rejects with an Error carrying
 * `code: 'IMAGE_HEIC_UNSUPPORTED'` and the user-safe message when this browser cannot decode HEIC.
 * `quality` 0..1 (0.92: the server re-encodes anyway, so keep this hop near-lossless).
 */
export async function convertHeicToJpeg(file, { quality = 0.92 } = {}) {
  const fail = () => Object.assign(new Error(HEIC_UNSUPPORTED_MESSAGE), { code: 'IMAGE_HEIC_UNSUPPORTED' })
  try {
    if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') throw fail()
    // imageOrientation 'from-image' applies EXIF rotation, which the JPEG we write will no longer carry.
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const canvas = document.createElement('canvas')
    canvas.width = bmp.width; canvas.height = bmp.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw fail()
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)   // JPEG has no alpha
    ctx.drawImage(bmp, 0, 0)
    bmp.close?.()
    const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', quality))
    if (!blob) throw fail()
    return new File([blob], jpegNameFor(file.name), { type: 'image/jpeg', lastModified: file.lastModified })
  } catch (e) {
    throw e?.code === 'IMAGE_HEIC_UNSUPPORTED' ? e : fail()
  }
}
