/* =========================================================
   Post arrangement — the picker's model (a port of nibras-mobile/src/features/posts/lib/composeLayout.ts, 2026-12-25).

   With several photos / videos the author picks one of:

     COLUMNS  first item tall on the leading side, the rest stacked beside it (two: side by side)
     ROWS     first item wide on top, the rest in a row under it (two: one above the other)
     GRID     2 x 2 (four or more; five or more add +N)
     SLIDES   one at a time, swipe sideways (the server's CAROUSEL)

   Default, as on mobile: a tall first picture → COLUMNS, a wide, square or unknown one → ROWS.
   The server stores it as `layout.mode` (GRID / MOSAIC / CAROUSEL) + `layout.arrangement` (COLUMNS | ROWS, absent =
   automatic). The publish job only knows mode + frameMode, so — exactly like mobile — the arrangement is saved right
   after the post exists with PATCH /api/v1/posts/{id}/layout (lib/create/arrangementSync.js).

   Pure — unit-tested (tests/createArrangement.test.js). The drawing maths is lib/mediaLayoutCore.js (shared with mobile).
   ========================================================= */
import { initDraft, reset, isDefault, resultOf, setMode } from '../layoutDraft.js'

export const LAYOUT_KEYS = ['COLUMNS', 'ROWS', 'GRID', 'SLIDES']
export const ARRANGEMENTS = ['COLUMNS', 'ROWS']

/** The picker's options for this many items (none for a lone one). */
export function layoutKeysFor(count) {
  if (!(count >= 2)) return []
  return count >= 4 ? ['COLUMNS', 'ROWS', 'GRID', 'SLIDES'] : ['COLUMNS', 'ROWS', 'SLIDES']
}

/** Tall first picture → COLUMNS; wide, square or unknown → ROWS. */
export function defaultLayoutKey(first) {
  const w = Number(first?.width) || 0
  const h = Number(first?.height) || 0
  return w > 0 && h > w * 1.05 ? 'COLUMNS' : 'ROWS'
}

/** The author's pick, kept while it still applies to the item count; else the default for the first item. */
export function activeLayoutKey(picked, count, first) {
  const keys = layoutKeysFor(count)
  if (!keys.length) return null
  return picked && keys.includes(picked) ? picked : defaultLayoutKey(first)
}

/** Picker key → the server's layout mode + tile arrangement. */
export function layoutFromKey(key, count) {
  if (!(count >= 2) || !key) return { mode: count >= 2 ? 'CAROUSEL' : 'SINGLE', arrangement: null }
  if (key === 'SLIDES') return { mode: 'CAROUSEL', arrangement: null }
  return { mode: count > 4 ? 'MOSAIC' : 'GRID', arrangement: key === 'COLUMNS' || key === 'ROWS' ? key : null }
}

/** The server's `layout.arrangement` (or anything typed) → a known arrangement, or null (automatic). */
export function arrangementOf(raw) {
  const a = String(raw || '').toUpperCase()
  return a === 'COLUMNS' || a === 'ROWS' ? a : null
}

/** A stored layout ({ mode, arrangement } — a server layout, an older draft's result) → the picker key it means, or null
 *  when it names none (no mode, or an automatic 2–3 tile grid, which the picker does not offer). */
export function keyFromLayout(layout, count) {
  const mode = String(layout?.mode || '').toUpperCase()
  if (mode === 'CAROUSEL') return 'SLIDES'
  if (mode !== 'GRID' && mode !== 'MOSAIC') return null
  return arrangementOf(layout?.arrangement) || (count >= 4 ? 'GRID' : null)
}

const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k)
const known = (k) => (LAYOUT_KEYS.includes(k) ? k : null)

/** The pick stored with a layout object: its own `layoutKey` when it carries one (null = "no pick, use the default"),
 *  else — an object written before the picker existed, or a server layout — what its mode / arrangement mean. */
export const storedLayoutKey = (o, count) => (has(o, 'layoutKey') ? known(o.layoutKey) : keyFromLayout(o, count))

/** What the flow has picked: its own `layoutKey`, else what its layout result says. */
export const pickedLayoutKey = (flow, count = flow?.items?.length || 0) =>
  known(flow?.layoutKey) || storedLayoutKey(flow?.layoutResult, count)

/* ---------------------------------------------------------------- the layout panel's draft (lib/layoutDraft.js + the key) */
const firstOf = (items, draft) => items?.[draft?.order?.[0]?.src ?? 0] || items?.[0] || null

/** The key a draft shows: its own pick while it applies, else the default for its first item. */
export const draftLayoutKey = (draft, items) => activeLayoutKey(draft?.layoutKey, draft?.order?.length || 0, firstOf(items, draft))

