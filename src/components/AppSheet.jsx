/* =========================================================
   AppSheet — the ONE bottom sheet (Create-flow brief, Part A).

   Everything that slides up from the bottom uses this component; no feature builds its own. Specification and rules:
   docs/WEB_APPSHEET.md. Maths (detents, snapping, rubber-band, scroll handoff, depth stack): lib/sheetSnap.js (unit-tested).

     <AppSheet title="Layout options" detents={['half','full']} initialDetent="half"
               onClose={() => …} onResult={(v) => …} footer={<button>Done</button>}>
       …content…
     </AppSheet>

   Inside the content, `useAppSheet()` (from ./appSheetContext.js) gives { close(result), detent, setDetent(name) }.

   Behaviour in one breath: it is rendered in a PORTAL at the document root (z from the shared --z-* scale, no magic
   numbers); the handle is a real <button> that cycles detents; modal sheets trap focus, focus the title on open and put
   focus back on the opener; drag moves it between detents with a flick threshold; a downward drag scrolls the content
   first and only moves the sheet once the content is at the top; the on-screen keyboard lifts the footer and grows the
   sheet; at ≥ 840 px it is a centered panel; nesting is limited to 2; under reduced motion it only fades; Escape, the
   scrim, a swipe, the browser Back button and the visible Close button all dismiss it (unless dismissible is false).
   `pauseHost` freezes whatever plays under it (the story viewer) and resumes on the same frame (lib/sheetHost.js).
   ========================================================= */
import React from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './ui.jsx'
import { useModalFocus } from '../lib/useModalFocus.js'
import { useCreateText } from '../lib/createStrings.js'
import { acquireHostPause, pauseMedia } from '../lib/sheetHost.js'
import {
  computeDetents, cycleDetent, dragHeight, dragOwner, isPanelWidth, keyboardInset, keyboardDetent,
  normalizeDetents, snapTarget, visibleHeight, createSheetStack,
} from '../lib/sheetSnap.js'

import { SheetCtx } from './appSheetContext.js'

/* One stack for the whole app: nesting depth is limited to 2 (a third level is a design smell). */
const stack = createSheetStack()
let seq = 0
let lockCount = 0
const EMPTY_REF = { current: null }
const FOCUS_INITIAL = '[data-as-title]'

const prefersReducedMotion = () => {
  try {
    return document.documentElement.getAttribute('data-reduced-motion') === 'on' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  } catch { return false }
}

const isTextField = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)

/** Names only, never content: the Create analytics (lib/publish/service.js) listens; nothing happens without a listener. */
const sheetEvent = (type, detail) => { try { window.dispatchEvent(new CustomEvent('ika:sheet-event', { detail: { type, ...detail } })) } catch { /* no window */ } }

