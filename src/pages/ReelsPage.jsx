/* Reels page — /reels (discover), /reels/:id (deep-link a single reel) and
   /reels/:id?by=<authorId> (that reel inside its author's reels, the way a
   profile grid opens it). */
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Reels } from '../components/Reels.jsx'

export function ReelsPage() {
  const navigate = useNavigate()
  const { id } = useParams()            // present on /reels/:id → open that reel first
  const [params] = useSearchParams()
  const by = params.get('by') || undefined
  /* ?tab=for-you|following. Any other name (an old Latest / Friends link) falls back to For you inside the viewer. */
  const tab = params.get('tab') || undefined
  /* Close = back to wherever the reel was opened from (a profile, explore,
     the feed). A cold deep link has nothing behind it, so go home. */
  const close = () => { if (window.history.state?.idx > 0) navigate(-1); else navigate('/') }
  return <Reels initialId={id} authorId={by} initialTab={tab} onClose={close}/>
}
