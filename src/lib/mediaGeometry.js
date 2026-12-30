/* =========================================================
   mediaGeometry — the pure math behind "show the whole picture, in its true shape"
   (create-flow brief §6). No DOM, no React: everything here is unit-tested with node:test.

   Vocabulary
     ratio    width ÷ height (a 4:5 photo is 0.8, a 16:9 video 1.7778)
     frame    the box the feed gives a post's media
     focal    {x,y} in 0..1 — the point of the picture that must stay in view when it is cropped
     crop     {x,y,w,h} in 0..1 of the SOURCE picture — what a Fill shows

   Decisions (spec §12 defaults — owner confirms): accepted frame range 3:4 .. 1.91:1, the frame is at most 80 % of the
   viewport tall, Pan is offered from 2.5:1, a post holds at most 10 items.
   ========================================================= */

export const FRAME_RANGE = Object.freeze({ tall: 0.75, wide: 1.91 })
export const PAN_MIN_RATIO = 2.5
export const MAX_ITEMS = 10
export const MAX_FRAME_VH = 0.8
export const GRID_TILE_RATIO = 1              // profile grid tile: a square (owner, 2026-12-30: the 3:4 tiles were too tall and cropped too much)
export const MIN_SHARP_PX = 640               // below this on the long edge → "may look blurry" (never upscaled)
export const MAX_ZOOM = 4
export const SAME_RATIO_EPS = 0.005           // within 0.5 % the item already IS the frame

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

/** width ÷ height of an item, from (in order) width+height, aspectRatio, a 'w/h' string or number `ratio`. */
export function ratioOf(item) {
  if (!item) return null
  const w = num(item.width), h = num(item.height)
  if (w && h) return w / h
  const a = num(item.aspectRatio)
  if (a) return a
  const r = item.ratio
  if (typeof r === 'number') return num(r)
  if (typeof r === 'string') {
    const [a1, b1] = r.split(/[/:]/).map(Number)
    if (a1 > 0 && b1 > 0) return a1 / b1
    const n = Number(r)
    if (n > 0) return n
  }
  return null
}

/** INSIDE | TALL (taller than 3:4) | WIDE (wider than 1.91:1, up to 2.5:1) | VERY_WIDE (wider than 2.5:1). */
export function classifyRatio(r, range = FRAME_RANGE) {
  if (!num(r)) return 'INSIDE'
  if (r < range.tall - 1e-9) return 'TALL'
  if (r > PAN_MIN_RATIO + 1e-9) return 'VERY_WIDE'
  if (r > range.wide + 1e-9) return 'WIDE'
  return 'INSIDE'
}

export const isOutsideRange = (r, range = FRAME_RANGE) => classifyRatio(r, range) !== 'INSIDE'
export const clampFrameRatio = (r, range = FRAME_RANGE) => clamp(num(r) || 1, range.tall, range.wide)

export function maxFrameHeight(viewportHeight) {
  return Math.max(200, (num(viewportHeight) || 900) * MAX_FRAME_VH)
}

/** The frame in px for a ratio inside a container: as wide as the container allows, but never taller than 80 % of the
 *  viewport — a tall post narrows (and centres) instead of trapping the scroll. */
export function frameSize(frameRatio, containerWidth, viewportHeight) {
  const cw = Math.max(1, num(containerWidth) || 600)
  const width = Math.min(cw, maxFrameHeight(viewportHeight) * frameRatio)
  return { width, height: width / frameRatio }
}

/** Fit (contain): the picture's box inside the frame as fractions of the frame — one side is always 1. */
export function containBox(srcRatio, frameRatio) {
  const s = num(srcRatio) || frameRatio, f = num(frameRatio) || 1
  return s >= f ? { w: 1, h: f / s } : { w: s / f, h: 1 }
}

const unit = (v) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : 0.5)
export const clampFocal = (f) => ({ x: unit(f?.x), y: unit(f?.y) })

/** Fill (cover): which part of the source stays visible in a frame of `frameRatio`, centred on the focal point and
 *  always inside the picture (the focal point can't pull the window past an edge). */
export function coverCrop(srcRatio, frameRatio, focal) {
  const s = num(srcRatio) || frameRatio, f = num(frameRatio) || 1
  const fc = clampFocal(focal)
  if (Math.abs(s - f) / f < SAME_RATIO_EPS) return { x: 0, y: 0, w: 1, h: 1 }
  if (s > f) {                                   // source wider than the frame → trim the sides
    const w = f / s
    return { x: clamp(fc.x - w / 2, 0, 1 - w), y: 0, w, h: 1 }
  }
  const h = s / f                                // source taller → trim top and bottom
  return { x: 0, y: clamp(fc.y - h / 2, 0, 1 - h), w: 1, h }
}

/** CSS `object-position` (percentages) that reproduces coverCrop on an `object-fit: cover` image. */
export function focalToObjectPosition(srcRatio, frameRatio, focal) {
  const c = coverCrop(srcRatio, frameRatio, focal)
  const px = c.w >= 1 ? 50 : (c.x / (1 - c.w)) * 100
  const py = c.h >= 1 ? 50 : (c.y / (1 - c.h)) * 100
  return { x: Math.round(px * 100) / 100, y: Math.round(py * 100) / 100 }
}

