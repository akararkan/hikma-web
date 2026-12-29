/* =========================================================
   LayoutOptionsPanel — the content of the layout sheet (create-flow brief §6.3, §6.5, §6.6). Controlled:

     <LayoutOptionsPanel items={media} draft={draft} onDraft={setDraft} enableSplit/>

   · a live PREVIEW on top with three tabs — Feed card (the very same MediaLayoutView the feed renders), Profile grid
     tile (with an adjust handle: only the thumbnail's crop changes) and Full viewer;
   · one item outside the shape range: Fit / Fill / Expand / Pan (/ Split) as a radio group, each with a thumbnail of
     the result, a plain-language one-line description and its name announced to screen readers;
   · 2+ items: Columns / Rows / Grid / Slides (ArrangementPicker — the same picker as the mobile composer; it replaced
     Carousel / Grid / Mosaic on 2026-12-28), the frame shape for Slides, and per item: Fit ↔ Fill, reorder (drag AND
     buttons), remove, alt text. The draft carries the picked key as `draft.layoutKey` (lib/create/arrangement.js);
   · everything is keyboard-reachable without a drag gesture.
   ========================================================= */
import React from 'react'
import MediaLayoutView from './MediaLayoutView.jsx'
import ArrangementPicker from './ArrangementPicker.jsx'
import OptimizedImage from '../OptimizedImage.jsx'
import { Icon } from '../ui.jsx'
import { availableFits, resolveGridTile, FRAME_MODES } from '../../lib/mediaLayout.js'
import { ratioOf, dragFocal, nudgeFocal, GRID_TILE_RATIO, MAX_ITEMS } from '../../lib/mediaGeometry.js'
import {
  draftItems, setFit, setFocal, setAlt, setFrameMode, setTileFocal, move, removeAt, cycleOption, effectiveFit,
} from '../../lib/layoutDraft.js'
import { draftLayout, draftLayoutKey, setLayoutKey } from '../../lib/create/arrangement.js'
import { ml, optionCopy } from '../../lib/mediaLayoutStrings.js'
import { isRtlDocument } from '../../lib/mediaPrefs.js'
import { keyDelta } from '../../lib/mediaGeometry.js'

