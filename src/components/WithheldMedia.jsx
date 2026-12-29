/* =========================================================
   WithheldMedia — the quiet tile that stands where a picture or video the server has not approved yet would be.

   The adapter marks such media `withheld` (the post row carried no url for it); this component never receives, and
   never tries to build, a URL. Everyone sees the same tile ("Under review"). The OWNER additionally gets the status
   line and, for a restriction, the appeal action (MediaReviewNotice) — the server answers that read for the owner and
   moderators only.
   ========================================================= */
import React from 'react'
import { Icon } from './ui.jsx'
import MediaReviewNotice from './MediaReviewNotice.jsx'
import { WITHHELD_PUBLIC_COPY } from '../lib/mediaModeration.js'

export default function WithheldMedia({ assetId, ratio, onCleared, className = '', style }) {
  const [cleared, setCleared] = React.useState(false)
  const r = Number(ratio) > 0 ? Math.min(16 / 9, Math.max(4 / 5, Number(ratio))) : 16 / 10
  return (
    <div className={'wm ' + className} style={style}>
      <div className="wm-tile" style={{ aspectRatio: String(r) }} role="img" aria-label={WITHHELD_PUBLIC_COPY.badge}>
        <Icon name="lock"/>
        <small>{cleared ? 'Approved. Refresh to see it.' : WITHHELD_PUBLIC_COPY.badge}</small>
      </div>
      {assetId ? <MediaReviewNotice assetId={assetId} onCleared={() => { setCleared(true); onCleared?.() }}/> : null}
    </div>
  )
}