/** Dragging the picture inside a Fill frame by (dx,dy) px moves the crop window the opposite way. Returns the new focal. */
export function dragFocal(focal, dxPx, dyPx, frameWidthPx, frameHeightPx, srcRatio, frameRatio) {
  const c = coverCrop(srcRatio, frameRatio, focal)
  let { x, y } = c
  if (c.w < 1) x = clamp(c.x - (dxPx / Math.max(1, frameWidthPx)) * c.w, 0, 1 - c.w)
  if (c.h < 1) y = clamp(c.y - (dyPx / Math.max(1, frameHeightPx)) * c.h, 0, 1 - c.h)
  return clampFocal({ x: x + c.w / 2, y: y + c.h / 2 })
}

/** Keyboard reposition: step the focal point by `step` (default 5 % of the picture) with the arrow keys. */
export function nudgeFocal(focal, key, srcRatio, frameRatio, step = 0.05) {
  const c = coverCrop(srcRatio, frameRatio, focal)
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key]
  if (!d) return clampFocal(focal)
  let { x, y } = c
  if (c.w < 1) x = clamp(c.x + d[0] * step, 0, 1 - c.w)
  if (c.h < 1) y = clamp(c.y + d[1] * step, 0, 1 - c.h)
  return clampFocal({ x: x + c.w / 2, y: y + c.h / 2 })
}

/** Equal parts for "Split into slides": enough cuts that every part lands inside the accepted range (capped). */
export function splitParts(srcRatio, range = FRAME_RANGE, max = MAX_ITEMS) {
  const r = num(srcRatio)
  if (!r) return 1
  if (r > range.wide) return clamp(Math.ceil(r / range.wide - 1e-9), 2, max)
  if (r < range.tall) return clamp(Math.ceil(range.tall / r - 1e-9), 2, max)
  return 1
}

/** The crop rect (fractions of the source) of part `i` of `n` equal parts; wide pictures are cut into columns, tall into rows. */
export function splitCrop(srcRatio, i, n, range = FRAME_RANGE) {
  const wide = (num(srcRatio) || 1) >= (range.tall + range.wide) / 2 && srcRatio > range.wide
  return wide ? { x: i / n, y: 0, w: 1 / n, h: 1 } : { x: 0, y: i / n, w: 1, h: 1 / n }
}

/* ---------------------------------------------------------------- zoom / pan (full-screen viewer) */

export const clampZoom = (z) => clamp(z, 1, MAX_ZOOM)

/** Largest pan (px) on one axis: half of what the zoomed picture overhangs the viewport. */
export const maxPan = (contentPx, zoom, viewPx) => Math.max(0, (contentPx * zoom - viewPx) / 2)

export function clampPan(pan, zoom, content, view) {
  const mx = maxPan(content.w, zoom, view.w), my = maxPan(content.h, zoom, view.h)
  return { x: clamp(pan.x, -mx, mx), y: clamp(pan.y, -my, my) }
}

/** The picture drawn at zoom 1 inside a viewport (contain) in px. */
export function viewerContentSize(srcRatio, viewW, viewH) {
  const s = num(srcRatio) || viewW / viewH
  return s >= viewW / viewH ? { w: viewW, h: viewW / s } : { w: viewH * s, h: viewH }
}

/** Zoom around a point (px from the viewport centre): keeps the point under the cursor, then clamps. */
export function zoomAround(state, nextZoom, pointer, content, view) {
  const z0 = state.zoom, z1 = clampZoom(nextZoom)
  if (z1 === 1) return { zoom: 1, pan: { x: 0, y: 0 } }
  const k = z1 / z0
  const pan = { x: pointer.x - (pointer.x - state.pan.x) * k, y: pointer.y - (pointer.y - state.pan.y) * k }
  return { zoom: z1, pan: clampPan(pan, z1, content, view) }
}

/* ---------------------------------------------------------------- carousel index math (direction-aware) */

export const stepIndex = (i, delta, len, wrap = false) => {
  if (len <= 0) return 0
  const n = i + delta
  return wrap ? (n % len + len) % len : clamp(n, 0, len - 1)
}

/** Arrow key → index change. In a right-to-left layout the NEXT item is on the left. */
export function keyDelta(key, rtl) {
  if (key === 'ArrowRight') return rtl ? -1 : 1
  if (key === 'ArrowLeft') return rtl ? 1 : -1
  return 0
}

/** scrollLeft that puts item `i` in view for a scroll-snap row (RTL rows scroll toward negative values). */
export const scrollLeftFor = (i, clientWidth, rtl) => (rtl ? -1 : 1) * i * clientWidth

export function indexFromScroll(scrollLeft, clientWidth, len) {
  if (!clientWidth || len <= 0) return 0
  return clamp(Math.round(Math.abs(scrollLeft) / clientWidth), 0, len - 1)
}

/** 0..1 how far a Pan row has been scrolled (direction-agnostic). */
export function panProgress(scrollLeft, scrollWidth, clientWidth) {
  const span = scrollWidth - clientWidth
  return span <= 0 ? 0 : clamp(Math.abs(scrollLeft) / span, 0, 1)
}

/** Memory rule: which indexes of a viewer may hold a decoded full-size image — the current one and its neighbours (≤ 3). */
export function decodedWindow(i, len, size = 3) {
  const half = Math.floor(size / 2)
  const out = []
  for (let k = i - half; k <= i + half; k++) if (k >= 0 && k < len) out.push(k)
  return out
}

/** Items shorter than this on the long edge would be upscaled to fill the frame → warn "may look blurry". */
export const isTooSmall = (item, minPx = MIN_SHARP_PX) => {
  const w = num(item?.width), h = num(item?.height)
  return !!(w && h && Math.max(w, h) < minPx)
}