/* A radio group with a roving tab stop: arrows move (and select) in the reading direction, Home/End jump. */
function Options({ label, options, value, onChange, thumbFor, params }) {
  const rtl = isRtlDocument()
  const ids = React.useId()
  const onKey = (e) => {
    const d = keyDelta(e.key, rtl) || (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0)
    if (!d && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const next = e.key === 'Home' ? options[0] : e.key === 'End' ? options[options.length - 1] : cycleOption(options, value, d)
    onChange(next)
    requestAnimationFrame(() => document.getElementById(`${ids}-${next}`)?.focus())
  }
  return (
    <ul className="ls-opts" role="radiogroup" aria-label={label} onKeyDown={onKey}>
      {options.map(o => {
        const c = optionCopy(o, params)
        const on = o === value
        return (
          <li key={o}>
            <button
              type="button" id={`${ids}-${o}`} role="radio" className="ls-opt" aria-checked={on} tabIndex={on ? 0 : -1}
              aria-labelledby={`${ids}-${o}-n`} aria-describedby={`${ids}-${o}-h`} onClick={() => onChange(o)}
            >
              {thumbFor && <span className="ls-thumb">{thumbFor(o)}</span>}
              <span className="ls-name" id={`${ids}-${o}-n`}>{c.name}</span>
              <span className="ls-help" id={`${ids}-${o}-h`}>{c.help}</span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/* The profile-grid tile: a fixed 3:4 box; dragging (or the arrow keys) moves only the thumbnail's crop. */
function TilePreview({ item, focal, onFocal }) {
  const [drag, setDrag] = React.useState(null)
  const boxRef = React.useRef(null)
  const r = ratioOf(item) || GRID_TILE_RATIO
  const tile = resolveGridTile(item, { focal })
  const size = () => { const b = boxRef.current?.getBoundingClientRect(); return { w: b?.width || 150, h: b?.height || 200 } }
  return (
    <div className="ls-tile">
      <div
        ref={boxRef} className="ls-tile-box" role="group" tabIndex={0} aria-label={ml('tileAdjust')} aria-description={ml('tileAdjustHint')}
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); setDrag({ x: e.clientX, y: e.clientY, focal }) }}
        onPointerMove={(e) => { if (drag) { const s = size(); onFocal(dragFocal(drag.focal, e.clientX - drag.x, e.clientY - drag.y, s.w, s.h, r, GRID_TILE_RATIO)) } }}
        onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)}
        onKeyDown={(e) => { if (e.key.startsWith('Arrow')) { e.preventDefault(); onFocal(nudgeFocal(focal, e.key, r, GRID_TILE_RATIO)) } }}
      >
        <span className="ml-crop">
          <span className="ml-crop-in" style={{ width: `${100 / tile.crop.w}%`, height: `${100 / tile.crop.h}%`, left: `${(-tile.crop.x / tile.crop.w) * 100}%`, top: `${(-tile.crop.y / tile.crop.h) * 100}%` }}>
            <OptimizedImage media={item} use="feed" alt="" style={{ width: '100%', height: '100%', objectFit: 'fill', display: 'block' }} draggable={false}/>
          </span>
        </span>
      </div>
      <p className="ls-hint">{ml('tileAdjustHint')} {ml('repositionHint')}</p>
    </div>
  )
}

function ItemRow({ item, o, i, total, draft, items, onDraft, dragRef, enableSplit }) {
  const fit = effectiveFit(o.fitMode, draft.mode)
  const [over, setOver] = React.useState(false)
  return (
    <li
      className={'ls-item' + (over ? ' is-over' : '')}
      draggable
      onDragStart={(e) => { dragRef.current = i; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(i)) } catch { /* old engines */ } }}
      onDragOver={(e) => { e.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (dragRef.current != null) onDraft(move(draft, dragRef.current, i)); dragRef.current = null }}
      aria-label={ml('itemOf', { n: i + 1, total })}
    >
      <span className="ls-grip" aria-hidden="true" title={ml('dragToReorder')}><Icon name="menu"/></span>
      <span className="ls-mini"><OptimizedImage media={item.type === 'VIDEO' ? { ...item, url: item.poster || item.url, variants: null } : item} use="thumb" alt="" draggable={false}/></span>
      <span className="ls-item-main">
        <span className="ls-row">
          <strong>{ml('itemOf', { n: i + 1, total })}</strong>
          <button type="button" className="ls-chip" onClick={() => onDraft(move(draft, i, i - 1))} disabled={i === 0} aria-label={ml('moveEarlier')}><Icon name="chevup"/></button>
          <button type="button" className="ls-chip" onClick={() => onDraft(move(draft, i, i + 1))} disabled={i === total - 1} aria-label={ml('moveLater')}><Icon name="chevdown"/></button>
          {draft.mode === 'CAROUSEL' && (
            <button
              type="button" className="ls-chip" aria-pressed={fit === 'FILL'} title={ml('fitFillToggle')}
              onClick={() => onDraft(setFit(draft, items, i, fit === 'FILL' ? 'FIT' : 'FILL', { enableSplit }))}
            >{fit === 'FILL' ? ml('optFill') : ml('optFit')}</button>
          )}
          <button type="button" className="ls-chip is-danger" onClick={() => onDraft(removeAt(draft, i))} disabled={total <= 1} aria-label={ml('remove')}><Icon name="trash"/></button>
        </span>
        <label className="ls-row" style={{ display: 'block' }}>
          <span className="sr-only">{ml('altTextLabel')}</span>
          <textarea
            className="ls-alt" rows={2} maxLength={1000} dir="auto" value={o.altText || ''} placeholder={ml('altTextPlaceholder')}
            aria-label={ml('altTextLabel')} aria-describedby={`ls-alt-hint-${i}`}
            onChange={(e) => onDraft(setAlt(draft, i, e.target.value))}
          />
          <span id={`ls-alt-hint-${i}`} className="ls-help">{ml('altTextHint')}</span>
        </label>
      </span>
    </li>
  )
}

