/* =========================================================
   MediaViewer — the full-screen viewer (create-flow brief §6.7).

     <MediaViewer items={[{ type, url, fullUrl, poster, width, height, altText, … }]} index={i} originRect={rect}
                  onClose={…} allowDownload={false}/>

   · always the TRUE shape, centred, with safe-area padding (contain — never cropped, never stretched, never upscaled
     past what the picture is);
   · zoom up to 4× (wheel, pinch, double-click / double-tap, + − keys), drag to pan while zoomed, the pan can never show
     an empty edge (lib/mediaGeometry.js clampPan);
   · swipe or arrow keys between items — the arrow that means "next" follows the reading direction; swipe down at zoom 1
     (or the Close button, Esc) dismisses; a click toggles the controls;
   · a labelled Alt-text control, Download only when the owner allows it, full controls on a video;
   · opens with a transition from the card (skipped under reduced motion);
   · a portal at the document root on the shared z-scale; the focus is trapped, then handed back to the opener;
   · memory: at most THREE decoded full-size images exist at a time — the current one and its two neighbours.
   ========================================================= */
import React from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../ui.jsx'
import MediaDead from '../MediaDead.jsx'
import { PlayableVideo } from '../PlayableVideo.jsx'
import { useModalFocus } from '../../lib/useModalFocus.js'
import {
  ratioOf, clampZoom, clampPan, viewerContentSize, zoomAround, stepIndex, keyDelta, decodedWindow,
} from '../../lib/mediaGeometry.js'
import { prefersReducedMotion, isRtlDocument } from '../../lib/mediaPrefs.js'
import { ml } from '../../lib/mediaLayoutStrings.js'

const urlOf = (it) => it?.fullUrl || it?.url || ''

