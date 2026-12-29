/* =========================================================
   resolveMediaLayout — the ONE pure function that decides how a post's media is framed (create-flow brief §6.6).

   The decision itself lives in lib/mediaLayoutCore.js: a byte copy of the mobile app's function (docs/create/
   mediaLayout.generated.js) which implements the SERVER contract (nibras-backend docs/create/CREATE_FLOW.md §7.4) and
   passes the shared golden vectors — so web, mobile, the Java server and share cards all agree on `frameRatio`, the
   chosen option, the cells and the autoplay cell. This file only (1) maps the web's media items onto the core's input and
   (2) turns the core's result into the cell shape MediaLayoutView draws (fractions of the frame, a crop window, a
   Fit "content box"…). No side effects, no platform code.

     resolveMediaLayout(items, options, containerWidth) → { mode, frameMode, frameRatio, frameWidth, frameHeight, cells[], … }

   items    [{ kind:'IMAGE'|'VIDEO', width, height, aspectRatio?, ratio?, fitMode?, focal?, durationMs? }]
   options  { mode?:'SINGLE'|'CAROUSEL'|'GRID'|'MOSAIC', frameMode?:'FIRST'|'TALLEST'|'SQUARE'|'LANDSCAPE',
              viewportHeight?, enableSplit?, rtl?, maxItems? }
   fitMode  per item, `undefined` = auto (Fit in a single / carousel, Fill in a grid cell);
            'FIT' | 'FILL' | 'EXPAND' (tall, one item) | 'PAN' (very wide, one item) | 'SPLIT' (one item, behind the flag)

   The rules (brief §6): an item inside 3:4 … 1.91:1 is shown exactly as it is; outside the range the default is FIT
   (the whole picture, a blurred copy on the empty sides — never a silent crop); FILL is the only treatment that crops
   and the focal point decides what stays; 2+ items: Carousel / Grid (2–4) / Mosaic (5+).
   ========================================================= */
import {
  resolveMediaLayout as coreResolve, availableSingleOptions, measureItem, isInsideRange, LAYOUT_LIMITS,
} from './mediaLayoutCore.js'
import { coverCrop, clampFocal, focalToObjectPosition, ratioOf, MAX_ITEMS, GRID_TILE_RATIO, PAN_MIN_RATIO, clamp } from './mediaGeometry.js'

export const LAYOUT_VERSION = 1
export const FIT_MODES = ['FIT', 'FILL', 'EXPAND', 'PAN', 'SPLIT']
export const FRAME_MODES = ['FIRST', 'TALLEST', 'SQUARE', 'LANDSCAPE']

/** The web's media items → what the core wants (it needs pixel sizes; a legacy item with only a ratio gets a synthetic size). */
export function toLayoutItems(items) {
  return (items || []).map(m => {
    const r = ratioOf(m)
    const hasSize = m.width > 0 && m.height > 0
    return {
      kind: m.type === 'VIDEO' || m.kind === 'VIDEO' ? 'VIDEO' : 'IMAGE',
      width: hasSize ? m.width : (r ? Math.round(r * 1000) : null), height: hasSize ? m.height : (r ? 1000 : null),
      orientation: m.orientation || null,
      fitMode: m.fitMode || undefined,                 // undefined = auto
      focal: m.focal || null, durationMs: m.durationMs,
    }
  })
}

/** Which layouts make sense for `n` items. */
export function availableModes(n) {
  if (n <= 1) return ['SINGLE']
  return n <= 4 ? ['CAROUSEL', 'GRID'] : ['CAROUSEL', 'MOSAIC']
}

/** Which per-item treatments are offered for ONE item (the server's rule). Inside the range there is nothing to choose. */
export function availableFits(item, { enableSplit = false } = {}) {
  const li = toLayoutItems([item])[0]
  const m = measureItem(li)
  if (isInsideRange(m.ratio)) return ['ORIGINAL']
  return availableSingleOptions(m, li.kind === 'VIDEO', { split: enableSplit })
}

/** The frame a carousel shares, by frame mode (clamped into the accepted range) — the same rule the server applies. */
export function carouselFrameRatio(ratios, frameMode) {
  const rs = ratios.map(r => r || 1)
  const clampR = (r) => clamp(r, LAYOUT_LIMITS.minRatio, LAYOUT_LIMITS.maxRatio)
  switch (frameMode) {
    case 'TALLEST': return clampR(Math.min(...rs))
    case 'SQUARE': return 1
    case 'LANDSCAPE': return LAYOUT_LIMITS.maxRatio
    default: return clampR(rs[0])
  }
}

const TREATMENT = { EXACT: 'ORIGINAL', FIT: 'FIT', FILL: 'FILL', EXPAND: 'EXPAND', PAN: 'PAN' }

