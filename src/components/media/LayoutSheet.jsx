/* =========================================================
   LayoutSheet — the layout options sheet (create-flow brief §4.5: "Layout options · half/full · modal"), built on
   the ONE AppSheet. Holds the draft; Apply returns resultOf(draft) through the sheet's own onResult.
   Use it through openLayoutSheet() (media/openLayoutSheet.jsx) or render it yourself.
   ========================================================= */
import React from 'react'
import { AppSheet } from '../AppSheet.jsx'
import { useAppSheet } from '../appSheetContext.js'
import LayoutOptionsPanel from './LayoutOptionsPanel.jsx'
import { initLayoutDraft, resetLayoutDraft, isDefaultLayoutDraft, layoutResultOf } from '../../lib/create/arrangement.js'
import { ml } from '../../lib/mediaLayoutStrings.js'

/* The footer lives outside the sheet's context, so a tiny child hands the sheet's close() up to it. */
function CloseHandle({ closeRef }) {
  const { close } = useAppSheet()
  React.useEffect(() => { closeRef.current = close }, [close, closeRef])
  return null
}

export default function LayoutSheet({ items, initial, enableSplit = false, onResult, onClose }) {
  const [draft, setDraft] = React.useState(() => initLayoutDraft(items, { ...initial, enableSplit }))
  const closeRef = React.useRef(null)
  const apply = () => closeRef.current?.(layoutResultOf(draft, items))
  const cancel = () => closeRef.current?.()
  return (
    <AppSheet
      title={ml('layoutTitle')}
      detents={['half', 'full']}
      initialDetent="half"
      modal
      onResult={onResult}
      onClose={onClose}
      footer={(
        <div className="ls-foot">
          <button type="button" className="ls-btn" onClick={() => setDraft(resetLayoutDraft(draft, items))} disabled={isDefaultLayoutDraft(draft, items)}>{ml('reset')}</button>
          <button type="button" className="ls-btn" onClick={cancel}>{ml('cancel')}</button>
          <button type="button" className="ls-btn is-primary" onClick={apply}>{ml('apply')}</button>
        </div>
      )}
    >
      <CloseHandle closeRef={closeRef}/>
      <LayoutOptionsPanel items={items} draft={draft} onDraft={setDraft} enableSplit={enableSplit}/>
    </AppSheet>
  )
}
