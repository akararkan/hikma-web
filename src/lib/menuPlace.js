/* =========================================================
   menuPlace — where a portaled, position:fixed menu sits next to its trigger.

   The menu's END edge lines up with the trigger's end edge and it opens INTO the
   page: right-aligned to a right-hand trigger in a left-to-right layout, left-aligned
   to a left-hand trigger in a right-to-left layout (UI-W-003 — the previous code
   always anchored with a physical `right`, so in Arabic and Sorani the menu opened
   off the left edge of the screen). It flips above the trigger when there is not
   enough room below and is clamped into the viewport on both axes.
   ========================================================= */

export function isRtl(el) {
  try { return getComputedStyle(el || document.documentElement).direction === 'rtl' } catch { return false }
}

/** @param {DOMRect} r trigger rect · @returns {{ top:number, left?:number, right?:number }} */
export function placeMenu(r, { height = 200, width = 184, gap = 6, margin = 8, rtl, vw, vh } = {}) {
  vw = vw ?? window.innerWidth
  vh = vh ?? window.innerHeight
  rtl = rtl ?? isRtl()
  const below = vh - r.bottom
  const up = below < height + gap && r.top > below
  const top = up ? Math.max(margin, r.top - height - gap) : Math.min(r.bottom + gap, Math.max(margin, vh - height - margin))
  const maxInset = Math.max(margin, vw - width - margin)
  return rtl
    ? { top, left: Math.min(Math.max(margin, r.left), maxInset) }
    : { top, right: Math.min(Math.max(margin, vw - r.right), maxInset) }
}
