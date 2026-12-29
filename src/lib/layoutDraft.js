/* =========================================================
   layoutDraft — the composer's editable state behind the layout sheet (create-flow brief §6.3, §6.5), pure.

   A draft is  { mode, frameMode, tileFocal, order: [{ src, fitMode, focal, altText }] }
     src      index of the item in the ORIGINAL list (so the composer can map a reordered / shortened list back)
     fitMode  'FIT' | 'FILL' | 'EXPAND' | 'PAN' | 'SPLIT'   (per item; only offered ones are kept)
   The sheet edits a draft; Apply turns it into the result the composer stores and sends with the publish job.
   ========================================================= */
import { availableFits, availableModes, FRAME_MODES } from './mediaLayout.js'
import { clampFocal, MAX_ITEMS } from './mediaGeometry.js'

export const DEFAULT_FIT = 'FIT'

/** An explicit fit the item can actually have. `null` = auto (the layout decides: Fit in a single / carousel, Fill in a grid).
 *  One item: inside the range there is nothing to choose; otherwise only the offered treatments. 2+ items: Fit or Fill. */
export function sanitizeFit(item, fitMode, { enableSplit = false, multi = false } = {}) {
  if (fitMode == null) return null
  if (multi) return fitMode === 'FILL' || fitMode === 'FIT' ? fitMode : null
  const offered = availableFits(item, { enableSplit })
  if (offered[0] === 'ORIGINAL') return null
  return offered.includes(fitMode) ? fitMode : null
}

/** What an auto item really gets in this mode. */
export const effectiveFit = (fitMode, mode) => fitMode || (mode === 'GRID' || mode === 'MOSAIC' ? 'FILL' : DEFAULT_FIT)

export function normalizeMode(mode, count) {
  const modes = availableModes(count)
  if (modes.includes(mode)) return mode
  if ((mode === 'GRID' || mode === 'MOSAIC') && modes.length > 1) return modes[1]
  return modes[0] === 'SINGLE' ? 'SINGLE' : 'CAROUSEL'
}

export function initDraft(items, options = {}) {
  const list = (items || []).slice(0, options.maxItems || MAX_ITEMS)
  const mine = options.items || []
  const order = list.map((it, src) => ({
    src,
    fitMode: sanitizeFit(it, (mine[src]?.fitMode || it.fitMode), { ...options, multi: list.length > 1 }),
    focal: clampFocal(mine[src]?.focal || it.focal),
    altText: mine[src]?.altText ?? it.altText ?? '',
  }))
  return {
    mode: normalizeMode(options.mode, order.length),
    frameMode: FRAME_MODES.includes(options.frameMode) ? options.frameMode : 'FIRST',
    tileFocal: options.tileFocal ? clampFocal(options.tileFocal) : { x: 0.5, y: 0.5 },
    order,
  }
}

/** The items as the preview should draw them: original media + the draft's per-item choices, in the draft's order. */
export function draftItems(items, draft) {
  return draft.order.map(o => ({ ...items[o.src], fitMode: o.fitMode, focal: o.focal, altText: o.altText || items[o.src]?.altText || null }))
}

const patch = (draft, idx, p) => ({ ...draft, order: draft.order.map((o, i) => (i === idx ? { ...o, ...p } : o)) })
export const setFit = (draft, items, idx, fitMode, opts) => patch(draft, idx, { fitMode: sanitizeFit(items[draft.order[idx].src], fitMode, { ...opts, multi: draft.order.length > 1 }) })
export const setFocal = (draft, idx, focal) => patch(draft, idx, { focal: clampFocal(focal) })
export const setAlt = (draft, idx, altText) => patch(draft, idx, { altText: String(altText ?? '').slice(0, 1000) })
export const setMode = (draft, mode) => ({ ...draft, mode: normalizeMode(mode, draft.order.length) })
export const setFrameMode = (draft, frameMode) => ({ ...draft, frameMode: FRAME_MODES.includes(frameMode) ? frameMode : draft.frameMode })
export const setTileFocal = (draft, focal) => ({ ...draft, tileFocal: clampFocal(focal) })

export function move(draft, from, to) {
  const n = draft.order.length
  if (from === to || from < 0 || to < 0 || from >= n || to >= n) return draft
  const order = draft.order.slice()
  const [it] = order.splice(from, 1)
  order.splice(to, 0, it)
  return { ...draft, order }
}

/** Removing an item re-checks the layout (5 items → 4 turns a mosaic into a grid; 1 left → single). Never removes the last one. */
export function removeAt(draft, idx) {
  if (draft.order.length <= 1) return draft
  const order = draft.order.filter((_, i) => i !== idx)
  return { ...draft, order, mode: normalizeMode(draft.mode, order.length) }
}

/** Reset: every item back to the default fit, centred focal, carousel on the first item's shape. Keeps order and alt text. */
export function reset(draft) {
  return {
    ...draft, mode: normalizeMode('CAROUSEL', draft.order.length), frameMode: 'FIRST', tileFocal: { x: 0.5, y: 0.5 },
    order: draft.order.map(o => ({ ...o, fitMode: null, focal: { x: 0.5, y: 0.5 } })),
  }
}

export const isDefault = (draft) =>
  draft.frameMode === 'FIRST' && draft.mode !== 'GRID' && draft.mode !== 'MOSAIC' &&
  draft.tileFocal.x === 0.5 && draft.tileFocal.y === 0.5 &&
  draft.order.every(o => o.fitMode == null && o.focal.x === 0.5 && o.focal.y === 0.5)

/** What Apply returns to the composer: the final order (by original index) and every choice. */
export function resultOf(draft) {
  return {
    mode: draft.mode,
    frameMode: draft.frameMode,
    tileFocal: draft.tileFocal,
    items: draft.order.map(o => ({ sourceIndex: o.src, fitMode: effectiveFit(o.fitMode, draft.mode), focal: o.focal, altText: o.altText || null })),
  }
}

/** Per-item fit for a keyboard roving radio group: the next/previous option (wraps). */
export function cycleOption(options, current, delta) {
  if (!options.length) return current
  const i = Math.max(0, options.indexOf(current))
  return options[(i + delta + options.length) % options.length]
}

/** A one-line name for the layout row on the details screen. */
export function layoutSummary(items, draftOrResult) {
  const n = items.length
  if (n <= 1) {
    const f = draftOrResult?.items?.[0]?.fitMode || draftOrResult?.order?.[0]?.fitMode || DEFAULT_FIT
    const offered = availableFits(items[0] || {})
    return offered[0] === 'ORIGINAL' ? 'ORIGINAL' : f
  }
  return normalizeMode(draftOrResult?.mode, n)
}
