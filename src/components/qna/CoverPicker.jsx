/* =========================================================
   CoverPicker — the optional cover image of a question.

   Pick (file input · drag-and-drop · paste) → crop to 16:9 (drag to reposition, slider / keys to zoom) → the parent gets a
   ready JPEG File. The preview canvas is drawn with the SAME crop rectangle the output uses (src/lib/qnaView.js cropRect),
   so what the author sees is exactly what the card shows. Nothing is uploaded here: the parent uploads the File when the
   question is submitted (api.media.upload → coverMediaId), so abandoning the composer leaves nothing behind.

   onChange({ file, removed }):
     file     a cropped 16:9 JPEG File, or null
     removed  true when an existing server cover was cleared (edit mode)
   ========================================================= */
import React from 'react'
import { Icon, MediaImage } from '../ui.jsx'
import { useQnaText } from '../../lib/qnaStrings.js'
import { isHeicFile, convertHeicToJpeg, HEIC_UNSUPPORTED_MESSAGE } from '../../lib/heic.js'
import {
  COVER_RATIO, COVER_MAX_ZOOM, cropRect, outputSize, panOffsets, clampZoom, coverTooSmall,
} from '../../lib/qnaView.js'

const MAX_SOURCE_BYTES = 25 * 1024 * 1024
const ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif'
const KEY_STEP = 0.04

function decode(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')) }
    img.src = url
  })
}

