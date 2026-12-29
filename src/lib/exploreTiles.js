/* =========================================================
   exploreTiles — the pure half of the Explore mosaic.

   Three jobs, all free of DOM and network so `node --test` covers them:

   1. tileFromStory / tileFromPostView — one feed card (or a legacy post / reel row) → a TILE: the few things the grid
      needs (kind, shape of the media, poster, counts, link, a11y label). A card with nothing to look at (a text post,
      a question, a research paper) is not a tile; it has its own section.

   2. planBands — packs tiles into an Instagram-style mosaic WITHOUT holes. The grid is built from two-row BANDS whose
      units are chosen so their widths always add up to the column count:

        T  tall        1 column × 2 rows   one tile   (a reel / portrait video)
        F  featured    2 columns × 2 rows  one tile   (a video that earned the space; may play a muted preview)
        D  square block 2 columns × 2 rows four tiles
        C  square pair  1 column × 2 rows  two tiles

      T and F need a particular kind of tile; when none is near enough they are replaced by a unit of the SAME width
      (T → C, F → D), so a band always fills its columns and the grid stays rectangular. Positions are explicit
      (column / row start + span), never left to CSS auto-placement, so the layout is deterministic and the box of every
      tile is known before a single image arrives (no layout shift).

   3. small pure helpers the page shares: columns for a width, topic ↔ URL state, accessible labels, the "may this tile
      play a preview" rule.
   ========================================================= */

export const KIND = { REEL: 'REEL', VIDEO: 'VIDEO', PHOTO: 'PHOTO', ALBUM: 'ALBUM' }

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d }
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const str = (v) => (v == null ? '' : String(v))

/** Resolve a possibly relative media url the way the rest of the app does; identity when no resolver is given. */
const abs = (u, resolve) => (u ? (resolve ? resolve(u) : u) : '')

/* ---------------------------------------------------------
   1 · Tiles
   --------------------------------------------------------- */

/** Popularity used to decide who earns the featured slot. Views dominate, engagement breaks ties. */
export function tileScore(t) {
  const c = t?.counts || {}
  return num(c.views) + 6 * num(c.likes) + 10 * num(c.comments)
}

const isVideoMedia = (m) => m?.type === 'VIDEO' || (!!m?.hlsUrl && m?.type !== 'IMAGE')

/** One raw FeedPage story → a tile, or an array of tiles for a REELS_UNIT, or null. `resolve` = assetUrl. */
export function tileFromStory(story, resolve) {
  if (!story) return null
  if (story.kind === 'REELS_UNIT') {
    return (story.reels || []).map(r => tileFromReelCard(r, resolve)).filter(Boolean)
  }
  const p = story.post
  if (!p) return null
  const media = (p.media || []).filter(m => m && (m.url || m.posterUrl || m.hlsUrl))
  if (!media.length) return null
  const first = media[0]
  const video = isVideoMedia(first)
  const isReel = String(p.postType || '').toUpperCase() === 'REEL'
  const album = media.filter(m => !isVideoMedia(m)).length
  const poster = abs(video ? (first.posterUrl || '') : (first.url || first.posterUrl), resolve)
  if (!poster && !video) return null
  const w = num(first.width), h = num(first.height)
  const ratio = num(first.aspectRatio) > 0 ? num(first.aspectRatio) : (w > 0 && h > 0 ? w / h : (isReel ? 9 / 16 : 1))
  const a = p.author || {}
  const c = p.counts || {}
  const hidden = p.likeCountHidden === true
  return finish({
    id: str(p.id),
    kind: isReel ? KIND.REEL : video ? KIND.VIDEO : media.length > 1 ? KIND.ALBUM : KIND.PHOTO,
    href: isReel ? `/reels/${p.id}` : `/posts/${p.id}`,
    ratio,
    image: {
      url: poster,
      width: w || null, height: h || null,
      thumbhash: first.thumbhash || null, blurhash: first.blurHash || first.blurhash || null,
      dominantColor: first.dominantColor || null,
      focal: first.focal && Number.isFinite(first.focal.x) ? { x: clamp(first.focal.x, 0, 1), y: clamp(first.focal.y, 0, 1) } : null,
      alt: first.altText || '',
    },
    videoUrl: video ? abs(first.url, resolve) : '',
    hlsUrl: video ? abs(first.hlsUrl, resolve) : '',
    durationMs: num(first.durationMs) || null,
    albumCount: album > 1 ? album : 0,
    counts: { views: num(c.views), likes: hidden ? 0 : num(c.reactions), comments: num(c.comments) },
    likesHidden: hidden,
    author: { id: str(a.id), username: str(a.username), name: str(a.displayName), avatar: abs(a.avatarUrl, resolve) },
    createdAt: p.createdAt || null,
  })
}

