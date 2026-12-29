/* =========================================================
   ArrangementPicker — Columns / Rows / Grid / Slides for a post with several photos or videos (the web's copy of the
   picker under the mobile composer's preview, nibras-mobile ComposeMediaPreview).

     <ArrangementPicker count={n} value={key} onChange={setKey}/>

   A round segmented control: one radio group with a roving tab stop (arrows move and select in the reading direction,
   Home / End jump). Each option's icon is a small drawing of THIS post's tiles made by the same maths the feed uses
   (lib/mediaLayout.js), so the icon never lies. Grid is offered from four items. Renders nothing for one item.
   ========================================================= */
import React from 'react'
import { cn } from '@/lib/utils'
import { resolveMediaLayout } from '../../lib/mediaLayout.js'
import { keyDelta } from '../../lib/mediaGeometry.js'
import { isRtlDocument } from '../../lib/mediaPrefs.js'
import { ml } from '../../lib/mediaLayoutStrings.js'
import { useCreateText } from '../../lib/createStrings.js'
import { layoutKeysFor, layoutFromKey } from '../../lib/create/arrangement.js'

const LABEL = { COLUMNS: 'arrColumns', ROWS: 'arrRows', GRID: 'arrGrid', SLIDES: 'arrSlides' }
const GAP = 0.06   // of the drawing's side, between tiles

/** The tiles of one option as fractions of a square ({ x, y, w, h }), already mirrored for RTL by the maths. */
function diagramRects(layoutKey, count, rtl = false) {
  if (layoutKey === 'SLIDES') return null
  const { mode, arrangement } = layoutFromKey(layoutKey, count)
  const items = Array.from({ length: count }, () => ({ type: 'IMAGE', width: 1000, height: 1000 }))
  return resolveMediaLayout(items, { mode, arrangement, rtl }, 100).cells.map(c => c.rect)
}

function Diagram({ layoutKey, count, rtl }) {
  const rects = React.useMemo(() => diagramRects(layoutKey, count, rtl), [layoutKey, count, rtl])
  if (!rects) {
    /* Slides: one picture with the next one peeking, and the page dots. */
    return (
      <span data-arr="diagram" aria-hidden="true" className="relative block size-6 flex-none">
        <span className="absolute start-0 top-0 h-[72%] w-[72%] rounded-[3px] bg-current"/>
        <span className="absolute end-0 top-[10%] h-[52%] w-[16%] rounded-[2px] bg-current opacity-45"/>
        <span className="absolute start-0 bottom-0 flex w-[72%] justify-center gap-[3px]">
          <i className="size-[3px] rounded-full bg-current"/><i className="size-[3px] rounded-full bg-current opacity-40"/><i className="size-[3px] rounded-full bg-current opacity-40"/>
        </span>
      </span>
    )
  }
  const inset = (atEdge) => (atEdge ? 0 : GAP / 2)
  return (
    <span data-arr="diagram" aria-hidden="true" className="relative block size-6 flex-none">
      {rects.map((r, i) => {
        const x0 = r.x + inset(r.x <= 0.001), x1 = r.x + r.w - inset(r.x + r.w >= 0.999)
        const y0 = r.y + inset(r.y <= 0.001), y1 = r.y + r.h - inset(r.y + r.h >= 0.999)
        return (
          <span key={i} className={cn('absolute rounded-[2px] bg-current', i > 0 && 'opacity-70')}
            /* physical on purpose: the maths already mirrored x for RTL, as MediaLayoutView draws it */
            style={{ left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%` }}/>
        )
      })}
    </span>
  )
}

export default function ArrangementPicker({ count, value, onChange, disabled = false, className }) {
  const { t } = useCreateText()
  const rtl = isRtlDocument()
  const ids = React.useId()
  const keys = layoutKeysFor(count)
  if (!keys.length) return null
  const current = keys.includes(value) ? value : keys[0]

  const onKey = (e) => {
    const d = keyDelta(e.key, rtl) || (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0)
    if (!d && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const i = keys.indexOf(current)
    const next = e.key === 'Home' ? keys[0] : e.key === 'End' ? keys[keys.length - 1] : keys[(i + d + keys.length) % keys.length]
    if (next !== value) onChange?.(next)
    requestAnimationFrame(() => document.getElementById(`${ids}-${next}`)?.focus())
  }

  return (
    /* The icon sits above the label (as on mobile) until the control itself is 28rem wide, then beside it. */
    <div className={cn('nb @container w-full', className)}>
    <div data-arr="picker" role="radiogroup" aria-label={ml('layoutTitle')} aria-disabled={disabled || undefined} onKeyDown={disabled ? undefined : onKey}
      className="flex w-full gap-1 rounded-pill bg-muted p-1">
      {keys.map(k => {
        const on = k === current
        return (
          <button key={k} id={`${ids}-${k}`} type="button" role="radio" data-arr-key={k} aria-checked={on} tabIndex={on ? 0 : -1} disabled={disabled}
            onClick={() => { if (k !== value) onChange?.(k) }}
            className={cn(
              'flex min-h-11 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-1 rounded-pill px-1.5 py-2 text-footnote font-semibold outline-none transition-colors',
              'focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 @md:flex-row @md:gap-2 @md:py-1.5 @md:text-sm',
              on ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}>
            <Diagram layoutKey={k} count={count} rtl={rtl}/>
            <span className="max-w-full truncate">{t(LABEL[k])}</span>
          </button>
        )
      })}
    </div>
    </div>
  )
}