/** `{ mode, frameMode, arrangement }` for MediaLayoutView / the result, always derived from the key. */
export function draftLayout(draft, items) {
  const n = draft?.order?.length || 0
  if (n < 2) return { mode: draft?.mode || 'SINGLE', frameMode: draft?.frameMode || 'FIRST', arrangement: null }
  const { mode, arrangement } = layoutFromKey(draftLayoutKey(draft, items), n)
  return { mode, frameMode: draft.frameMode, arrangement }
}

/** initDraft + the picked key (`options.layoutKey`, else read from `options.mode` / `options.arrangement`).
 *  `draft.layoutKey` is the PICK (null = none, the default for the first item shows); the mode always follows the shown key. */
export function initLayoutDraft(items, options = {}) {
  const base = initDraft(items, options)
  const n = base.order.length
  if (n < 2) return base
  return syncMode({ ...base, layoutKey: storedLayoutKey(options, n) }, items)
}

const syncMode = (draft, items) => setMode(draft, layoutFromKey(draftLayoutKey(draft, items), draft.order.length).mode)

/** Pick a key: the mode follows it (so per-item Fit / Fill defaults stay right). */
export function setLayoutKey(draft, items, key) {
  return syncMode({ ...draft, layoutKey: layoutKeysFor(draft.order.length).includes(key) ? key : null }, items)
}

/** Reset: layoutDraft's reset, with the arrangement back to the default for the first item. */
export function resetLayoutDraft(draft, items) {
  const base = reset(draft)
  if (base.order.length < 2) return base
  return syncMode({ ...base, layoutKey: null }, items)
}

export function isDefaultLayoutDraft(draft, items) {
  if (draft.order.length < 2) return isDefault(draft)
  return draftLayoutKey(draft, items) === defaultLayoutKey(firstOf(items, draft)) && isDefault({ ...draft, mode: 'CAROUSEL' })
}

/** resultOf + `{ arrangement, layoutKey }`: `mode` / `arrangement` are what is shown, `layoutKey` is the pick (null = default). */
export function layoutResultOf(draft, items) {
  const r = resultOf(draft)
  if (draft.order.length < 2) return r
  const l = draftLayout(draft, items)
  return { ...r, mode: l.mode, arrangement: l.arrangement, layoutKey: known(draft.layoutKey) }
}

/* ---------------------------------------------------------------- flow → payload → PATCH body */
/**
 * The `layout` block of a POST publish payload: `{ mode, frameMode, tileFocal, arrangement? }`.
 * Two or more items: the mode comes from the picked (or default) key; the arrangement travels only for COLUMNS / ROWS
 * (absent = automatic), as mobile's publishLayout does. One item: the flow's own mode, untouched.
 */
export function payloadLayout(flow, items = flow.items) {
  const n = items.length
  const base = { mode: flow.layout?.mode ?? null, frameMode: flow.layout?.frameMode || 'FIRST', tileFocal: flow.layout?.tileFocal || null }
  if (n < 2) return base
  const { mode, arrangement } = layoutFromKey(activeLayoutKey(pickedLayoutKey(flow, n), n, items[0]), n)
  return { ...base, mode, ...(arrangement ? { arrangement } : {}) }
}

/**
 * The body of PATCH /api/v1/posts/{id}/layout for a finished POST job — the same body the mobile composer sends:
 *   { mode, frameMode, arrangement: 'COLUMNS' | 'ROWS' | 'AUTO', items: [{ position, fitMode, focal }] }
 * `null` when there is nothing to save: not a post, fewer than two items, no mode; and — when the server already took the
 * mode from the publish job (`viaServerJob`) — no arrangement either.
 */
export function layoutPatchBody(payload, { viaServerJob = false } = {}) {
  const p = payload || {}
  const items = Array.isArray(p.items) ? p.items : []
  const mode = String(p.layout?.mode || '').toUpperCase()
  if (p.target !== 'POST' || items.length < 2 || !['CAROUSEL', 'GRID', 'MOSAIC'].includes(mode)) return null
  const arrangement = mode === 'CAROUSEL' ? null : arrangementOf(p.layout.arrangement)
  if (viaServerJob && !arrangement) return null
  return {
    mode,
    frameMode: p.layout.frameMode || 'FIRST',
    arrangement: arrangement || 'AUTO',
    items: items.map((it, position) => ({
      position,
      fitMode: it.fitMode === 'FILL' ? 'FILL' : 'FIT',
      focal: { x: Number(it.focal?.x ?? 0.5), y: Number(it.focal?.y ?? 0.5) },
    })),
  }
}
