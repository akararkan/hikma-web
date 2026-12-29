/* =========================================================
   MediaLayoutView — THE renderer of a post's media (create-flow brief §6).

   Used by BOTH the composer's layout preview and the real feed / post page, fed by the same pure function
   (lib/mediaLayout.js → resolveMediaLayout), so what the author previews is what followers see.

     <MediaLayoutView items={post.media} layout={post.layout} onOpen={(i, rect) => …}/>

   items   the adapter's media items ({ type, url, fullUrl, poster, width, height, aspectRatio, variants, thumbhash,
           blurhash, dominantColor, altText, fitMode, focal, durationMs, assetId, … })
   layout  { mode, frameMode } (the server's layout object, or the composer's draft)
   editable        composer only: a Fill picture can be dragged / nudged with the arrow keys, the cropped-out part is
                   shown dimmed → onFocalChange(index, {x,y})
   fixedWidth / viewportHeight   thumbnails of an option (layout sheet) use a fixed small container

   The frame's box is reserved from the data (width/height/aspect-ratio in CSS) before any byte arrives, so media never
   shifts the page. Nothing is cropped unless the author chose Fill; a Fit picture sits whole inside its frame with a
   soft blurred copy on the empty sides.
   ========================================================= */
import React from 'react'
import OptimizedImage from '../OptimizedImage.jsx'
import LayoutVideo from './LayoutVideo.jsx'
import { Icon } from '../ui.jsx'
import { resolveMediaLayout } from '../../lib/mediaLayout.js'
import { dragFocal, nudgeFocal, keyDelta, scrollLeftFor, indexFromScroll, panProgress, stepIndex } from '../../lib/mediaGeometry.js'
import { prefersReducedMotion, isRtlDocument } from '../../lib/mediaPrefs.js'
import { ml } from '../../lib/mediaLayoutStrings.js'

function useBox(ref, fixedWidth, fixedViewportHeight) {
  const [box, setBox] = React.useState({ w: fixedWidth || 600, vh: fixedViewportHeight || (typeof window !== 'undefined' ? window.innerHeight : 900) })
  React.useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const measure = () => {
      const w = fixedWidth || Math.round(el.getBoundingClientRect().width) || 600
      const vh = fixedViewportHeight || window.innerHeight || 900
      setBox(b => (b.w === w && b.vh === vh ? b : { w, vh }))
    }
    measure()
    if (fixedWidth) return undefined
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    window.addEventListener('resize', measure)
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure) }
  }, [ref, fixedWidth, fixedViewportHeight])
  return box
}

/* PERF: the first picture of the first feed card is usually the page's Largest Contentful Paint. It must not be
   lazy-loaded (the browser would only start it after layout) and should be fetched at high priority. The feed passes
   `priority` to exactly one MediaLayoutView; only its first item (never the blurred thumb backdrop) is eager. */
const PriorityCtx = React.createContext(null)

/* One picture, with the retry tap on a failed load (MediaDead stands where the image was). */
function Pic({ item, fit = 'cover', position, use = 'feed', className = '', style, alt }) {
  const first = React.useContext(PriorityCtx)
  const eager = !!first && use !== 'thumb' && (item === first || (!!item?.id && item.id === first.id))
  const [tries, setTries] = React.useState(0)
  const retry = (e) => {
    if (e.target.closest?.('.img-dead') && !e.target.closest('.mrn-link')) { e.stopPropagation(); setTries(n => n + 1) }
  }
  return (
    <span className="ml-pic" onClickCapture={retry}>
      <OptimizedImage
        key={tries}
        media={item}
        use={use}
        alt={alt ?? item.altText ?? ''}
        className={className}
        style={{ width: '100%', height: '100%', objectFit: fit, objectPosition: position ? `${position.x}% ${position.y}%` : undefined, display: 'block', ...style }}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : undefined}
        draggable={false}
      />
    </span>
  )
}

