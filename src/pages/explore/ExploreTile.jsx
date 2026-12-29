/* =========================================================
   ExploreTile — one cell of the Explore mosaic.

   · A real <a href>: middle-click / ⌘-click open it in a new tab; a plain click goes through the router (so the grid
     can save its scroll offset first and be restored on Back).
   · The box is decided by the planner (column / row / span) and the grid's CSS — the image only has to fill it, so
     nothing moves when it arrives. The poster paints from ThumbHash / BlurHash / dominant colour first (OptimizedImage).
   · Stats and the type badge are drawn on a scrim, never on bare pixels (contrast on any photo). Hover AND
     keyboard focus show the same overlay (likes, comments, who posted it); touch devices keep the compact view count.
   · Square corners and tight gaps on phones, rounded tiles from 600 px. Geometry lives in styles/nibras/explore.css.
   · The featured tile of a video may play a muted preview, but only while ≥60% of it is on screen, only one preview
     at a time on the whole page, never under reduced motion or Data Saver, and never off-screen.
   ========================================================= */
import React from 'react'
import { clsx as cn } from 'clsx'   // plain join: tailwind-merge would read the theme's text sizes (text-footnote …) as colours and drop one
import { Icon } from '../../components/ui.jsx'
import OptimizedImage from '../../components/OptimizedImage.jsx'
import { useImpressionRef } from '../../lib/feedImpressions.js'
import { KIND, compact, clock, mayPreview, tileLabel } from '../../lib/exploreTiles.js'
import { posterBand, bandZoom } from '../../lib/posterBand.js'

/* One muted preview plays at a time across the whole page. */
let activePreview = null
function claimPreview(el) {
  if (activePreview && activePreview !== el) { try { activePreview.pause() } catch { /* gone */ } }
  activePreview = el
}
function releasePreview(el) { if (activePreview === el) activePreview = null }

const prefersReduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const saveData = () => typeof navigator !== 'undefined' && !!navigator.connection?.saveData

function Preview({ src, poster, zoom }) {
  const ref = React.useRef(null)
  React.useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && e.intersectionRatio >= 0.6) {
        claimPreview(el)
        el.play().catch(() => { /* autoplay refused: the poster stays */ })
      } else {
        el.pause(); releasePreview(el)
      }
    }, { threshold: [0, 0.6, 1] })
    io.observe(el)
    return () => { io.disconnect(); try { el.pause() } catch { /* gone */ } releasePreview(el) }
  }, [src])
  return (
    <video ref={ref} className="absolute inset-0 size-full object-cover" style={zoom > 1 ? { transform: `scale(${zoom})` } : undefined} src={src} poster={poster || undefined} muted loop playsInline preload="none"
      aria-hidden="true" tabIndex={-1} disablePictureInPicture/>
  )
}

/* A small mark on a scrim (top corners) and the resting stat at the bottom (hidden while the hover meta shows). */
const MARK = 'pointer-events-none absolute inline-flex items-center rounded-full bg-scrim text-primary-foreground'
const REST = 'pointer-events-none absolute bottom-2 inline-flex items-center gap-1 text-footnote font-bold tabular-nums text-primary-foreground transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0 [@media(hover:none)]:opacity-100 [&_.ico]:size-3'

const KIND_ICON = { [KIND.REEL]: 'reels', [KIND.VIDEO]: 'play', [KIND.ALBUM]: 'copy' }