export default function LayoutOptionsPanel({ items, draft, onDraft, enableSplit = false }) {
  const [tab, setTab] = React.useState('feed')
  const [sel, setSel] = React.useState(0)
  const dragRef = React.useRef(null)
  const tabs = ['feed', 'tile', 'viewer']
  const preview = React.useMemo(() => draftItems(items, draft), [items, draft])
  const n = preview.length
  const idx = Math.min(sel, n - 1)
  const single = n === 1
  const offered = single ? availableFits(preview[0], { enableSplit }) : []
  const inside = single && offered[0] === 'ORIGINAL'
  const shownLayout = draftLayout(draft, items)          // { mode, frameMode, arrangement } from the picked key

  const onFocalChange = (i, f) => onDraft(setFocal(draft, i, f))
  const onTabKey = (e) => {
    const d = keyDelta(e.key, isRtlDocument())
    if (!d) return
    e.preventDefault()
    const next = tabs[(tabs.indexOf(tab) + d + tabs.length) % tabs.length]
    setTab(next)
    requestAnimationFrame(() => document.getElementById(`ls-tab-${next}`)?.focus())
  }

  const thumbItems = (fitMode) => preview.map(p => ({ ...p, fitMode }))
  const maxReached = n >= MAX_ITEMS

  return (
    <div className="ls">
      <section className="ls-preview" aria-label={ml('previewLabel')}>
        <div className="ls-tabs" role="tablist" aria-label={ml('previewLabel')} onKeyDown={onTabKey}>
          {tabs.map(k => (
            <button key={k} id={`ls-tab-${k}`} type="button" role="tab" className="ls-tab" aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => setTab(k)}>
              {ml(k === 'feed' ? 'previewFeed' : k === 'tile' ? 'previewTile' : 'previewViewer')}
            </button>
          ))}
        </div>
        <div className="ls-stage" role="tabpanel" aria-labelledby={`ls-tab-${tab}`}>
          {tab === 'feed' && <MediaLayoutView items={preview} layout={shownLayout} editable enableSplit={enableSplit} onFocalChange={onFocalChange}/>}
          {tab === 'tile' && <TilePreview item={preview[idx]} focal={draft.tileFocal} onFocal={(f) => onDraft(setTileFocal(draft, f))}/>}
          {tab === 'viewer' && (
            <div className="ls-viewer" style={{ maxWidth: 360 }}>
              <OptimizedImage media={preview[idx]} use="full" alt={preview[idx].altText || ''} style={{ width: '100%', maxHeight: '44vh', objectFit: 'contain' }}/>
              {n > 1 && <p className="ls-hint" aria-live="polite">{ml('itemCounter', { n: idx + 1, total: n })}</p>}
            </div>
          )}
        </div>
        {tab === 'feed' && preview.some((p, i) => effectiveFit(draft.order[i].fitMode, draft.mode) === 'FILL') && <p className="ls-hint">{ml('repositionHint')}</p>}
        {n > 1 && tab !== 'feed' && (
          <div className="ls-row" role="group" aria-label={ml('itemOf', { n: idx + 1, total: n })} style={{ marginTop: 8 }}>
            {preview.map((_, i) => <button key={i} type="button" className="ls-chip" aria-pressed={i === idx} onClick={() => setSel(i)}>{i + 1}</button>)}
          </div>
        )}
        {preview.some(p => ratioOf(p) && Math.max(p.width || 9999, p.height || 9999) < 640) && <p className="ls-hint" role="note">{ml('tooSmall')}</p>}
      </section>

      {single ? (
        <section className="ls-sec">
          <h3>{ml('optionsLabel')}</h3>
          {inside ? (
            <p className="ls-help" style={{ fontSize: 14 }}><strong>{ml('originalShape')}</strong> — {ml('originalShapeHelp')}</p>
          ) : (
            <Options
              label={ml('optionsLabel')} options={offered} value={draft.order[0].fitMode || 'FIT'}
              onChange={(v) => onDraft(setFit(draft, items, 0, v, { enableSplit }))}
              thumbFor={(o) => <MediaLayoutView items={thumbItems(o).slice(0, 1)} layout={{}} fixedWidth={112} viewportHeight={Math.round(900 * 112 / 600)} enableSplit={enableSplit} thumb/>}
            />
          )}
        </section>
      ) : (
        <>
          <section className="ls-sec">
            <h3>{ml('layoutTitle')}</h3>
            <ArrangementPicker count={n} value={draftLayoutKey(draft, items)} onChange={(k) => onDraft(setLayoutKey(draft, items, k))}/>
          </section>
          {shownLayout.mode === 'CAROUSEL' && (
            <section className="ls-sec">
              <h3>{ml('frameShape')}</h3>
              <Options
                label={ml('frameShape')} options={FRAME_MODES} value={draft.frameMode} onChange={(v) => onDraft(setFrameMode(draft, v))}
                thumbFor={(o) => <MediaLayoutView items={preview} layout={{ mode: 'CAROUSEL', frameMode: o }} fixedWidth={112} viewportHeight={Math.round(900 * 112 / 600)} thumb/>}
              />
            </section>
          )}
          <section className="ls-sec">
            <h3>{ml('perItem')}</h3>
            <ul className="ls-items">
              {draft.order.map((o, i) => (
                <ItemRow key={o.src} item={items[o.src]} o={o} i={i} total={n} draft={draft} items={items} onDraft={onDraft} dragRef={dragRef} enableSplit={enableSplit}/>
              ))}
            </ul>
            {maxReached && <p className="ls-hint" role="note">{ml('maxItems', { count: MAX_ITEMS })}</p>}
          </section>
        </>
      )}
      {single && (
        <section className="ls-sec">
          <h3>{ml('altTextLabel')}</h3>
          <textarea
            className="ls-alt" rows={2} maxLength={1000} dir="auto" value={draft.order[0].altText || ''} placeholder={ml('altTextPlaceholder')}
            aria-label={ml('altTextLabel')} onChange={(e) => onDraft(setAlt(draft, 0, e.target.value))}
          />
          <span className="ls-help">{ml('altTextHint')}</span>
        </section>
      )}
    </div>
  )
}