/* A crop window onto a picture: the picture is scaled so only `crop` (fractions of the source) fills the box. */
function CropPic({ item, crop, use = 'feed' }) {
  return (
    <span className="ml-crop">
      <span className="ml-crop-in" style={{
        width: `${100 / crop.w}%`, height: `${100 / crop.h}%`,
        left: `${(-crop.x / crop.w) * 100}%`, top: `${(-crop.y / crop.h) * 100}%`,
      }}>
        <Pic item={item} fit="fill" use={use}/>
      </span>
    </span>
  )
}

/* Fill in the composer: drag the picture to choose what stays; the cropped-out part is shown dimmed beyond the frame. */
function EditableFill({ item, cell, frameW, frameH, onFocalChange, index, ghost = true }) {
  const [drag, setDrag] = React.useState(null)
  const focal = cell.focal
  const frameRatio = frameW / frameH
  const src = cell.srcRatio || frameRatio
  const move = (f) => onFocalChange?.(index, f)
  return (
    <span
      className="ml-fill-edit"
      role="group"
      tabIndex={0}
      aria-label={ml('repositionLabel')}
      aria-description={ml('repositionHint')}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); setDrag({ x: e.clientX, y: e.clientY, focal }) }}
      onPointerMove={(e) => {
        if (!drag) return
        move(dragFocal(drag.focal, e.clientX - drag.x, e.clientY - drag.y, frameW, frameH, src, frameRatio))
      }}
      onPointerUp={() => setDrag(null)}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => {
        if (!e.key.startsWith('Arrow')) return
        e.preventDefault(); e.stopPropagation()
        move(nudgeFocal(focal, e.key, src, frameRatio))
      }}
    >
      {ghost && cell.crop && (
        <span className="ml-ghost" aria-hidden="true" style={{
          width: `${100 / cell.crop.w}%`, height: `${100 / cell.crop.h}%`,
          left: `${(-cell.crop.x / cell.crop.w) * 100}%`, top: `${(-cell.crop.y / cell.crop.h) * 100}%`,
        }}>
          <Pic item={item} fit="fill"/>
        </span>
      )}
      <span className="ml-clip"><Pic item={item} fit="cover" position={cell.objectPosition}/></span>
    </span>
  )
}

function PanRow({ item, cell, frameH, onOpen }) {
  const rowRef = React.useRef(null)
  const [pos, setPos] = React.useState(0)
  return (
    <span className="ml-pan-wrap">
      <span
        ref={rowRef}
        className="ml-pan"
        tabIndex={0}
        aria-label={ml('panHint')}
        onScroll={(e) => { const el = e.currentTarget; setPos(panProgress(el.scrollLeft, el.scrollWidth, el.clientWidth)) }}
        onClick={(e) => onOpen?.(e.currentTarget.getBoundingClientRect())}
      >
        <span className="ml-pan-in" style={{ width: cell.panWidth, height: frameH }}><Pic item={item} fit="cover"/></span>
      </span>
      <span className="ml-panbar" role="progressbar" aria-label={ml('panPosition', { n: Math.round(pos * 100) })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pos * 100)}>
        <i style={{ width: `${Math.max(8, 100 / Math.max(1.2, cell.panWidth / Math.max(1, frameH * 1.91)))}%`, insetInlineStart: `${pos * (100 - Math.max(8, 100 / Math.max(1.2, cell.panWidth / Math.max(1, frameH * 1.91))))}%` }}/>
      </span>
    </span>
  )
}

