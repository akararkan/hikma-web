/* =========================================================
   AppSheet maths — pure, framework-free, unit-tested (tests/appSheet.test.js).

   Everything a bottom sheet decides with numbers lives here so the component stays thin and the rules of the brief
   (docs/WEB_APPSHEET.md, §4.2) are checked without a DOM:

     · detent heights from the viewport and the content's own height;
     · where a drag or a flick should land (snap / dismiss);
     · the rubber-band resistance past the top detent and below the lowest one;
     · whether a downward drag belongs to the scrollable content or to the sheet;
     · cycling detents from the handle button;
     · the "centered panel on large screens" breakpoint;
     · the nesting-depth stack (max 2).

   Detent names: 'fit' (the content's height), 'half' (about 50 % of the viewport), 'full' (about 92 %, below the status
   bar). Heights are CSS pixels.
   ========================================================= */

export const DETENT_ORDER = ['fit', 'half', 'full']
export const FULL_RATIO = 0.92
export const HALF_RATIO = 0.5
/** A flick faster than this (px/s) snaps in the flick direction instead of to the nearest detent. Tune on real devices. */
export const FLICK_VELOCITY = 500
/** At and above this viewport width the sheet becomes a centered panel (same component, different presentation). */
export const PANEL_MIN_WIDTH = 840
/** Detents closer together than this are one detent (a short content's `fit` is not a separate stop from `half`). */
export const MIN_DETENT_GAP = 24
export const MAX_SHEET_DEPTH = 2

/** Keep only known names, in canonical order, without duplicates; an empty list means ['fit']. */
export function normalizeDetents(list) {
  const set = new Set((Array.isArray(list) ? list : [list]).filter(d => DETENT_ORDER.includes(d)))
  const out = DETENT_ORDER.filter(d => set.has(d))
  return out.length ? out : ['fit']
}

/**
 * The stops a sheet can rest at.
 * @param {object} o
 * @param {number} o.viewportH   visible height (use the visual viewport so an open keyboard shrinks it)
 * @param {number} o.contentH    the content's natural height including header/footer (for `fit`)
 * @param {string[]} o.detents   allowed names
 * @returns {{name:string, px:number}[]} ascending by height, near-duplicates merged (the larger name wins)
 */
export function computeDetents({ viewportH, contentH = 0, detents = ['fit'] }) {
  const H = Math.max(0, Number(viewportH) || 0)
  const full = Math.round(H * FULL_RATIO)
  const half = Math.round(H * HALF_RATIO)
  const stops = normalizeDetents(detents).map(name => {
    let px = name === 'full' ? full : name === 'half' ? half : Math.round(Number(contentH) || 0)
    px = Math.max(0, Math.min(px, full))
    return { name, px }
  })
  stops.sort((a, b) => a.px - b.px)
  const merged = []
  for (const s of stops) {
    const last = merged[merged.length - 1]
    if (last && s.px - last.px < MIN_DETENT_GAP) merged[merged.length - 1] = s   // keep the "bigger" meaning
    else merged.push(s)
  }
  return merged
}

/** Index of the stop whose height is closest to `height`. */
export function nearestIndex(height, stops) {
  let best = 0
  let bestD = Infinity
  stops.forEach((s, i) => {
    const d = Math.abs(s.px - height)
    if (d < bestD) { bestD = d; best = i }
  })
  return best
}

/**
 * Where a released drag lands.
 * @param {object} o
 * @param {number} o.height     the sheet's height at release
 * @param {number} o.velocity   px/s, POSITIVE = moving up (growing), NEGATIVE = moving down (shrinking)
 * @param {{px:number}[]} o.stops ascending stops
 * @param {boolean} o.dismissible
 * @returns {{action:'snap'|'dismiss', index:number}}
 */