/** A Reels-engine card ({reelId, creator, video:{url,hlsUrl,posterUrl,durationMs}, counts, text}) → a REEL tile. */
export function tileFromReelCard(r, resolve) {
  if (!r) return null
  const id = r.reelId || r.id
  if (!id) return null
  const v = r.video || {}
  const poster = abs(v.posterUrl, resolve)
  if (!poster && !v.url && !v.hlsUrl) return null
  const c = r.counts || {}
  const cr = r.creator || {}
  return finish({
    id: str(id), kind: KIND.REEL, href: `/reels/${id}`, ratio: 9 / 16,
    image: { url: poster, width: null, height: null, thumbhash: null, blurhash: null, dominantColor: null, focal: null, alt: '' },
    videoUrl: abs(v.url, resolve), hlsUrl: abs(v.hlsUrl, resolve), durationMs: num(v.durationMs) || null, albumCount: 0,
    counts: { views: num(c.views), likes: num(c.likes), comments: num(c.comments) }, likesHidden: false,
    author: { id: str(cr.id), username: str(cr.handle || cr.username), name: str(cr.displayName), avatar: abs(cr.avatarUrl, resolve) },
    createdAt: r.createdAt || null,
  })
}

/** A legacy post-view (adapters.feedItemFrom / reel rows) → a tile. Used when the v2 trending feed is unavailable. */
export function tileFromPostView(p) {
  if (!p || !p.id) return null
  const media = p.media || []
  const m = media[0]
  const isReel = p.postType === 'REEL' || p.kind === 'REEL' || !!p.videoUrl
  const poster = (m?.type === 'VIDEO' ? (m.poster || '') : (m?.url || '')) || p.mediaUrl || ''
  if (!poster && !p.videoUrl) return null
  const ratio = m?.width && m?.height ? m.width / m.height : (isReel ? 9 / 16 : 1)
  return finish({
    id: str(p.id), kind: isReel ? KIND.REEL : media.length > 1 ? KIND.ALBUM : KIND.PHOTO,
    href: isReel ? `/reels/${p.id}` : `/posts/${p.id}`, ratio,
    image: { url: poster, width: m?.width || null, height: m?.height || null, thumbhash: m?.thumbhash || null, blurhash: m?.blurhash || null, dominantColor: m?.dominantColor || null, focal: null, alt: m?.altText || '' },
    videoUrl: p.videoUrl || (m?.type === 'VIDEO' ? m.url : '') || '', hlsUrl: p.videoHlsUrl || '', durationMs: p.durationMs || null,
    albumCount: media.filter(x => x?.type === 'IMAGE').length > 1 ? media.length : 0,
    counts: { views: num(p.views ?? p.viewCount), likes: num(p.likes ?? p.reactionCount), comments: num(p.comments ?? p.commentCount) }, likesHidden: false,
    author: { id: str(p.authorId || p.author?.id), username: str(p.author?.handle || p.author?.username || p.handle), name: str(p.author?.name || p.author?.fullName || p.authorName), avatar: '' },
    createdAt: p.createdAt || null,
  })
}

