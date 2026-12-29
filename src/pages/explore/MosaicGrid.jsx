/* =========================================================
   MosaicGrid — the Explore media grid.

   Layout contract (the reason nothing shifts):
     · The wrapper is a CSS container; every row is exactly one column wide (`--xg-cell`, computed from the container's
       inline size with `cqw`), so the height of N rows is known in pure CSS before any image or script runs.
     · lib/exploreTiles.planBands() decides which tile sits where; this component only draws the plan.
     · The grid is cut into CHUNKS of a few rows. A chunk far from the viewport is replaced by an empty box of EXACTLY
       the same height (windowing), so a long scroll keeps a small DOM and a steady page height.
     · Between chunks the page may slot in a SECTION (trending tags, people, …) — see `sections`.

   Infinite scroll: a sentinel below the last chunk asks for the next page ~900px early. `tick` re-arms it when a page
   arrived but added nothing to `tiles` (the page's kind filter hid all of it), so a filtered grid keeps filling. Tiles the planner could not
   place yet (an unfinished band) wait for that page; on the last page they become a plain row of squares.
   ========================================================= */
import React from 'react'
import { colsForWidth, planBands, chunkCells, neighbour } from '../../lib/exploreTiles.js'
import ExploreTile from './ExploreTile.jsx'

const ROWS_PER_CHUNK = 6
const NEAR_MARGIN = '150% 0px'

/* Stand-in tiles for the loading state: the SAME planner draws them, so the skeleton's first chunk has the exact
   rows, columns and spans the real first chunk will have (a tall and a featured cell included). */
const FAKE = Array.from({ length: 24 }, (_, i) => ({ id: `s${i}`, key: `s:${i}`, video: i % 3 === 0, portrait: i % 4 === 0, score: 100 - i, kind: 'PHOTO' }))

/** One chunk: its own grid, mounted only while near the viewport (the box keeps its height either way). */
function Chunk({ chunk, startIndex, t, onOpen, onNav, focusRef, alwaysOn }) {
  const ref = React.useRef(null)
  const [near, setNear] = React.useState(true)
  React.useEffect(() => {
    const el = ref.current
    if (!el || alwaysOn || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: NEAR_MARGIN })
    io.observe(el)
    return () => io.disconnect()
  }, [alwaysOn])
  return (
    <div ref={ref} className="xg-chunk" style={{ '--xg-rows': chunk.rows }} data-chunk={chunk.index}>
      {near && (
        <ul className="xg-grid" role="list">
          {chunk.cells.map((cell, i) => (
            <ExploreTile key={cell.tile.key} cell={cell} index={startIndex + i} t={t} onOpen={onOpen} onNav={onNav} focusRef={focusRef}/>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function MosaicGrid({ tiles, done, loadingMore, onMore, t, rtl, onOpen, sections = {}, label, loading = false, tick = 0 }) {
  const wrapRef = React.useRef(null)
  const [cols, setCols] = React.useState(() => colsForWidth(typeof window === 'undefined' ? 800 : Math.min(window.innerWidth, 1100) - 32))

  /* Columns follow the container's width. Measured before paint (layout effect) so the first frame already has the
     right number — no visible re-layout. */
  React.useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return undefined
    const measure = () => { const w = el.clientWidth; if (w > 0) setCols(c => { const n = colsForWidth(w); return n === c ? c : n }) }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    let raf = 0
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure) })
    ro.observe(el)
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [])

  const plan = React.useMemo(() => (loading ? planBands(FAKE, cols, { final: true }) : planBands(tiles, cols, { final: done })), [tiles, cols, done, loading])
  const chunks = React.useMemo(() => (loading ? chunkCells(plan, ROWS_PER_CHUNK).slice(0, 1) : chunkCells(plan, ROWS_PER_CHUNK)), [plan, loading])

  /* Global index of the first tile of each chunk (arrow-key navigation works over the whole plan). */
  const starts = React.useMemo(() => {
    const s = []; let n = 0
    for (const ch of chunks) { s.push(n); n += ch.cells.length }
    return s
  }, [chunks])
  const flat = React.useMemo(() => {
    const out = []
    chunks.forEach(ch => ch.cells.forEach(c => out.push({ ...c, row: c.row + ch.index * ROWS_PER_CHUNK })))
    return out
  }, [chunks])

  const nodes = React.useRef(new Map())
  const focusRef = React.useCallback((node, i) => { if (node) nodes.current.set(i, node); else nodes.current.delete(i) }, [])
  const onNav = React.useCallback((i, dir) => {
    const next = neighbour(flat, i, dir, rtl)
    if (next === i) return
    const node = nodes.current.get(next) || wrapRef.current?.querySelector(`[data-xg-i="${next}"]`)
    node?.focus()
  }, [flat, rtl])

  /* The sentinel: ask for the next page while it is still ~900px below the fold. */
  const sentinel = React.useRef(null)
  const more = React.useRef(onMore)
  React.useEffect(() => { more.current = onMore })
  const canMore = !done && !loadingMore
  React.useEffect(() => {
    const el = sentinel.current
    if (!el || !canMore || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) more.current?.() }, { rootMargin: '900px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [canMore, tiles.length, tick])

  if (loading) {
    return (
      <div ref={wrapRef} className="xg-wrap" style={{ '--xg-cols': cols }} role="status" aria-busy="true" aria-label={label}>
        <div className="xg-chunk" style={{ '--xg-rows': chunks[0]?.rows || ROWS_PER_CHUNK }}>
          <ul className="xg-grid" role="presentation" aria-hidden="true">
            {(chunks[0]?.cells || []).map(c => (
              <li key={c.tile.key} className={`xg-cell xg-${c.shape} xg-skel`} style={{ gridColumn: `${c.col + 1} / span ${c.cols}`, gridRow: `${c.row + 1} / span ${c.rows}` }}/>
            ))}
          </ul>
        </div>
      </div>
    )
  }

  const parts = []
  chunks.forEach((ch, k) => {
    parts.push(<Chunk key={`c${ch.index}`} chunk={ch} startIndex={starts[k]} t={t} onOpen={onOpen} onNav={onNav} focusRef={focusRef} alwaysOn={k < 2}/>)
    const extra = sections[k]
    if (extra) parts.push(<div key={`s${k}`} className="xg-section empty:hidden">{extra}</div>)
  })

  return (
    <div ref={wrapRef} className="xg-wrap" style={{ '--xg-cols': cols }} role="region" aria-label={label}>
      {parts}
      {(loadingMore || (!done && plan.rest.length >= 0)) && (
        <div className="flex h-14 items-center justify-center" aria-live="polite" aria-busy={loadingMore}>
          {loadingMore ? <span className="xg-spin size-6 animate-spin rounded-full border-[3px] border-border border-t-primary motion-reduce:animate-none" aria-hidden="true"/> : null}
          <span className="sr-only">{loadingMore ? t('explore.loading_more') : ''}</span>
        </div>
      )}
      <div ref={sentinel} className="xg-sentinel h-px" aria-hidden="true"/>
    </div>
  )
}