export function snapTarget({ height, velocity = 0, stops, dismissible = true, flick = FLICK_VELOCITY }) {
  const lowest = stops[0]?.px ?? 0
  const v = Number(velocity) || 0
  // Past the lowest stop: dismiss on a fast downward flick, or when dragged well below it.
  if (dismissible) {
    if (height < lowest * 0.6) return { action: 'dismiss', index: 0 }
    if (v <= -flick && height <= lowest * 1.02) return { action: 'dismiss', index: 0 }
  }
  const cur = nearestIndex(height, stops)
  if (Math.abs(v) >= flick) {
    // Move one stop in the flick direction from the stop the sheet is actually past.
    if (v > 0) {
      const next = stops.findIndex(s => s.px > height + 1)
      return { action: 'snap', index: next < 0 ? stops.length - 1 : next }
    }
    let prev = -1
    stops.forEach((s, i) => { if (s.px < height - 1) prev = i })
    return { action: 'snap', index: prev < 0 ? 0 : prev }
  }
  return { action: 'snap', index: cur }
}

/** Light resistance: the further past the limit, the less the sheet follows the finger (never exceeds `max`). */
export function rubberBand(overshoot, max = 96) {
  const o = Math.max(0, Number(overshoot) || 0)
  if (o === 0) return 0
  return Math.round((1 - 1 / ((o * 0.55) / max + 1)) * max)
}

/** The height a dragged sheet shows: free between the lowest and highest stop, damped outside them. */
export function dragHeight(raw, stops) {
  const lo = stops[0]?.px ?? 0
  const hi = stops[stops.length - 1]?.px ?? 0
  if (raw > hi) return hi + rubberBand(raw - hi)
  if (raw < lo) return Math.max(0, lo - rubberBand(lo - raw, 160))
  return raw
}

/**
 * Scroll handoff: when the content is scrollable, a downward drag scrolls the content first; only when the content is at
 * the top does the drag move the sheet. An upward drag grows the sheet first; only at the highest stop does it scroll.
 * @returns {'content'|'sheet'}
 */
export function dragOwner({ scrollTop = 0, dy, atTopStop }) {
  if (dy > 0) return scrollTop > 0 ? 'content' : 'sheet'   // dragging down
  if (dy < 0) return atTopStop ? 'content' : 'sheet'        // dragging up
  return 'sheet'
}

/** The handle button's cycle: collapsed → half → full → collapsed (over the names this sheet allows). */
export function cycleDetent(current, allowed) {
  const names = normalizeDetents(allowed)
  if (names.length <= 1) return names[0]
  const i = names.indexOf(current)
  return names[(i + 1) % names.length]
}

/** Large screens get a centered panel; phones and small tablets keep the bottom sheet. */
export const isPanelWidth = (w) => Number(w) >= PANEL_MIN_WIDTH

/** The visible viewport height, shrunk by an open on-screen keyboard (visualViewport) when the browser reports it. */
export function visibleHeight(win) {
  if (!win) return 0
  const vv = win.visualViewport
  return Math.round(vv?.height || win.innerHeight || 0)
}

/** Keyboard inset in px (layout viewport minus visible viewport minus its offset); 0 when unknown or closed. */
export function keyboardInset(win) {
  const vv = win?.visualViewport
  if (!vv) return 0
  const inset = (win.innerHeight || 0) - vv.height - (vv.offsetTop || 0)
  return inset > 80 ? Math.round(inset) : 0   // small differences are browser chrome, not a keyboard
}

/** The stack that enforces "nested sheets: maximum depth 2". Returns a token to release, or null when it is full. */
export function createSheetStack(max = MAX_SHEET_DEPTH) {
  const items = []
  return {
    open(id) { if (items.length >= max) return null; items.push(id); return id },
    close(id) { const i = items.lastIndexOf(id); if (i >= 0) items.splice(i, 1) },
    depth() { return items.length },
    top() { return items[items.length - 1] ?? null },
    isTop(id) { return items[items.length - 1] === id },
    has(id) { return items.includes(id) },
  }
}

/** Opening a field in a sheet that is not at `full` grows it to `full`; closing the keyboard restores the previous stop. */
export function keyboardDetent({ keyboardOpen, current, saved, allowed }) {
  const names = normalizeDetents(allowed)
  if (keyboardOpen) {
    const top = names[names.length - 1]
    return { detent: top, saved: saved ?? current }
  }
  return { detent: saved && names.includes(saved) ? saved : current, saved: null }
}