function finish(t) {
  t.key = `${t.kind === KIND.REEL ? 'reel' : 'post'}:${t.id}`
  t.score = tileScore(t)
  t.video = t.kind === KIND.REEL || t.kind === KIND.VIDEO
  t.portrait = t.ratio > 0 && t.ratio < 0.8
  return t
}

/** Flatten a FeedPage's raw items into tiles, dropping duplicates (the same post can appear twice in one scroll). */
export function tilesFromItems(items, resolve, seen = new Set()) {
  const out = []
  for (const s of items || []) {
    const r = tileFromStory(s, resolve)
    for (const t of Array.isArray(r) ? r : r ? [r] : []) {
      if (!t.id || seen.has(t.key)) continue
      seen.add(t.key); out.push(t)
    }
  }
  return out
}

/* ---------------------------------------------------------
   2 · The mosaic
   --------------------------------------------------------- */

/** Container width (px) → columns: 2 on phones, 3 / 4 / 5 as the room grows. */
export function colsForWidth(w) {
  const x = num(w)
  if (x < 540) return 2
  if (x < 800) return 3
  if (x < 1040) return 4
  return 5
}

/* A band's unit sequence per column count. Widths: T=1 C=1 F=2 D=2 → each row sums to `cols`. Sequences cycle (and
   mirror) so the tall / featured tiles do not stack in one column. */
const PATTERNS = {
  2: [['T', 'C'], ['D'], ['C', 'T'], ['F']],
  3: [['T', 'D'], ['F', 'C'], ['D', 'T'], ['C', 'F']],
  4: [['F', 'D'], ['T', 'D', 'T'], ['D', 'F'], ['C', 'C', 'C', 'C']],
  5: [['F', 'D', 'C'], ['T', 'D', 'D'], ['D', 'F', 'C'], ['C', 'T', 'D', 'T']],
}
const UNIT_W = { T: 1, C: 1, F: 2, D: 2 }
/* The MOST tiles a unit can take: a T or F that finds no suitable tile is demoted to a C or D of the same width. */
const UNIT_N = { T: 2, F: 4, C: 2, D: 4 }
const LOOKAHEAD = 8

/** How many tiles a band needs at most (so planning only runs when a full band can be filled). */
export const BAND_MAX_TILES = 10

function takeIndex(list, pred, from = 0, to = LOOKAHEAD) {
  for (let i = from; i < Math.min(list.length, to); i += 1) if (pred(list[i])) return i
  return -1
}

/**
 * Pack `tiles` into bands for `cols` columns.
 *   · `startBand` continues the pattern cycle (the page plans every tile again from the start, so it is 0).
 *   · `final`: no more pages are coming — also place the leftover tiles, as one-row squares.
 * Returns { cells, rows, used, rest } — `cells` carry { tile, col, row, cols, rows, shape } with 0-based col / row.
 */
