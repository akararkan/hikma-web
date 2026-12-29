/* =========================================================
   MediaReviewNotice — the OWNER's view of a withheld file: what is happening to it, and (when restricted)
   the way to ask for another look. Mirrors the mobile component (features/media/components/MediaReviewNotice.tsx).

   Reads GET /api/v1/media/{id}/status. Anyone who is not the owner (or a moderator) gets a 403 — that is not an
   error here, it is the answer "this is not yours": the notice then says nothing it cannot know and stops asking.

   Polls with absolute delays from first sight (lib/mediaModeration.js recheckDelays), ending where more asking
   cannot change the answer; the screen, not this component, decides what a cleared file looks like (`onCleared`).

   Never shown: a score, a model, a category — the endpoint carries none of them.
   ========================================================= */
import { Icon } from './ui.jsx'
import { useMediaReview, askForAnotherLook } from './mediaReviewHooks.js'
import { APPEAL_COPY, MEDIA_REVIEW_COPY, WITHHELD_PUBLIC_COPY, appealLine, assetIdFromUrl, isMoving } from '../lib/mediaModeration.js'

/**
 * `compact` = the small form for a tile that stands where a picture should be (a chat bubble, a story frame): a lock,
 * one line, and the appeal action for the owner of a restricted file. `tone="overlay"` is for dark grounds.
 */
export default function MediaReviewNotice({ assetId, onCleared, compact = false, tone = 'surface', className = '', ownerOnly = false }) {
  const m = useMediaReview(assetId, { onCleared })
  const ask = async () => { const fresh = await askForAnotherLook(assetId); if (fresh) m.setLoad({ review: fresh, notMine: false, read: true }) }

  if (compact) {
    const st = m.state
    const withheld = st !== 'reading' && st !== 'notMine' && st !== 'live'
    const label = withheld ? MEDIA_REVIEW_COPY[st].badge : null
    const canAsk = st === 'restricted' && !!m.review?.appeal?.canAppeal
    return (
      <span className={`mrn-tile ${tone === 'overlay' ? 'on-dark' : ''} ${className}`} role="group" aria-label={label || 'Image unavailable'}>
        <Icon name={withheld ? 'lock' : 'image'} className="mrn-ico"/>
        <small>{label || 'Image unavailable'}</small>
        {canAsk && <button type="button" className="mrn-link" onClick={(e) => { e.stopPropagation(); ask() }}>{APPEAL_COPY.action}</button>}
      </span>
    )
  }

  if (m.state === 'notMine') return ownerOnly ? null : <p className={`mrn-public muted ${className}`}>{WITHHELD_PUBLIC_COPY.note}</p>
  if (m.state === 'reading' || m.state === 'live') return null
  const copy = MEDIA_REVIEW_COPY[m.state]
  const canAppeal = m.state === 'restricted' && !!m.review?.appeal?.canAppeal
  const line = appealLine(m.review)
  return (
    <div className={`mrn mrn-${m.state} ${className}`} role="status" aria-live="polite">
      <Icon name={isMoving(m.state) ? 'clock' : 'lock'} className="mrn-ico"/>
      <div className="mrn-body">
        <strong>{copy.title}</strong>
        <p>{line ? `${copy.note} ${line}` : copy.note}</p>
        {canAppeal && <button type="button" className="mrn-link" onClick={ask}>{APPEAL_COPY.action}</button>}
      </div>
    </div>
  )
}

/** The owner's status line for one of THEIR stored media urls (avatar, cover): nothing unless the file is not live. */
export function OwnMediaNotice({ url, className = '' }) {
  const assetId = assetIdFromUrl(url)
  return assetId ? <MediaReviewNotice assetId={assetId} ownerOnly className={className}/> : null
}
