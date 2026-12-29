/* =========================================================
   Where a floating notice may sit — the toast, the Undo snackbar and the version / policy banner.

   They are fixed at the bottom of the window, and the bottom of the window is also where the phone tab bar, a page's
   sticky footer and the chat composer live. A fixed offset is wrong on some page whatever number is picked, so the
   notice measures what is pinned under it and sits above that:

     placeFloat(el)   sets two CSS variables on `el` (styles/nibras/dialogs.css reads them):
                        --nb-fs   the inline-start edge of the main column (the width of the sidebar / rail), px
                        --nb-fb   how far to lift it off the bottom edge, px

   What counts as "pinned": an element whose bottom edge is the bottom edge of the window (or of the bar found under
   it — the tab bar with a composer on top), at most 30 % of the window tall, and either fixed / sticky itself or
   inside a fixed / sticky box of that same shape (so a button that happens to end at the window's edge inside a
   tall sticky side rail does not count), or on a page that does not scroll at all (the chat layout), or marked
   `data-nb-bottom-bar` by its owner.

   Hit testing sees nothing while a Radix menu or dialog is open (it sets `pointer-events: none` on <body>), so a
   measurement taken then is not trusted: a mounted notice keeps its last one, a notice on a new page falls back
   to the stylesheet's offsets, and both measure again a moment later. Notices also stack: one with a higher `data-nb-float` rank sits above a visible
   one with a lower rank (banner 1 · Undo 2 · toast 3) when they share a column.

   Read-only: it measures and writes the two variables on the notice itself, nothing else.
   ========================================================= */

const RANK = 'data-nb-float'
const placedOn = new WeakMap()   // notice → the path its last trusted measurement was taken on
const MARK = 'data-nb-bottom-bar'

const pinned = (node, edge, H) => {
  for (let n = node; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
    if (n.hasAttribute(MARK)) return true
    const p = getComputedStyle(n).position
    if (p !== 'fixed' && p !== 'sticky') continue
    const b = n.getBoundingClientRect()
    return Math.abs(b.bottom - edge) <= 1.5 && b.height <= H * 0.3
  }
  return false
}

/** True while something (a Radix menu or modal) has switched hit testing off for the page. */
const blocked = () => getComputedStyle(document.body).pointerEvents === 'none'

/** Height (px) of the bars stacked on the bottom edge of the window under the point x. */
function barsAt(x, H, self, still) {
  let lift = 0
  for (let pass = 0; pass < 3; pass++) {
    const y = H - lift - 3
    if (y < H * 0.5) break
    const hit = document.elementsFromPoint(x, y).find(n => !self.contains(n) && !n.closest(`[${RANK}]`))
    let bar = null
    for (let n = hit; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      const b = n.getBoundingClientRect()
      if (Math.abs(b.bottom - (H - lift)) <= 1.5 && b.height >= 32 && b.height <= H * 0.3 && b.width >= 160) bar = n
    }
    if (!bar || !(still || pinned(bar, H - lift, H))) break
    lift += bar.getBoundingClientRect().height
  }
  return lift
}

/** How far (px) `el` must be lifted off the bottom edge to clear what is pinned there and the notices ranked below it. */
export function liftAbove(el) {
  if (!el || typeof window === 'undefined' || typeof document.elementsFromPoint !== 'function') return 0
  const H = window.innerHeight
  const W = window.innerWidth
  const r = el.getBoundingClientRect()
  const xs = r.width > 0 ? [r.left + 8, r.left + r.width / 2, r.right - 8].map(x => Math.min(W - 1, Math.max(0, x))) : [W / 2]
  const doc = document.scrollingElement || document.documentElement
  const still = doc.scrollHeight <= doc.clientHeight + 1
  let lift = 0
  for (const x of xs) lift = Math.max(lift, barsAt(x, H, el, still))
  const rank = Number(el.getAttribute(RANK)) || 0
  document.querySelectorAll(`[${RANK}]`).forEach(o => {
    if (o === el || (Number(o.getAttribute(RANK)) || 0) >= rank) return
    const b = o.getBoundingClientRect()
    if (!b.width || b.right < r.left || b.left > r.right || getComputedStyle(o).opacity === '0') return
    lift = Math.max(lift, H - b.top)
  })
  return Math.round(lift)
}

/** Place a floating notice: beside the sidebar, above whatever is pinned to the bottom. Safe to call at any time. */
export function placeFloat(el, retry = true) {
  if (!el || typeof window === 'undefined') return
  try {
    const main = document.getElementById('nb-main')?.getBoundingClientRect()
    const rtl = getComputedStyle(el).direction === 'rtl'
    const start = main ? (rtl ? window.innerWidth - main.right : main.left) : 0
    el.style.setProperty('--nb-fs', `${Math.max(0, Math.round(start))}px`)
    const here = window.location.pathname
    if (blocked()) {
      if (placedOn.get(el) !== here) el.style.removeProperty('--nb-fb')
      if (retry) [150, 400, 900].forEach(ms => setTimeout(() => { if (el.isConnected) placeFloat(el, false) }, ms))
      return
    }
    el.style.setProperty('--nb-fb', `${liftAbove(el)}px`)
    placedOn.set(el, here)
  } catch { /* a notice that cannot measure keeps the stylesheet's fallback offsets */ }
}

/** Keep a mounted notice placed while it is on screen (resize, scroll, route changes, a footer appearing). Returns the cleanup. */
export function keepPlaced(el) {
  if (!el || typeof window === 'undefined') return () => {}
  let raf = 0
  const run = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => placeFloat(el, false)) }
  placeFloat(el)
  window.addEventListener('resize', run)
  window.addEventListener('scroll', run, { passive: true, capture: true })
  const tick = setInterval(run, 600)
  return () => {
    cancelAnimationFrame(raf); clearInterval(tick)
    window.removeEventListener('resize', run)
    window.removeEventListener('scroll', run, { capture: true })
  }
}