export function planBands(tiles, cols, { final = false, startBand = 0 } = {}) {
  const c = clamp(Math.round(num(cols, 3)), 2, 5)
  const patterns = PATTERNS[c]
  const rest = tiles.slice()
  const cells = []
  let row = 0
  let band = startBand

  /* A band is only planned while a full one can still be filled (lookahead included); otherwise wait for the next
     page — unless this is the last page, where the leftovers get a plain square row at the end. */
  while (rest.length >= (final ? 1 : BAND_MAX_TILES + LOOKAHEAD)) {
    const pat = patterns[band % patterns.length]
    const need = pat.reduce((n, u) => n + UNIT_N[u], 0)
    if (final && rest.length < need) break   // a short last band could leave a hole: the leftovers become plain square rows below
    let col = 0
    const planned = []
    // Work on a copy: the patterns are shared constants and units get demoted per band.
    const units = pat.slice()
    const picked = new Array(units.length).fill(null)

    // F first — it should get the most popular video within reach. No video near → a square block of the same width.
    units.forEach((u, i) => {
      if (u !== 'F') return
      let best = -1
      for (let k = 0; k < Math.min(rest.length, 12); k += 1) {
        if (rest[k].video && (best < 0 || rest[k].score > rest[best].score)) best = k
      }
      if (best >= 0) picked[i] = rest.splice(best, 1)[0]
      else units[i] = 'D'
    })
    // T next — a portrait video, else any portrait tile near the front. None → a square pair of the same width.
    units.forEach((u, i) => {
      if (u !== 'T') return
      let k = takeIndex(rest, t => t.video && t.portrait)
      if (k < 0) k = takeIndex(rest, t => t.portrait)
      if (k >= 0) picked[i] = rest.splice(k, 1)[0]
      else units[i] = 'C'
    })

    units.forEach((u, i) => {
      if (u === 'F') planned.push({ tile: picked[i], col, row, cols: 2, rows: 2, shape: 'F' })
      else if (u === 'T') planned.push({ tile: picked[i], col, row, cols: 1, rows: 2, shape: 'T' })
      else if (u === 'C') {
        const a = rest.shift(), b = rest.shift()
        if (a) planned.push({ tile: a, col, row, cols: 1, rows: 1, shape: 'S' })
        if (b) planned.push({ tile: b, col, row: row + 1, cols: 1, rows: 1, shape: 'S' })
      } else { // D
        const q = [rest.shift(), rest.shift(), rest.shift(), rest.shift()]
        q.forEach((t, k) => { if (t) planned.push({ tile: t, col: col + (k % 2), row: row + (k >> 1), cols: 1, rows: 1, shape: 'S' }) })
      }
      col += UNIT_W[u]
    })
    cells.push(...planned.filter(p => p.tile))
    row += 2
    band += 1
  }

  if (final && rest.length) {
    let i = 0
    while (rest.length) {
      const t = rest.shift()
      cells.push({ tile: t, col: i % c, row: row + Math.floor(i / c), cols: 1, rows: 1, shape: 'S' })
      i += 1
    }
    row += Math.ceil(i / c)
  }
  return { cells, rows: row, used: tiles.length - rest.length, rest, cols: c }
}

/** Split planned cells into chunks of `bandsPerChunk` bands (= 2 rows each); each chunk is its own CSS grid. */
export function chunkCells(plan, rowsPerChunk = 8) {
  const out = []
  for (const cell of plan.cells) {
    const k = Math.floor(cell.row / rowsPerChunk)
    ;(out[k] ||= { index: k, rows: 0, cells: [] })
    out[k].cells.push({ ...cell, row: cell.row - k * rowsPerChunk })
  }
  return out.filter(Boolean).map(ch => ({
    ...ch,
    rows: ch.cells.reduce((m, x) => Math.max(m, x.row + x.rows), 0),
  }))
}

/** Every unit square of a plan, for the "no holes" invariant (used by the tests and by dev assertions). */
export function occupancy(cells, cols) {
  const seen = new Map()
  for (const cell of cells) {
    for (let r = 0; r < cell.rows; r += 1) for (let k = 0; k < cell.cols; k += 1) {
      const key = `${cell.row + r}:${cell.col + k}`
      seen.set(key, (seen.get(key) || 0) + 1)
    }
  }
  const holes = []
  const maxRow = cells.reduce((m, x) => Math.max(m, x.row + x.rows), 0)
  for (let r = 0; r < maxRow; r += 1) for (let k = 0; k < cols; k += 1) if (!seen.has(`${r}:${k}`)) holes.push([r, k])
  const overlaps = [...seen.values()].filter(n => n > 1).length
  return { holes, overlaps, rows: maxRow }
}

/* ---------------------------------------------------------
   3 · Page helpers
   --------------------------------------------------------- */

