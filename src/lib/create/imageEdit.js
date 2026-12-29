/* =========================================================
   Per-item image edits (brief §6.5 "crop, rotate, filter") — canvas, browser only; produces a NEW File and never touches
   the original. Nothing here crops silently: a crop only happens when the user picks a ratio, and "Fill" in the layout
   step is a display instruction, not an edit.
   ========================================================= */

/** Filters are plain CSS filter strings (no yellow/sepia tints): the same value drives the preview and the export. */
export const FILTERS = [
  { key: 'none', label: 'Original', css: 'none' },
  { key: 'mono', label: 'Mono', css: 'grayscale(1)' },
  { key: 'cool', label: 'Cool', css: 'saturate(1.1) hue-rotate(-12deg) brightness(1.02)' },
  { key: 'fade', label: 'Fade', css: 'contrast(.88) brightness(1.08) saturate(.85)' },
  { key: 'punch', label: 'Punch', css: 'contrast(1.18) saturate(1.2)' },
]
export const CROPS = [
  { key: 'none', label: 'Whole', ratio: null },
  { key: '1:1', label: '1:1', ratio: 1 },
  { key: '4:5', label: '4:5', ratio: 4 / 5 },
  { key: '16:9', label: '16:9', ratio: 16 / 9 },
]

/** Pure: the centered source rectangle for a target ratio. */
export function cropRect(w, h, ratio) {
  if (!ratio) return { x: 0, y: 0, w, h }
  const cur = w / h
  if (Math.abs(cur - ratio) < 0.001) return { x: 0, y: 0, w, h }
  if (cur > ratio) { const nw = Math.round(h * ratio); return { x: Math.round((w - nw) / 2), y: 0, w: nw, h } }
  const nh = Math.round(w / ratio)
  return { x: 0, y: Math.round((h - nh) / 2), w, h: nh }
}

/** Rotation in quarter turns (0..3) → output size. */
export const rotatedSize = (w, h, quarters) => (quarters % 2 ? { w: h, h: w } : { w, h })

export async function editImage(file, { rotate = 0, filter = 'none', crop = 'none', quality = 0.92 } = {}) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const q = ((rotate % 4) + 4) % 4
  const rs = rotatedSize(bmp.width, bmp.height, q)
  const rect = cropRect(rs.w, rs.h, CROPS.find(c => c.key === crop)?.ratio || null)
  const c = document.createElement('canvas')
  c.width = rect.w; c.height = rect.h
  const ctx = c.getContext('2d')
  ctx.filter = FILTERS.find(f => f.key === filter)?.css || 'none'
  ctx.translate(-rect.x, -rect.y)
  ctx.translate(rs.w / 2, rs.h / 2)
  ctx.rotate((q * Math.PI) / 2)
  ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2)
  bmp.close?.()
  const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
  const blob = await new Promise(res => c.toBlob(res, type, quality))
  return new File([blob], file.name.replace(/\.[^.]+$/, '') + (type === 'image/png' ? '.png' : '.jpg'), { type })
}
