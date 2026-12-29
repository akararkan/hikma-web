/* LayoutRow — the "Layout" row on the post details screen (create-flow brief §3.6): the current layout's name and a
   tiny preview; tapping opens the layout sheet. `value` is the last sheet result (or null = defaults). */
import React from 'react'
import MediaLayoutView from './MediaLayoutView.jsx'
import { openLayoutSheet } from './openLayoutSheet.jsx'
import { Icon } from '../ui.jsx'
import { draftItems, layoutSummary } from '../../lib/layoutDraft.js'
import { initLayoutDraft, draftLayout, draftLayoutKey } from '../../lib/create/arrangement.js'
import { ct } from '../../lib/createStrings.js'
import { optionCopy, ml } from '../../lib/mediaLayoutStrings.js'

export default function LayoutRow({ items, value, onChange, enableSplit = false }) {
  const draft = React.useMemo(() => initLayoutDraft(items, { ...(value || {}), enableSplit }), [items, value, enableSplit])
  const shown = React.useMemo(() => draftItems(items, draft), [items, draft])
  /* Several items: the picked arrangement's name (Columns / Rows / Grid / Slides); one item: its fit, as before. */
  const key = draftLayoutKey(draft, items)
  const name = key ? ct({ COLUMNS: 'arrColumns', ROWS: 'arrRows', GRID: 'arrGrid', SLIDES: 'arrSlides' }[key]) : optionCopy(layoutSummary(items, value || draft)).name
  const open = async () => {
    const r = await openLayoutSheet(items, value || {}, { enableSplit })
    if (r) onChange?.(r)
  }
  return (
    <button type="button" className="ls-row-btn" onClick={open} aria-haspopup="dialog">
      <span className="ls-row-thumb">
        <MediaLayoutView items={shown} layout={draftLayout(draft, items)} fixedWidth={48} viewportHeight={Math.round(900 * 48 / 600)} thumb/>
      </span>
      <span className="ls-row-text">
        <strong>{ml('layoutRow')}</strong>
        <small>{name}</small>
      </span>
      <Icon name="chevright"/>
    </button>
  )
}
