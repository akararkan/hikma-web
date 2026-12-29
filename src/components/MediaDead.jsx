/* =========================================================
   MediaDead — what stands where a media URL stopped resolving (MediaImage's dead branch).

   Two possible truths, and we say only the one we can prove:
   - the URL carries a media-asset id AND the viewer is the owner whose file is still being checked / was
     restricted → the moderation notice (and the appeal action) from MediaReviewNotice;
   - anything else (deleted after the fact, someone else's file, no asset id) → the neutral
     "Image unavailable" tile exactly as before. We never claim "Under review" for a file we cannot see the state of.
   ========================================================= */
import { Icon } from './ui.jsx'
import { assetIdFromUrl, MEDIA_REVIEW_COPY, APPEAL_COPY } from '../lib/mediaModeration.js'
import { useMediaReview, askForAnotherLook } from './mediaReviewHooks.js'

function OwnerAware({ assetId, label, className, style, tone }) {
  const m = useMediaReview(assetId)
  const withheld = m.state === 'checking' || m.state === 'review' || m.state === 'restricted' || m.state === 'unavailable'
  const text = withheld ? MEDIA_REVIEW_COPY[m.state].badge : label
  const canAsk = m.state === 'restricted' && !!m.review?.appeal?.canAppeal
  return (
    <span className={'img-dead ' + (withheld ? 'md-withheld ' : '') + (tone === 'overlay' ? 'on-dark ' : '') + (className || '')}
      style={style} role="img" aria-label={text} title={text}>
      <Icon name={withheld ? 'lock' : 'image'}/>
      <small>{text}</small>
      {canAsk && (
        <button type="button" className="mrn-link" onClick={async (e) => {
          e.stopPropagation()
          const fresh = await askForAnotherLook(assetId)
          if (fresh) m.setLoad({ review: fresh, notMine: false, read: true })
        }}>{APPEAL_COPY.action}</button>
      )}
    </span>
  )
}

export default function MediaDead({ src, label = 'Image unavailable', className = '', style, tone }) {
  const assetId = assetIdFromUrl(src)
  if (!assetId) {
    return (
      <span className={'img-dead ' + className} style={style} role="img" aria-label={label} title={label}>
        <Icon name="image"/>
        <small>{label}</small>
      </span>
    )
  }
  return <OwnerAware assetId={assetId} label={label} className={className} style={style} tone={tone}/>
}