export default function MediaViewer({ items, index = 0, originRect = null, onClose, allowDownload = false, label }) {
  const rootRef = React.useRef(null)
  const stageRef = React.useRef(null)
  const imgRef = React.useRef(null)
  useModalFocus(rootRef, '.mv-close')
  const rtl = isRtlDocument()
  const list = React.useMemo(() => (items || []).filter(it => it && (it.url || it.fullUrl)), [items])
  const [i, setI] = React.useState(() => Math.min(Math.max(0, index), Math.max(0, list.length - 1)))
  const [view, setView] = React.useState({ zoom: 1, pan: { x: 0, y: 0 } })
  const [chrome, setChrome] = React.useState(true)
  const [altOpen, setAltOpen] = React.useState(false)
  const [dead, setDead] = React.useState(() => new Set())
  const [nat, setNat] = React.useState({})              // natural sizes learned on load, by index
  const [dragging, setDragging] = React.useState(false)
  const pts = React.useRef(new Map())
  const gest = React.useRef(null)
  const moved = React.useRef(false)
  const clickTimer = React.useRef(null)
  const item = list[i]
  const isVideo = item?.type === 'VIDEO'

  const stageSize = () => {
    const r = stageRef.current?.getBoundingClientRect()
    return { w: Math.max(1, (r?.width || window.innerWidth) - 24), h: Math.max(1, (r?.height || window.innerHeight) - 24) }
  }
  const content = () => {
    const s = stageSize()
    const n = nat[i]
    const r = (n && n.w && n.h) ? n.w / n.h : ratioOf(item)
    return { view: s, size: viewerContentSize(r, s.w, s.h) }
  }

  const go = React.useCallback((delta) => {
    setI(cur => stepIndex(cur, delta, list.length))
    setView({ zoom: 1, pan: { x: 0, y: 0 } })
    setAltOpen(false)
  }, [list.length])

  /* page scroll is locked behind the viewer for its whole life */
  React.useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  /* the transition from the card (a FLIP: start at the card's box, settle at the picture's box) */
  React.useLayoutEffect(() => {
    const el = imgRef.current
    if (!el || !originRect || prefersReducedMotion() || typeof el.animate !== 'function') return
    const to = el.getBoundingClientRect()
    if (!to.width || !originRect.width) return
    const dx = originRect.left + originRect.width / 2 - (to.left + to.width / 2)
    const dy = originRect.top + originRect.height / 2 - (to.top + to.height / 2)
    const sx = originRect.width / to.width, sy = originRect.height / to.height
    el.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.6 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2,.7,.2,1)' })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once, for the first picture only
  }, [])

  const apply = (next) => {
    const c = content()
    setView({ zoom: next.zoom, pan: clampPan(next.pan, next.zoom, c.size, c.view) })
  }
  const zoomTo = (z, pointer) => {
    const c = content()
    const p = pointer || { x: 0, y: 0 }
    setView(v => zoomAround(v, z, p, c.size, c.view))
  }
  const fromClient = (e) => {
    const r = stageRef.current?.getBoundingClientRect()
    return r ? { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) } : { x: 0, y: 0 }
  }

  /* wheel zoom needs a non-passive listener */
  React.useEffect(() => {
    const el = stageRef.current
    if (!el) return undefined
    const onWheel = (e) => {
      if (isVideo) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const pointer = { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) }
      setView(v => {
        const c = { view: { w: Math.max(1, r.width - 24), h: Math.max(1, r.height - 24) } }
        const n = nat[i]
        const ratio = n && n.w && n.h ? n.w / n.h : ratioOf(list[i])
        c.size = viewerContentSize(ratio, c.view.w, c.view.h)
        return zoomAround(v, v.zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2), pointer, c.size, c.view)
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [isVideo, nat, i, list])

  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose?.(); return }
    const d = keyDelta(e.key, rtl)
    if (d && view.zoom === 1) { e.preventDefault(); go(d); return }
    if (view.zoom > 1 && e.key.startsWith('Arrow')) {
      e.preventDefault()
      const step = 48
      apply({ zoom: view.zoom, pan: { x: view.pan.x + (e.key === 'ArrowLeft' ? step : e.key === 'ArrowRight' ? -step : 0), y: view.pan.y + (e.key === 'ArrowUp' ? step : e.key === 'ArrowDown' ? -step : 0) } })
    } else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomTo(view.zoom * 1.4) }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomTo(view.zoom / 1.4) }
    else if (e.key === '0') { e.preventDefault(); setView({ zoom: 1, pan: { x: 0, y: 0 } }) }
  }
  /* Escape must reach us even from deep inside a stacked panel (the chat details sheet closes on a bubbling Escape). */
  React.useEffect(() => {
    const fn = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose?.() } }
    window.addEventListener('keydown', fn, true)
    return () => window.removeEventListener('keydown', fn, true)
  }, [onClose])

  const onPointerDown = (e) => {
    if (isVideo || e.target.closest?.('.mv-chrome')) return
    moved.current = false
    stageRef.current?.setPointerCapture?.(e.pointerId)
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()]
      gest.current = { mode: 'pinch', startDist: Math.hypot(a.x - b.x, a.y - b.y) || 1, startZoom: view.zoom }
    } else {
      gest.current = { mode: view.zoom > 1 ? 'pan' : 'swipe', sx: e.clientX, sy: e.clientY, pan: view.pan }
      setDragging(view.zoom > 1)
    }
  }
  const onPointerMove = (e) => {
    const g = gest.current
    if (!g || !pts.current.has(e.pointerId)) return
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (g.mode === 'pinch' && pts.current.size >= 2) {
      const [a, b] = [...pts.current.values()]
      const dist = Math.hypot(a.x - b.x, a.y - b.y)
      moved.current = true
      zoomTo(clampZoom(g.startZoom * (dist / g.startDist)), fromClient({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }))
    } else if (g.mode === 'pan') {
      const dx = e.clientX - g.sx, dy = e.clientY - g.sy
      if (Math.abs(dx) + Math.abs(dy) > 3) moved.current = true
      apply({ zoom: view.zoom, pan: { x: g.pan.x + dx, y: g.pan.y + dy } })
    } else if (g.mode === 'swipe') {
      if (Math.abs(e.clientX - g.sx) + Math.abs(e.clientY - g.sy) > 6) moved.current = true
    }
  }
  const onPointerUp = (e) => {
    const g = gest.current
    pts.current.delete(e.pointerId)
    setDragging(false)
    if (!g) return
    if (g.mode === 'swipe' && pts.current.size === 0) {
      const dx = e.clientX - g.sx, dy = e.clientY - g.sy
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) go((dx < 0 ? 1 : -1) * (rtl ? -1 : 1))
      else if (dy > 90 && Math.abs(dy) > Math.abs(dx)) onClose?.()
    }
    if (pts.current.size === 0) gest.current = null
  }
  /* click toggles the controls — after a short wait so a double-click (zoom) does not flicker them */
  const onClick = (e) => {
    if (moved.current || e.target.closest?.('.mv-chrome') || isVideo) { moved.current = false; return }
    if (e.target === stageRef.current || e.target.closest?.('.mv-img')) {
      clearTimeout(clickTimer.current)
      clickTimer.current = setTimeout(() => setChrome(c => !c), 230)
    }
  }
  React.useEffect(() => () => clearTimeout(clickTimer.current), [])
  const onDouble = (e) => {
    if (isVideo) return
    clearTimeout(clickTimer.current)
    if (view.zoom > 1) setView({ zoom: 1, pan: { x: 0, y: 0 } }); else zoomTo(2.2, fromClient(e))
  }

  if (!item) return null
  const url = urlOf(item)
  const win = decodedWindow(i, list.length)
  const total = list.length

  return createPortal(
    <div
      ref={rootRef}
      className={'mv' + (chrome ? '' : ' hide-chrome')}
      role="dialog"
      aria-modal="true"
      aria-label={label || ml('viewerLabel')}
      tabIndex={-1}
      onKeyDown={onKey}
    >
      <div
        ref={stageRef}
        className="mv-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={onClick}
        onDoubleClick={onDouble}
      >
        {isVideo ? (
          <div className="mv-video">
            <PlayableVideo src={item.url} poster={item.poster} controls autoPlay fit="contain" captionsFor={item.assetId || null} style={{ borderRadius: 0 }}/>
          </div>
        ) : dead.has(i) ? (
          <MediaDead src={url} label={ml('imageFailed')}/>
        ) : (
          <img
            key={i}
            ref={imgRef}
            src={url}
            alt={item.altText || ''}
            draggable={false}
            className={'mv-img' + (view.zoom > 1 ? ' is-zoomed' : '') + (dragging ? ' is-dragging' : '')}
            style={{ transform: `translate(${view.pan.x}px, ${view.pan.y}px) scale(${view.zoom})` }}
            onLoad={(e) => { const t = e.currentTarget; setNat(n => ({ ...n, [i]: { w: t.naturalWidth, h: t.naturalHeight } })) }}
            onError={() => setDead(prev => new Set(prev).add(i))}
          />
        )}
        {/* The neighbours are decoded ahead of time — but never more than three pictures exist at once. */}
        {win.filter(k => k !== i && list[k].type !== 'VIDEO').map(k => (
          <img key={k} className="mv-pre" src={urlOf(list[k])} alt="" aria-hidden="true" decoding="async"/>
        ))}
      </div>

      <div className="mv-chrome">
        <div className="mv-top">
          {!isVideo && view.zoom === 1 && <button type="button" className="mv-btn" onClick={() => zoomTo(2.2)} aria-label={ml('zoomIn')}><Icon name="plus"/></button>}
          {!isVideo && view.zoom > 1 && <button type="button" className="mv-btn" onClick={() => setView({ zoom: 1, pan: { x: 0, y: 0 } })} aria-label={ml('resetZoom')}><Icon name="collapse"/></button>}
          <button type="button" className="mv-btn" onClick={() => setAltOpen(a => !a)} aria-pressed={altOpen} aria-label={ml('showAlt')}><Icon name="info"/></button>
          {allowDownload && url && <a className="mv-btn" href={url} download aria-label={ml('download')}><Icon name="download"/></a>}
          <button type="button" className="mv-btn mv-close" onClick={() => onClose?.()} aria-label={ml('close')}><Icon name="close"/></button>
        </div>
        {total > 1 && (
          <>
            <button type="button" className="mv-btn mv-nav mv-prev" onClick={() => go(-1)} disabled={i === 0} aria-label={ml('previousItem')}><Icon name={rtl ? 'chevright' : 'chevleft'}/></button>
            <button type="button" className="mv-btn mv-nav mv-next" onClick={() => go(1)} disabled={i === total - 1} aria-label={ml('nextItem')}><Icon name={rtl ? 'chevleft' : 'chevright'}/></button>
            <div className="mv-count" aria-live="polite">{ml('itemCounter', { n: i + 1, total })}</div>
          </>
        )}
        {altOpen && <div className="mv-alt" role="note" dir="auto"><strong>{ml('altTextTitle')}: </strong>{item.altText || ml('noAlt')}</div>}
      </div>
    </div>,
    document.body,
  )
}