export function CoverPicker({ existing: existingIn = null, disabled = false, onChange, label: labelIn, hint: hintIn }) {
  const { t } = useQnaText()
  const label = labelIn ?? t('cp.label'), hint = hintIn ?? t('cp.hint')
  const existing = existingIn?.url ? existingIn : null            // a pending / rejected cover has no url to preview
  const [img, setImg] = React.useState(null)            // decoded HTMLImageElement of the CHOSEN file
  const [zoom, setZoom] = React.useState(1)
  const [pos, setPos] = React.useState({ ox: 0.5, oy: 0.5 })
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [over, setOver] = React.useState(false)
  const [removed, setRemoved] = React.useState(false)
  const [frameW, setFrameW] = React.useState(0)
  const canvasRef = React.useRef(null)
  const frameRef = React.useRef(null)
  const inputRef = React.useRef(null)
  const drag = React.useRef(null)
  const timer = React.useRef(0)
  const onChangeRef = React.useRef(onChange)
  React.useEffect(() => { onChangeRef.current = onChange })

  /* ---- measure the frame so the preview canvas is crisp and drag maths uses real pixels ---- */
  React.useEffect(() => {
    const el = frameRef.current
    if (!el) return undefined
    const measure = () => setFrameW(Math.round(el.getBoundingClientRect().width))
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [img])

  /* ---- draw the preview ---- */
  React.useEffect(() => {
    const c = canvasRef.current
    if (!c || !img || !frameW) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.round(frameW * dpr), h = Math.round(frameW / COVER_RATIO * dpr)
    if (c.width !== w) c.width = w
    if (c.height !== h) c.height = h
    const r = cropRect({ natW: img.naturalWidth, natH: img.naturalHeight, zoom, ox: pos.ox, oy: pos.oy })
    const ctx = c.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, w, h)
  }, [img, zoom, pos, frameW])

  /* ---- produce the output File (debounced; the preview stays instant) ---- */
  React.useEffect(() => {
    if (!img) return undefined
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const r = cropRect({ natW: img.naturalWidth, natH: img.naturalHeight, zoom, ox: pos.ox, oy: pos.oy })
      const { width, height } = outputSize(r)
      const out = document.createElement('canvas')
      out.width = width; out.height = height
      const ctx = out.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, 0, 0, width, height)
      out.toBlob(blob => {
        if (!blob) return
        onChangeRef.current?.({ file: new File([blob], 'cover.jpg', { type: 'image/jpeg' }), removed })
      }, 'image/jpeg', 0.9)
    }, 140)
    return () => clearTimeout(timer.current)
  }, [img, zoom, pos, removed])

  const take = React.useCallback(async (fileIn) => {
    if (!fileIn) return
    setError('')
    if (!/^image\//.test(fileIn.type) && !isHeicFile(fileIn)) { setError(t('cp.err.not_image')); return }
    if (fileIn.size > MAX_SOURCE_BYTES) { setError(t('cp.err.too_big')); return }
    setBusy(true)
    try {
      let f = fileIn
      if (isHeicFile(f)) {
        try { f = await convertHeicToJpeg(f) } catch { setError(HEIC_UNSUPPORTED_MESSAGE); return }
      }
      const decoded = await decode(f)
      setImg(decoded); setZoom(1); setPos({ ox: 0.5, oy: 0.5 }); setRemoved(false)
      if (coverTooSmall(decoded.naturalWidth, decoded.naturalHeight)) setError(t('cp.err.small'))
    } catch { setError(t('cp.err.unreadable')) }
    finally { setBusy(false) }
  }, [t])

  const clear = () => {
    clearTimeout(timer.current)
    setImg(null); setError('')
    const hadExisting = !!existing
    setRemoved(hadExisting)
    onChangeRef.current?.({ file: null, removed: hadExisting })
  }
  const restoreExisting = () => { setRemoved(false); onChangeRef.current?.({ file: null, removed: false }) }

  const onDrop = (e) => {
    e.preventDefault(); setOver(false)
    if (disabled) return
    const f = [...(e.dataTransfer?.files || [])].find(x => /^image\//.test(x.type) || isHeicFile(x))
    if (f) take(f)
  }
  const onPaste = (e) => {
    if (disabled) return
    const f = [...(e.clipboardData?.files || [])].find(x => /^image\//.test(x.type))
    if (f) { e.preventDefault(); take(f) }
  }

  /* ---- pan with pointer / keyboard ---- */
  const onPointerDown = (e) => {
    if (!img || disabled) return
    drag.current = { x: e.clientX, y: e.clientY, pos }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = (e) => {
    const d = drag.current
    if (!d || !img) return
    const frameH = frameW / COVER_RATIO
    setPos(panOffsets({ ...d.pos, dx: e.clientX - d.x, dy: e.clientY - d.y, natW: img.naturalWidth, natH: img.naturalHeight, zoom, frameW, frameH }))
  }
  const onPointerUp = () => { drag.current = null }
  const onKey = (e) => {
    if (!img || disabled) return
    const k = e.key
    const dxy = k === 'ArrowLeft' ? [-KEY_STEP, 0] : k === 'ArrowRight' ? [KEY_STEP, 0] : k === 'ArrowUp' ? [0, -KEY_STEP] : k === 'ArrowDown' ? [0, KEY_STEP] : null
    if (dxy) { e.preventDefault(); setPos(p => ({ ox: Math.min(1, Math.max(0, p.ox + dxy[0])), oy: Math.min(1, Math.max(0, p.oy + dxy[1])) })) }
    else if (k === '+' || k === '=') { e.preventDefault(); setZoom(z => clampZoom(z + 0.1)) }
    else if (k === '-' || k === '_') { e.preventDefault(); setZoom(z => clampZoom(z - 0.1)) }
  }

  const showExisting = !img && existing && !removed

  return (
    <div className="qcp" data-state={img ? 'crop' : showExisting ? 'existing' : 'empty'} onPaste={onPaste}>
      <div className="qcp-head"><b>{label}</b><span className="muted text-xs">{hint}</span></div>

      {img && (
        <>
          <div ref={frameRef} className="qcp-frame" tabIndex={0} role="group" aria-label={t('cp.preview_label')}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={onKey}>
            <canvas ref={canvasRef} className="qcp-canvas" aria-hidden="true"/>
            <span className="qcp-grip" aria-hidden="true"><Icon name="expand" className="xs"/>{t('cp.grip')}</span>
          </div>
          <div className="qcp-tools">
            <label className="qcp-zoom"><span className="muted text-xs">{t('cp.zoom')}</span>
              <input type="range" min="1" max={COVER_MAX_ZOOM} step="0.05" value={zoom} disabled={disabled} aria-label={t('cp.zoom')} onChange={e => setZoom(clampZoom(parseFloat(e.target.value)))}/>
            </label>
            <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => inputRef.current?.click()}><Icon name="image" className="xs"/>{t('cp.replace')}</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={disabled} onClick={clear}><Icon name="close" className="xs"/>{t('cp.remove')}</button>
          </div>
        </>
      )}

      {showExisting && (
        <>
          <div className="qcp-frame qcp-existing"><MediaImage src={existing.url} alt={existing.alt || ''} style={{ width: '100%', height: '100%', objectFit: 'cover' }}/></div>
          <div className="qcp-tools">
            <button type="button" className="btn btn-secondary btn-sm" disabled={disabled} onClick={() => inputRef.current?.click()}><Icon name="image" className="xs"/>{t('cp.change')}</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={disabled} onClick={clear}><Icon name="close" className="xs"/>{t('cp.remove')}</button>
          </div>
        </>
      )}

      {!img && !showExisting && (
        <button type="button" className={'qcp-drop' + (over ? ' over' : '')} disabled={disabled || busy}
          aria-label={t('cp.drop_label')}
          onClick={() => inputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); if (!disabled) setOver(true) }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
          <span className="qcp-drop-ic"><Icon name="image" className="lg"/></span>
          <span className="qcp-drop-t">{busy ? t('cp.preparing') : removed ? t('cp.add_new') : t('cp.add')}</span>
          <span className="qcp-drop-s">{t('cp.drop_sub')}</span>
        </button>
      )}
      {removed && existing && !img && (
        <button type="button" className="btn btn-ghost btn-sm qcp-undo" onClick={restoreExisting}>{t('cp.keep')}</button>
      )}

      {error && <p className="qcp-err" role="status">{error}</p>}
      <input ref={inputRef} type="file" hidden accept={ACCEPT} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) take(f) }}/>
    </div>
  )
}