/* One cell of whichever mode. */
function Cell({ item, cell, index, total, frame, onOpen, active, editable, onFocalChange, thumb, inGrid, onShareAsReel }) {
  const open = (rect) => onOpen?.(cell.splitCount ? 0 : index, rect)
  const isVideo = cell.kind === 'VIDEO'
  let body
  if (isVideo && !inGrid && !thumb) {
    body = (
      <LayoutVideo
        media={item}
        fit={cell.treatment === 'FILL' ? 'cover' : cell.treatment === 'ORIGINAL' ? 'cover' : 'contain'}
        active={active}
        expandOnTap={cell.srcRatio && cell.srcRatio < 0.75}
        onOpen={open}
        onShareAsReel={onShareAsReel}
      />
    )
  } else {
    const picItem = isVideo ? { ...item, url: item.poster || item.url, variants: null, type: 'IMAGE' } : item
    switch (cell.treatment) {
      case 'FIT':
        body = (
          <span className="ml-fit">
            <span className="ml-backdrop" aria-hidden="true"><Pic item={picItem} use="thumb" alt="" fit="cover"/></span>
            <span className="ml-fit-pic"><Pic item={picItem} fit="contain"/></span>
          </span>
        )
        break
      case 'FILL':
        /* Fill is draggable in the composer — in a grid too: each cell is its own small frame, and the focal point it
           stores is what the server keeps per item. (No dimmed ghost in a grid: it would spill over the neighbours.) */
        body = editable
          ? <EditableFill item={picItem} cell={cell} index={index} onFocalChange={onFocalChange} ghost={!inGrid}
              frameW={inGrid ? frame.w * cell.rect.w : frame.w} frameH={inGrid ? frame.h * cell.rect.h : frame.h}/>
          : <Pic item={picItem} fit="cover" position={cell.objectPosition}/>
        break
      case 'EXPAND':
        /* The server's Expand: the WHOLE picture, shortened to the maximum frame height (never cropped, never stretched),
           with a soft fade and "See full image" when it was shortened. */
        body = (
          <span className="ml-expand">
            <span className="ml-backdrop" aria-hidden="true"><Pic item={picItem} use="thumb" alt="" fit="cover"/></span>
            <span className="ml-fit-pic"><Pic item={picItem} fit="contain"/></span>
            {cell.truncated && <><span className="ml-fade" aria-hidden="true"/><span className="ml-seefull">{ml('seeFull')}</span></>}
          </span>
        )
        break
      case 'PAN':
        body = <PanRow item={picItem} cell={cell} frameH={frame.h} onOpen={open}/>
        break
      case 'SPLIT':
        body = <CropPic item={picItem} crop={cell.crop} use="large"/>
        break
      default:
        body = <Pic item={picItem} fit="cover"/>
    }
    if (isVideo) body = <>{body}<span className="ml-vplay" aria-hidden="true"><Icon name="play"/></span></>
  }

  const interactive = !thumb && !(isVideo && !inGrid) && cell.treatment !== 'PAN' && !(editable && cell.treatment === 'FILL')
  const label = [item.altText || (isVideo ? ml('play') : ''), total > 1 ? ml('slideLabel', { n: index + 1, total }) : ''].filter(Boolean).join(' — ')
  const style = inGrid
    ? { left: `${cell.rect.x * 100}%`, top: `${cell.rect.y * 100}%`, width: `${cell.rect.w * 100}%`, height: `${cell.rect.h * 100}%` }
    : undefined
  return (
    <div className={'ml-cell ml-t-' + cell.treatment.toLowerCase() + (inGrid ? ' is-grid' : '') + (cell.tooSmall && editable ? ' is-small' : '')} style={style}
      data-index={index} {...(!inGrid && total > 1 ? { role: 'group', 'aria-roledescription': 'slide', 'aria-label': ml('slideLabel', { n: index + 1, total }) } : {})}>
      {interactive
        ? <button type="button" className="ml-hit" aria-label={label || ml('openItem', { n: index + 1 })} onClick={(e) => open(e.currentTarget.getBoundingClientRect())}>{body}</button>
        : body}
      {cell.overflowCount > 0 && <span className="ml-more" aria-hidden="true">{ml('moreItems', { count: cell.overflowCount })}</span>}
      {cell.tooSmall && editable && <span className="ml-warn" role="note">{ml('tooSmall')}</span>}
    </div>
  )
}

