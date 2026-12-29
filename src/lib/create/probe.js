/* Browser-only file probing for the picker: real shape and (for video) duration, read from the file itself — never from
   the name. Used for the ratio label, the "does it need layout options" test, and the reel length check. */
const withTimeout = (p, ms = 6000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('probe timeout')), ms))])

export async function probeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      // imageOrientation:'from-image' applies EXIF rotation, so a portrait phone photo reports its upright shape.
      const bmp = await withTimeout(createImageBitmap(file, { imageOrientation: 'from-image' }))
      const out = { width: bmp.width, height: bmp.height }
      bmp.close?.()
      return out
    } catch { /* fall through to <img> */ }
  }
  return withTimeout(new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url) }
    img.onerror = () => { reject(new Error('unreadable image')); URL.revokeObjectURL(url) }
    img.src = url
  }))
}

export function probeVideo(file) {
  return withTimeout(new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.muted = true
    v.onloadedmetadata = () => {
      resolve({ width: v.videoWidth || null, height: v.videoHeight || null, durationMs: Number.isFinite(v.duration) ? Math.round(v.duration * 1000) : null })
      URL.revokeObjectURL(url)
    }
    v.onerror = () => { reject(new Error('unreadable video')); URL.revokeObjectURL(url) }
    v.src = url
  }))
}

/** { width, height, durationMs } or null when the browser cannot read the file (the server probe stays authoritative). */
export async function probeFile(file) {
  try {
    if (/^video\//.test(file.type) || /\.(mp4|mov|m4v|webm|3gp)$/i.test(file.name || '')) return await probeVideo(file)
    return { ...(await probeImage(file)), durationMs: null }
  } catch { return null }
}

/** Grab one frame of a video as a JPEG blob (the reel cover picker). */
export async function captureFrame(file, timeMs, { maxEdge = 720 } = {}) {
  const url = URL.createObjectURL(file)
  try {
    const v = document.createElement('video')
    v.muted = true; v.preload = 'auto'; v.src = url
    await withTimeout(new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('unreadable video')) }))
    await withTimeout(new Promise((res) => { v.onseeked = res; v.currentTime = Math.max(0, timeMs / 1000) }))
    const scale = Math.min(1, maxEdge / Math.max(v.videoWidth, v.videoHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale)
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
    return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.85))
  } finally { URL.revokeObjectURL(url) }
}