/** ?topic= → { topic } with only digits kept (a topic id), or null for "All". */
export function parseTopic(params) {
  const raw = typeof params?.get === 'function' ? params.get('topic') : params?.topic
  const id = /^\d{1,9}$/.test(str(raw)) ? str(raw) : ''
  return id || null
}

/** The next search-param object when a topic chip is chosen; other params are kept, `All` clears it. */
export function withTopic(current, topic) {
  const next = {}
  const get = (k) => (typeof current?.get === 'function' ? current.get(k) : current?.[k])
  for (const k of ['q', 'type', 'sound']) { const v = get(k); if (v) next[k] = v }
  if (topic) next.topic = String(topic)
  return next
}

/** Explore shows the discovery grid unless the URL asks for a search (q / type / sound). */
export function isSearchMode(params) {
  const get = (k) => (typeof params?.get === 'function' ? params.get(k) : params?.[k])
  return !!(str(get('q')).trim() || str(get('type')) || str(get('sound')))
}

/** Compact count: 1.2K / 12K / 1.2M — truncated, never rounded up (the same rule as the reel viewer). */
export function compact(n) {
  const v = Math.max(0, Math.floor(num(n)))
  if (v < 1000) return String(v)
  if (v < 10000) return `${Math.floor(v / 100) / 10}K`
  if (v < 1000000) return `${Math.floor(v / 1000)}K`
  return `${Math.floor(v / 100000) / 10}M`
}

/** mm:ss for a duration in ms (reel badge). */
export function clock(ms) {
  const s = Math.max(0, Math.round(num(ms) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** May a featured tile play a muted preview? Never under reduced motion / data saver, never without a playable file. */
export function mayPreview(tile, { reducedMotion = false, saveData = false } = {}) {
  if (!tile?.video || reducedMotion || saveData) return false
  const u = tile.videoUrl || ''
  return !!u && /\.(mp4|webm|mov|m4v)([?#]|$)/i.test(u)
}

/** The screen-reader label: "Reel by @x, 12K views, 3:25". `t` = a (key, params) → string translator. */
export function tileLabel(tile, t) {
  const who = tile.author.username ? `@${tile.author.username}` : (tile.author.name || '')
  const base = t(tile.kind === KIND.REEL ? 'explore.label.reel' : tile.kind === KIND.VIDEO ? 'explore.label.video' : tile.kind === KIND.ALBUM ? 'explore.label.album' : 'explore.label.photo', { who })
  const bits = []
  if (tile.counts.views > 0) bits.push(t('explore.label.views', { n: compact(tile.counts.views) }))
  else if (!tile.likesHidden && tile.counts.likes > 0) bits.push(t('explore.label.likes', { n: compact(tile.counts.likes) }))
  if (tile.durationMs) bits.push(clock(tile.durationMs))
  if (tile.albumCount) bits.push(t('explore.label.items', { n: tile.albumCount }))
  return bits.length ? `${base}, ${bits.join(', ')}` : base
}

/** Roving keyboard focus over the placed tiles: arrow keys move to the nearest tile in that direction. */
export function neighbour(cells, index, dir, rtl = false) {
  const cur = cells[index]
  if (!cur) return index
  const d = rtl && (dir === 'left' || dir === 'right') ? (dir === 'left' ? 'right' : 'left') : dir
  let best = -1, bestScore = Infinity
  cells.forEach((c, i) => {
    if (i === index) return
    const dx = (c.col + c.cols / 2) - (cur.col + cur.cols / 2)
    const dy = (c.row + c.rows / 2) - (cur.row + cur.rows / 2)
    const forward = d === 'right' ? dx : d === 'left' ? -dx : d === 'down' ? dy : -dy
    if (forward <= 0.01) return
    const lateral = d === 'left' || d === 'right' ? Math.abs(dy) : Math.abs(dx)
    const score = forward + lateral * 2.5
    if (score < bestScore) { bestScore = score; best = i }
  })
  return best < 0 ? index : best
}