function adaptCell(c, res, list) {
  const fw = res.frameWidth || 1, fh = res.frameHeight || 1
  const tiles = res.mode === 'GRID' || res.mode === 'MOSAIC'
  const item = list[c.itemIndex] || {}
  const treatment = c.slice ? 'SPLIT' : TREATMENT[c.fit] || 'FIT'
  const rect = tiles ? { x: c.rect.x / fw, y: c.rect.y / fh, w: c.rect.width / fw, h: c.rect.height / fh } : { x: 0, y: 0, w: 1, h: 1 }
  const v = c.visible || { x: 0, y: 0, w: 1, h: 1 }
  const cropped = treatment === 'FILL' || treatment === 'EXPAND' || treatment === 'SPLIT'
  const m = measureItem(item)
  return {
    index: c.index,
    itemIndex: c.itemIndex,
    kind: c.kind,
    srcRatio: m.known ? m.ratio : null,
    fitMode: treatment === 'ORIGINAL' ? 'FIT' : treatment,
    treatment,
    focal: clampFocal(item.focal),
    rect,
    contentBox: (treatment === 'FIT' || treatment === 'EXPAND') && c.rect.width > 0 && c.rect.height > 0
      ? { w: Math.min(1, c.image.width / c.rect.width), h: Math.min(1, c.image.height / c.rect.height) } : { w: 1, h: 1 },
    crop: cropped ? { x: v.x, y: v.y, w: v.w, h: v.h } : null,
    objectPosition: treatment === 'FILL'
      ? { x: v.w >= 1 ? 50 : Math.round((v.x / (1 - v.w)) * 10000) / 100, y: v.h >= 1 ? 50 : Math.round((v.y / (1 - v.h)) * 10000) / 100 } : null,
    backdrop: !!c.backdrop,
    truncated: !!c.fade,
    panWidth: c.pan ? c.pan.contentWidth : null,
    tooSmall: !!c.tiny,
    hidden: false,
    overflowCount: c.plus || 0,
    ...(c.slice ? { splitIndex: c.slice.index, splitCount: c.slice.count } : {}),
  }
}

export function resolveMediaLayout(items, options = {}, containerWidth = 600) {
  const maxItems = options.maxItems || MAX_ITEMS
  const list = toLayoutItems((items || []).filter(Boolean)).slice(0, maxItems)
  const single = list.length === 1
  const res = coreResolve(list, {
    option: single ? list[0].fitMode || null : null,
    mode: options.mode && options.mode !== 'SINGLE' ? options.mode : null,
    frameMode: options.frameMode || null,
    /* GRID / MOSAIC tiles the author picked in the app composer: COLUMNS | ROWS (additive 2026-12-25); else automatic. */
    arrangement: options.arrangement === 'COLUMNS' || options.arrangement === 'ROWS' ? options.arrangement : null,
    viewportHeight: options.viewportHeight || 900,
    features: { mosaic: true, split: !!options.enableSplit },
    rtl: !!options.rtl,
    gap: 0,                                     // tiles are separated by the cell's own padding in CSS
    maxItems,
  }, Math.max(1, containerWidth || 600))

  const treatment = res.option !== 'ORIGINAL' ? res.option : (res.mode === 'SINGLE' ? 'ORIGINAL' : res.mode)
  return {
    mode: res.mode,
    frameMode: res.frameMode || 'FIRST',
    frameRatio: res.frameRatio,
    frameWidth: res.frameWidth,
    frameHeight: res.frameHeight,
    cells: res.cells.map(c => adaptCell(c, res, list)),
    treatment,
    outsideRange: list.some(it => { const m = measureItem(it); return m.known && !isInsideRange(m.ratio) }),
    version: LAYOUT_VERSION,
    itemCount: list.length,
    // straight from the core
    option: res.option, availableOptions: res.availableOptions, availableLayouts: res.availableLayouts,
    expandOnTap: res.expandOnTap, suggestReel: res.suggestReel, autoplayCell: res.autoplayCell, fallbacks: res.fallbacks,
    warnings: res.warnings, hiddenCount: res.hiddenCount,
  }
}

/** The profile-grid tile (spec §6.9): a fixed shape; only the TILE is cropped, never the post. `tile` = {focal?, ratio?}. */
export function resolveGridTile(item, tile = {}) {
  const ratio = tile.ratio || GRID_TILE_RATIO
  const r = ratioOf(item) || ratio
  const focal = tile.focal || item?.tileFocal || item?.focal
  return { ratio, crop: coverCrop(r, ratio, focal), objectPosition: focalToObjectPosition(r, ratio, focal), srcRatio: r }
}

/** What the server stores next to a post (and what every client sends back to the same function). Per-item fit modes are
 *  written EXPLICITLY (the server must never fill in its own default, or a grid would come back as Fit). */
export function layoutPayload(items, options, containerWidth = 600) {
  const out = resolveMediaLayout(items, options, containerWidth)
  const list = (items || []).slice(0, options?.maxItems || MAX_ITEMS)
  const perItem = out.treatment === 'SPLIT' || out.cells.length !== list.length ? null : out.cells
  return {
    mode: out.mode, frameMode: out.frameMode, frameRatio: Math.round(out.frameRatio * 10000) / 10000, version: LAYOUT_VERSION,
    items: list.map((it, i) => ({ fitMode: perItem ? perItem[i].fitMode : it.fitMode || 'FIT', focal: clampFocal(it.focal) })),
  }
}

/** Media the full-size viewer can show: images and videos that have a URL and are not withheld by moderation. */
export function toViewerItems(media) {
  return (media || [])
    .filter(m => (m.type === 'IMAGE' || m.type === 'VIDEO') && m.url && !m.withheld)
    .map(m => ({
      type: m.type, url: m.type === 'IMAGE' ? (m.fullUrl || m.url) : m.url, fullUrl: m.fullUrl || null, poster: m.poster || null,
      width: m.width || null, height: m.height || null, altText: m.altText || null, assetId: m.assetId || null,
    }))
}

/** Server layout + media → the {items, options} the function wants (legacy posts without `layout` → null: keep today's rendering). */
export function fromServerLayout(layout, media) {
  if (!layout || !Array.isArray(media) || !media.length) return null
  const items = toLayoutItems(media)
  return { items, options: { mode: layout.mode, frameMode: layout.frameMode, arrangement: layout.arrangement || null } }
}

export { PAN_MIN_RATIO, GRID_TILE_RATIO, clamp }