function ExploreTileBase({ cell, index, t, onOpen, onNav, focusRef }) {
  const { tile, col, row, cols, rows, shape } = cell
  const label = tileLabel(tile, t)
  const impress = useImpressionRef(tile.id, index)
  const preview = shape === 'F' && mayPreview(tile, { reducedMotion: prefersReduced(), saveData: saveData() })
  const tileRef = React.useRef(null)
  const setRef = React.useCallback(node => {
    tileRef.current = node
    impress(node)
    if (focusRef) focusRef(node, index)
  }, [impress, focusRef, index])

  /* A reel poster that is a landscape picture between two blurred bands is enlarged until the picture fills the tile
     (lib/posterBand.js reads the poster's pixels; anything it is not sure about stays as it is). The `load` event does
     not bubble, so it is caught on the way down. */
  const [zoom, setZoom] = React.useState(1)
  const isVideoTile = !!tile.video
  React.useEffect(() => {
    const node = tileRef.current
    if (!node || !isVideoTile) return undefined
    const fit = (img) => {
      if (!img || img.tagName !== 'IMG' || !img.complete || !img.naturalWidth) return
      const box = node.getBoundingClientRect()
      setZoom(bandZoom(posterBand(img), { imgW: img.naturalWidth, imgH: img.naturalHeight, boxW: box.width, boxH: box.height }))
    }
    const onLoad = (e) => fit(e.target)
    node.addEventListener('load', onLoad, true)
    fit(node.querySelector('img'))
    return () => node.removeEventListener('load', onLoad, true)
  }, [isVideoTile, tile.image.url])

  const icon = KIND_ICON[tile.kind]
  const style = {
    gridColumn: `${col + 1} / span ${cols}`,
    gridRow: `${row + 1} / span ${rows}`,
    '--xg-dom': tile.image.dominantColor || undefined,
  }
  const focal = tile.image.focal
  const imgStyle = {
    position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover',
    objectPosition: focal ? `${Math.round(focal.x * 100)}% ${Math.round(focal.y * 100)}%` : undefined,
    transform: zoom > 1 ? `scale(${zoom})` : undefined,
  }

  const click = (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    onOpen(tile)
  }
  const key = (e) => {
    const d = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key]
    if (d) { e.preventDefault(); onNav(index, d) }
  }

  const who = tile.author.username ? `@${tile.author.username}` : tile.author.name
  return (
    <li className={`xg-cell xg-${shape}`} style={style}>
      <a ref={setRef} className="xg-tile group" href={tile.href} aria-label={label} data-xg-i={index} data-kind={tile.kind}
        onClick={click} onKeyDown={key}>
        {tile.image.url ? (
          <OptimizedImage
            media={{ url: tile.image.url, width: tile.image.width, height: tile.image.height, thumbhash: tile.image.thumbhash, blurhash: tile.image.blurhash, dominantColor: tile.image.dominantColor }}
            use={shape === 'F' ? 'large' : 'feed'} alt="" sizes={shape === 'F' ? '(max-width: 720px) 100vw, 480px' : '(max-width: 720px) 50vw, 240px'}
            style={imgStyle} draggable={false}/>
        ) : <span className="absolute inset-0 bg-primary" aria-hidden="true"/>}
        {preview && <Preview src={tile.videoUrl} poster={tile.image.url} zoom={zoom}/>}
        {/* Resting marks: the kind (reel / video / album) and, for a video, its views and length — each on a scrim. */}
        {(tile.video || tile.durationMs) && <span className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-linear-to-t from-scrim to-transparent" aria-hidden="true"/>}
        {icon && <span className={cn(MARK, 'end-2 top-2 size-7 justify-center [&_.ico]:size-3.5')} aria-hidden="true"><Icon name={icon}/></span>}
        {shape === 'F' && <span className={cn(MARK, 'start-2 top-2 h-7 px-3 text-footnote font-semibold')} aria-hidden="true">{t('explore.tile.featured')}</span>}
        {tile.video && tile.counts.views > 0 && (
          <span className={cn(REST, 'start-2')} aria-hidden="true"><Icon name="play"/>{compact(tile.counts.views)}</span>
        )}
        {tile.durationMs && shape !== 'S' ? <span className={cn(REST, 'end-2')} aria-hidden="true">{clock(tile.durationMs)}</span> : null}
        {/* Hover and keyboard focus show the same meta: who posted it, likes and comments. */}
        <span className="xg-stats pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-scrim p-3 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none [@media(hover:none)]:hidden" aria-hidden="true">
          <span className="flex items-center gap-4 text-base font-bold tabular-nums [&_.ico]:size-5">
            {!tile.likesHidden && <span className="inline-flex items-center gap-1.5"><Icon name="heart"/>{compact(tile.counts.likes)}</span>}
            <span className="inline-flex items-center gap-1.5"><Icon name="comment"/>{compact(tile.counts.comments)}</span>
          </span>
          {who && <span className="max-w-full truncate text-footnote font-semibold" dir="auto"><bdi>{who}</bdi></span>}
        </span>
      </a>
    </li>
  )
}

export const ExploreTile = React.memo(ExploreTileBase)
export default ExploreTile
