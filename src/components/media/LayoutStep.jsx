/* LayoutStep — the inline version of the layout panel for the create flow's `/create/post/layout` step: the same panel,
   no sheet. Reports every change as a result object (see openLayoutSheet) through onChange. */
import React from 'react'
import LayoutOptionsPanel from './LayoutOptionsPanel.jsx'
import { initLayoutDraft, resetLayoutDraft, isDefaultLayoutDraft, layoutResultOf } from '../../lib/create/arrangement.js'
import { ml } from '../../lib/mediaLayoutStrings.js'

export default function LayoutStep({ items, value, onChange, enableSplit = false }) {
  const [draft, setDraftState] = React.useState(() => initLayoutDraft(items, { ...(value || {}), enableSplit }))
  const setDraft = (d) => { setDraftState(d); onChange?.(layoutResultOf(d, items)) }
  return (
    <div>
      <LayoutOptionsPanel items={items} draft={draft} onDraft={setDraft} enableSplit={enableSplit}/>
      <div className="ls-foot" style={{ marginTop: 12 }}>
        <button type="button" className="ls-btn" onClick={() => setDraft(resetLayoutDraft(draft, items))} disabled={isDefaultLayoutDraft(draft, items)}>{ml('reset')}</button>
      </div>
    </div>
  )
}