export function AppSheet({
  open = true,
  detents = ['fit'],
  initialDetent,
  modal = true,
  dismissible = true,
  handle = true,
  title,
  name = 'sheet',          // an analytics name (never user content)
  hideTitle = false,
  header,
  footer,
  onDetentChange,
  onClose,
  onResult,
  pauseHost = false,
  backClose = true,
  surface = 'solid',       // 'solid' (the app surface) | 'glass' (translucent Oxford-blue glass over whatever plays behind)
  className = '',
  children,
}) {
  const { t } = useCreateText()
  const names = React.useMemo(() => normalizeDetents(detents), [detents])
  const [id] = React.useState(() => `appsheet-${++seq}`)
  const titleId = `${id}-title`
  const [slot, setSlot] = React.useState(null)          // 'ok' once registered on the stack, null when refused (depth)
  const [detent, setDetentState] = React.useState(() => (initialDetent && names.includes(initialDetent)) ? initialDetent : names[0])
  const [closing, setClosing] = React.useState(false)
  const [vh, setVh] = React.useState(() => (typeof window === 'undefined' ? 800 : visibleHeight(window)))
  const [vw, setVw] = React.useState(() => (typeof window === 'undefined' ? 400 : window.innerWidth))
  const [kb, setKb] = React.useState(0)
  const [contentH, setContentH] = React.useState(0)
  const [dragH, setDragH] = React.useState(null)         // live height while dragging, null otherwise
  const [announce, setAnnounce] = React.useState('')
  const [depth, setDepth] = React.useState(1)

  const sheetRef = React.useRef(null)
  const bodyRef = React.useRef(null)
  const headRef = React.useRef(null)
  const footRef = React.useRef(null)
  const savedDetent = React.useRef(null)
  const dragState = React.useRef(null)
  const historyToken = React.useRef(null)
  const closeCalled = React.useRef(false)
  const detentRef = React.useRef(detent)
  const cbRef = React.useRef({})
  /* Latest props/state for handlers registered once (refs are written after commit, never during render). */
  React.useLayoutEffect(() => {
    detentRef.current = detent
    cbRef.current = { onClose, onResult, onDetentChange, dismissible, name }
  })

  const panel = isPanelWidth(vw)

  /* ---- nesting depth: refuse a third level ---- */
  React.useEffect(() => {
    if (!open) return undefined
    const ok = stack.open(id)
    if (!ok) {
      if (import.meta.env?.DEV) console.warn('[AppSheet] nesting depth 2 exceeded — replace the third sheet with a page.')
      setSlot(null)
      queueMicrotask(() => cbRef.current.onClose?.({ reason: 'depth' }))
      return undefined
    }
    setSlot('ok')
    sheetEvent('sheet_opened', { name: cbRef.current.name })
    setDepth(stack.depth())
    return () => stack.close(id)
  }, [open, id])

  /* ---- host pause: freeze what plays underneath, resume on the same frame ---- */
  React.useEffect(() => {
    if (!open || slot !== 'ok' || !pauseHost) return undefined
    const release = acquireHostPause()
    const host = document.querySelector('.reels-view, [data-pausable]')
    const resume = host ? pauseMedia(host) : () => {}
    return () => { release(); resume() }
  }, [open, slot, pauseHost])

  /* ---- viewport (visual viewport shrinks when the keyboard opens) ---- */
  React.useEffect(() => {
    if (!open || slot !== 'ok') return undefined
    const sync = () => {
      setVh(visibleHeight(window))
      setVw(window.innerWidth)
      setKb(keyboardInset(window))
    }
    sync()
    const vv = window.visualViewport
    window.addEventListener('resize', sync)
    window.addEventListener('orientationchange', sync)
    vv?.addEventListener('resize', sync)
    vv?.addEventListener('scroll', sync)
    return () => {
      window.removeEventListener('resize', sync)
      window.removeEventListener('orientationchange', sync)
      vv?.removeEventListener('resize', sync)
      vv?.removeEventListener('scroll', sync)
    }
  }, [open, slot])

  /* ---- natural content height (for `fit`) ---- */
  React.useEffect(() => {
    if (!open || slot !== 'ok') return undefined
    const measure = () => {
      const h = (headRef.current?.offsetHeight || 0) + (bodyRef.current?.scrollHeight || 0) + (footRef.current?.offsetHeight || 0)
      const grab = handle ? 28 : 0
      setContentH(h + grab)
    }
    measure()
    const RO = window.ResizeObserver
    if (!RO) return undefined
    const ro = new RO(measure)
    ;[headRef.current, bodyRef.current, footRef.current].filter(Boolean).forEach(n => ro.observe(n))
    const inner = bodyRef.current?.firstElementChild
    if (inner) ro.observe(inner)
    return () => ro.disconnect()
  }, [open, slot, handle, children, header, footer])

  const stops = React.useMemo(() => computeDetents({ viewportH: vh, contentH, detents: names }), [vh, contentH, names])
  const stopFor = React.useCallback((name) => stops.find(s => s.name === name) || stops[stops.length - 1], [stops])
  const currentStop = stopFor(detent)
  const restingH = currentStop?.px || 0

  const setDetent = React.useCallback((name, { announceIt = true } = {}) => {
    if (!names.includes(name) || name === detentRef.current) return
    setDetentState(name)
    sheetEvent('sheet_detent_changed', { name: cbRef.current.name, detent: name })
    cbRef.current.onDetentChange?.(name)
    if (announceIt) {
      const state = name === 'full' ? t('sheetFull') : name === 'half' ? t('sheetHalf') : t('sheetCollapsed')
      setAnnounce(t('sheetState', { title: title || '', state }))
    }
  }, [names, t, title])

  /* ---- closing (animates, then reports) ---- */
  const finishClose = React.useCallback((result, reason) => {
    if (closeCalled.current) return
    closeCalled.current = true
    sheetEvent('sheet_dismissed', { name: cbRef.current.name, method: reason })
    if (result !== undefined) cbRef.current.onResult?.(result)
    cbRef.current.onClose?.({ reason, result })
  }, [])

  const requestClose = React.useCallback((result, reason = 'close') => {
    if (closeCalled.current || closing) return
    setClosing(true)
    const delay = prefersReducedMotion() ? 120 : 220
    window.setTimeout(() => finishClose(result, reason), delay)
  }, [closing, finishClose])

  const dismiss = React.useCallback((reason) => {
    if (!cbRef.current.dismissible) return false
    requestClose(undefined, reason)
    return true
  }, [requestClose])

  /* ---- browser Back (the web's "Android back") closes the top sheet ---- */
  React.useEffect(() => {
    if (!open || slot !== 'ok' || !backClose) return undefined
    const token = `${id}:${Date.now()}`
    historyToken.current = token
    try { window.history.pushState({ ...(window.history.state || {}), __appSheet: token }, '') } catch { historyToken.current = null; return undefined }
    const onPop = () => {
      // Our entry is gone (Back was pressed): close this sheet, but only if it is the top one.
      if (window.history.state?.__appSheet === token) return
      if (historyToken.current !== token) return
      historyToken.current = null
      if (stack.isTop(id)) {
        if (cbRef.current.dismissible) requestClose(undefined, 'back')
        else { try { window.history.pushState({ ...(window.history.state || {}), __appSheet: token }, ''); historyToken.current = token } catch { /* ignore */ } }
      }
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      // A programmatic close leaves our entry on the stack: step back over it.
      if (historyToken.current === token && window.history.state?.__appSheet === token) {
        historyToken.current = null
        try { window.history.back() } catch { /* ignore */ }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, slot, backClose, id])

  /* ---- Escape: top sheet only, and the host (story viewer) must not also close ---- */
  React.useEffect(() => {
    if (!open || slot !== 'ok') return undefined
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (!stack.isTop(id)) return
      if (!modal && !sheetRef.current?.contains(document.activeElement)) return   // non-modal sheets only own Escape while focused
      if (dismiss('escape')) { e.preventDefault(); e.stopImmediatePropagation() }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, slot, id, modal, dismiss])

  /* ---- keyboard: a text field grows the sheet to its top stop; closing the keyboard restores the previous stop ---- */
  React.useEffect(() => {
    if (!open || slot !== 'ok') return undefined
    const onFocusIn = (e) => {
      if (!isTextField(e.target) || !sheetRef.current?.contains(e.target)) return
      // The keyboard opens a beat after focus; the viewport effect reports it. Pre-grow on touch devices only.
      if (!window.matchMedia?.('(pointer: coarse)').matches) return
      const next = keyboardDetent({ keyboardOpen: true, current: detentRef.current, saved: savedDetent.current, allowed: names })
      savedDetent.current = next.saved
      setDetent(next.detent, { announceIt: false })
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [open, slot, names, setDetent])

  const kbWasOpen = React.useRef(false)
  React.useEffect(() => {
    const isOpen = kb > 0
    if (isOpen && !kbWasOpen.current) {
      const next = keyboardDetent({ keyboardOpen: true, current: detentRef.current, saved: savedDetent.current, allowed: names })
      savedDetent.current = next.saved
      if (isTextField(document.activeElement) && sheetRef.current?.contains(document.activeElement)) setDetent(next.detent, { announceIt: false })
    } else if (!isOpen && kbWasOpen.current) {
      const next = keyboardDetent({ keyboardOpen: false, current: detentRef.current, saved: savedDetent.current, allowed: names })
      savedDetent.current = null
      setDetent(next.detent, { announceIt: false })
    }
    kbWasOpen.current = isOpen
  }, [kb, names, setDetent])

  /* ---- announce on open ---- */
  React.useEffect(() => {
    if (open && slot === 'ok' && title) setAnnounce(t('sheetOpened', { title }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, slot])

  /* ---- scroll lock for modal sheets, without the page jumping sideways (scrollbar-gutter in appsheet.css) ---- */
  React.useEffect(() => {
    if (!open || slot !== 'ok' || !modal) return undefined
    lockCount += 1
    document.documentElement.classList.add('as-scroll-lock')
    return () => {
      lockCount = Math.max(0, lockCount - 1)
      if (lockCount === 0) document.documentElement.classList.remove('as-scroll-lock')
    }
  }, [open, slot, modal])

  /* ---- focus: modal sheets trap focus, focus the title, return focus to the opener ---- */
  useModalFocus(modal && open && slot === 'ok' ? sheetRef : EMPTY_REF, FOCUS_INITIAL)

  /* ---- dragging (pointer events on the handle + header; touch events on the body for scroll handoff) ---- */
  const suppressClick = React.useRef(false)
  const startDrag = (clientY, kind, extra = {}) => {
    dragState.current = { startY: clientY, startH: restingH, lastY: clientY, lastT: performance.now(), v: 0, moved: false, kind, ...extra }
  }
  const moveDrag = (clientY) => {
    const d = dragState.current
    if (!d) return null
    const now = performance.now()
    const dt = Math.max(1, now - d.lastT)
    const inst = ((d.lastY - clientY) / dt) * 1000      // positive = moving up
    d.v = d.v * 0.6 + inst * 0.4
    d.lastY = clientY
    d.lastT = now
    const raw = d.startH + (d.startY - clientY)
    if (Math.abs(clientY - d.startY) > 4) d.moved = true
    setDragH(dragHeight(raw, stops))
    return raw
  }
  const endDrag = () => {
    const d = dragState.current
    dragState.current = null
    if (!d) { setDragH(null); return }
    const h = dragH ?? restingH
    setDragH(null)
    if (!d.moved) return
    suppressClick.current = true
    window.setTimeout(() => { suppressClick.current = false }, 60)
    const res = snapTarget({ height: h, velocity: d.v, stops, dismissible: cbRef.current.dismissible })
    if (res.action === 'dismiss') { requestClose(undefined, 'swipe'); return }
    const target = stops[res.index]
    if (target) setDetent(target.name)
  }

  const onGrabPointerDown = (e) => {
    if (panel || (e.pointerType === 'mouse' && e.button !== 0)) return
    if (e.target.closest?.('.as-close,a,input,textarea,select,[data-no-drag]')) return   // header controls keep their own click
    startDrag(e.clientY, 'grab', { el: e.currentTarget, pid: e.pointerId, captured: false })
  }
  const onGrabPointerMove = (e) => {
    const d = dragState.current
    if (d?.kind !== 'grab') return
    // Capture only once the finger/mouse really moves, so a plain tap stays a click on the handle button.
    if (!d.captured && Math.abs(e.clientY - d.startY) > 4) { d.captured = true; try { d.el.setPointerCapture?.(d.pid) } catch { /* ignore */ } }
    moveDrag(e.clientY)
  }
  const onGrabPointerUp = () => {
    const d = dragState.current
    if (d?.kind !== 'grab') return
    if (d.captured) { try { d.el.releasePointerCapture?.(d.pid) } catch { /* not captured */ } }
    endDrag()
  }

  /* Body: touch events so a downward drag can scroll the content first, then hand off to the sheet. Registered ONCE per
     open (the gesture's owner lives in a ref); the handlers read the freshest closures through `latest`. */
  const latest = React.useRef(null)
  React.useLayoutEffect(() => { latest.current = { stops, startDrag, moveDrag, endDrag } })
  React.useEffect(() => {
    const body = bodyRef.current
    if (!open || slot !== 'ok' || !body || panel) return undefined
    const g = { startY: 0, owner: null }
    const onStart = (e) => {
      if (e.touches.length !== 1) return
      g.startY = e.touches[0].clientY
      g.owner = null
    }
    const onMove = (e) => {
      if (e.touches.length !== 1) return
      const L = latest.current
      const y = e.touches[0].clientY
      const dy = y - g.startY                    // positive = finger moving down
      if (!g.owner) {
        if (Math.abs(dy) < 6) return
        const top = L.stops[L.stops.length - 1]
        const atTop = !top || L.stops.length === 1 || detentRef.current === top.name
        g.owner = dragOwner({ scrollTop: body.scrollTop, dy, atTopStop: atTop })
        if (g.owner === 'sheet') L.startDrag(g.startY, 'body')
      }
      if (g.owner === 'sheet' && dragState.current?.kind === 'body') {
        if (e.cancelable) e.preventDefault()
        L.moveDrag(y)
      }
    }
    const onEnd = () => { if (g.owner === 'sheet' && dragState.current?.kind === 'body') latest.current.endDrag(); g.owner = null }
    body.addEventListener('touchstart', onStart, { passive: true })
    body.addEventListener('touchmove', onMove, { passive: false })
    body.addEventListener('touchend', onEnd)
    body.addEventListener('touchcancel', onEnd)
    return () => {
      body.removeEventListener('touchstart', onStart)
      body.removeEventListener('touchmove', onMove)
      body.removeEventListener('touchend', onEnd)
      body.removeEventListener('touchcancel', onEnd)
    }
  }, [open, slot, panel])

  const ctx = React.useMemo(() => ({
    close: (result) => requestClose(result, 'result'),
    detent, setDetent, depth,
  }), [requestClose, detent, setDetent, depth])

  if (!open || slot === null || typeof document === 'undefined') return null
  if (slot !== 'ok') return null

  const height = panel ? undefined : (dragH ?? restingH)
  const glass = surface === 'glass'
  const classes = ['appsheet', panel ? 'is-panel' : 'is-sheet', glass ? 'is-glass' : '', footer ? 'has-foot' : '', closing ? 'is-closing' : '', dragH != null ? 'is-dragging' : '', className].filter(Boolean).join(' ')
  const layerStyle = { '--as-depth': depth, '--as-kb': `${kb}px` }
  const sheetStyle = height != null ? { height: `${height}px` } : undefined
  const canCycle = names.length > 1

  const node = (
    <div className={'appsheet-layer' + (modal ? ' is-modal' : ' is-nonmodal') + (glass ? ' is-glass' : '') + (closing ? ' is-closing' : '')} data-appsheet={id} style={layerStyle}
      /* A portal re-parents the DOM but React events still bubble to the React ancestor (a story stage that holds /
         taps). Everything that happens inside the sheet stays inside the sheet. */
      onPointerDown={e => e.stopPropagation()} onPointerUp={e => e.stopPropagation()} onClick={e => e.stopPropagation()}
      onTouchStart={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()} onKeyDown={e => { if (e.key !== 'Escape') e.stopPropagation() }}>
      {modal && <div className="appsheet-scrim" aria-hidden="true" onClick={() => dismiss('scrim')}/>}
      <div ref={sheetRef} className={classes} style={sheetStyle} role="dialog" aria-modal={modal ? 'true' : undefined} aria-labelledby={titleId}>
        {handle && !panel && (
          <div className="as-grab as-handle-zone" onPointerDown={onGrabPointerDown} onPointerMove={onGrabPointerMove} onPointerUp={onGrabPointerUp} onPointerCancel={onGrabPointerUp}>
            <button type="button" className="as-handle" disabled={!canCycle}
              aria-label={canCycle ? t('sheetHandle') : undefined} aria-hidden={canCycle ? undefined : 'true'} tabIndex={canCycle ? 0 : -1}
              title={canCycle ? t('sheetHandleHint') : undefined}
              onClick={() => { if (suppressClick.current) return; if (canCycle) setDetent(cycleDetent(detent, names)) }}>
              <span aria-hidden="true"/>
            </button>
          </div>
        )}
        <div ref={headRef} className="as-head as-grab" onPointerDown={onGrabPointerDown} onPointerMove={onGrabPointerMove} onPointerUp={onGrabPointerUp} onPointerCancel={onGrabPointerUp}>
          {dismissible && (
            <button type="button" className="as-close" aria-label={t('sheetClose')} title={t('sheetClose')} onClick={() => dismiss('close')}>
              <Icon name="close"/>
            </button>
          )}
          <h2 id={titleId} data-as-title tabIndex={-1} className={'as-title' + (hideTitle ? ' sr-only as-title-hidden' : '')}>{title}</h2>
          {header}
        </div>
        <div ref={bodyRef} className="as-body">
          <SheetCtx.Provider value={ctx}><div className="as-body-inner">{children}</div></SheetCtx.Provider>
        </div>
        {footer && <div ref={footRef} className="as-foot">{footer}</div>}
      </div>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announce}</div>
    </div>
  )
  return createPortal(node, document.body)
}

export default AppSheet