export default function MediaLayoutView({
  items, layout, onOpen, editable = false, onFocalChange, fixedWidth, viewportHeight, thumb = false,
  enableSplit = false, className = '', onShareAsReel, label, priority = false,
}) {
  const rootRef = React.useRef(null)
  const box = useBox(rootRef, fixedWidth, viewportHeight)
  const rtl = isRtlDocument()
  const out = React.useMemo(
    () => resolveMediaLayout(items, { mode: layout?.mode, frameMode: layout?.frameMode, arrangement: layout?.arrangement, viewportHeight: box.vh, enableSplit, rtl }, box.w),
    [items, layout?.mode, layout?.frameMode, layout?.arrangement, box.vh, box.w, enableSplit, rtl],
  )
  const scroller = React.useRef(null)
  const [cur, setCur] = React.useState(0)
  const slides = out.cells.length
  const carousel = out.mode === 'CAROUSEL' || (out.mode === 'SINGLE' && out.treatment === 'SPLIT')
  const grid = out.mode === 'GRID' || out.mode === 'MOSAIC'

  const goTo = React.useCallback((i) => {
    const el = scroller.current
    const n = stepIndex(i, 0, slides)
    setCur(n)
    if (el) el.scrollTo({ left: scrollLeftFor(n, el.clientWidth, rtl), behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }, [slides, rtl])

  const onScroll = (e) => {
    const el = e.currentTarget
    const i = indexFromScroll(el.scrollLeft, el.clientWidth, slides)
    setCur(c => (c === i ? c : i))
  }
  const onKey = (e) => {
    const d = keyDelta(e.key, rtl)
    if (!d || !carousel || slides < 2) return
    e.preventDefault()
    goTo(cur + d)
  }

  if (!out.cells.length) return null
  const frame = { w: out.frameWidth, h: out.frameHeight }
  const src = (c) => items[c.itemIndex ?? c.index]
  const cells = out.cells.map((c, i) => (
    <Cell
      key={i} item={src(c)} cell={c} index={i} total={slides} frame={frame} onOpen={onOpen}
      active={!carousel || i === cur} editable={editable} onFocalChange={onFocalChange} thumb={thumb} inGrid={grid} onShareAsReel={onShareAsReel}
    />
  ))

  return (
    <PriorityCtx.Provider value={priority ? (items[0] || null) : null}>
    <div
      ref={rootRef}
      className={'ml-view ml-m-' + out.mode.toLowerCase() + (thumb ? ' is-thumb' : '') + (editable ? ' is-editing' : '') + (className ? ' ' + className : '')}
      data-treatment={out.treatment}
    >
      <div
        className="ml-frame"
        style={{ maxWidth: out.frameWidth, aspectRatio: `${out.frameWidth} / ${out.frameHeight}` }}
        {...(carousel && slides > 1 ? {
          role: 'group', 'aria-roledescription': 'carousel', 'aria-label': label || ml('carouselLabel', { total: out.itemCount || slides }),
          tabIndex: 0, onKeyDown: onKey,
        } : {})}
      >
        {carousel ? (
          <div ref={scroller} className="ml-track" onScroll={onScroll}>{cells}</div>
        ) : cells}
        {carousel && slides > 1 && !thumb && (
          <>
            <button type="button" className="ml-nav ml-prev" onClick={() => goTo(cur - 1)} aria-label={ml('previousItem')} disabled={cur === 0}><Icon name={rtl ? 'chevright' : 'chevleft'}/></button>
            <button type="button" className="ml-nav ml-next" onClick={() => goTo(cur + 1)} aria-label={ml('nextItem')} disabled={cur === slides - 1}><Icon name={rtl ? 'chevleft' : 'chevright'}/></button>
            <span className="ml-counter" aria-live="polite">{ml('itemCounter', { n: cur + 1, total: slides })}</span>
          </>
        )}
      </div>
      {carousel && slides > 1 && !thumb && (
        <div className="ml-dots" role="tablist" aria-label={ml('carouselLabel', { total: slides })}>
          {out.cells.map((_, i) => (
            <button key={i} type="button" role="tab" className={'ml-dot' + (i === cur ? ' is-on' : '')} aria-selected={i === cur}
              aria-label={ml('slideLabel', { n: i + 1, total: slides })} onClick={() => goTo(i)}><i/></button>
          ))}
        </div>
      )}
    </div>
    </PriorityCtx.Provider>
  )
}
