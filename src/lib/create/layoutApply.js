/* =========================================================
   Glue between the Create flow and the media-layout work (components/media/*, lib/mediaLayout.js — docs/WEB_LAYOUT_HOOK.md).

   The layout panel reports a RESULT relative to the items it was opened with:
     { mode, frameMode, tileFocal, items: [{ sourceIndex, fitMode, focal, altText }] }   (final order; removed items absent)
   We keep that result as-is (`flow.layoutResult`) and apply it only when the job is built, so going back to Edit and
   forward again never drifts. Any structural change to the selection (add / remove / reorder) clears the result.
   Pure — unit-tested (tests/createFlow.test.js).
   ========================================================= */

/** Flow items → the layout panel's input shape (`url` is a local object URL for the picture/clip). */
export const toLayoutInputs = (items, urls = []) => items.map((it, i) => ({
  type: it.mediaKind === 'VIDEO' ? 'VIDEO' : 'IMAGE', url: urls[i] || '', width: it.width || 0, height: it.height || 0,
  altText: it.alt || '', durationMs: it.durationMs || null,
}))

/** Apply a panel result to the flow's items: final order, removed items dropped, fit + focal set (alt text stays the latest typed). */
export function applyLayoutResult(items, result) {
  if (!result || !Array.isArray(result.items)) return { items, layout: { mode: null, frameMode: 'FIRST', tileFocal: null } }
  const out = []
  for (const r of result.items) {
    const src = items[r.sourceIndex]
    if (!src) continue
    out.push({ ...src, fitMode: r.fitMode || src.fitMode || 'FIT', focal: r.focal || src.focal || { x: 0.5, y: 0.5 }, position: out.length })
  }
  return { items: out, layout: { mode: result.mode ?? null, frameMode: result.frameMode || 'FIRST', tileFocal: result.tileFocal || null } }
}

/** The items that will actually be published (layout applied when there is a result). */
export const effectiveItems = (flow) => (flow.layoutResult ? applyLayoutResult(flow.items, flow.layoutResult).items : flow.items)
