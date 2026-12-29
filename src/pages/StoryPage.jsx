/* =========================================================
   /stories/:authorId — a story deep link (a shared link, a notification, a "view story" from a reply).
   Plays that ONE person, then closes back to where the reader came from (or home when the link was opened cold).
   An author with nothing visible (expired, deleted, private, blocked) shows a calm unavailable card, never a blank screen.
   ========================================================= */
import React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api/index.js'
import { StoryViewer } from '../components/StoryViewer.jsx'
import { STAGE_ROOT, STAGE_MAIN, STAGE_CARD, StageState, StageAction, StageSpinner, RoomBtn } from '../components/story/storyUi.jsx'
import { storyText } from '../lib/storyStrings.js'
import { loadPlayback } from '../lib/storyData.js'

export function StoryPage() {
  const { authorId } = useParams()
  const navigate = useNavigate()
  const [state, setState] = React.useState({ status: 'loading', author: null })
  const close = React.useCallback(() => { if (window.history.length > 1) navigate(-1); else navigate('/', { replace: true }) }, [navigate])

  React.useEffect(() => {
    let alive = true
    setState({ status: 'loading', author: null })
    Promise.all([api.users.get(authorId).catch(() => null), loadPlayback(authorId).catch(() => null)]).then(([author, pb]) => {
      if (!alive) return
      setState({ status: pb && pb.items.length ? 'ready' : 'empty', author })
    })
    return () => { alive = false }
  }, [authorId])

  /* The shell hides its chrome on this route, so loading and "unavailable" own the whole window too: the same dark room
     and 9:16 card the player draws, never a blank page. */
  if (state.status !== 'ready') {
    const loading = state.status === 'loading'
    return (
      <div className={STAGE_ROOT} role="dialog" aria-modal="true" aria-label={loading ? storyText('loading') : 'Story unavailable'}>
        <div className={STAGE_MAIN}>
          <RoomBtn icon="close" label={storyText('close')} always className="sp-x absolute end-4 top-4" onClick={close}/>
          <div className={STAGE_CARD}>
            {loading
              ? <StageState><StageSpinner/>{storyText('loading')}</StageState>
              : (
                <StageState actions={<StageAction onClick={close}>Back</StageAction>}>
                  <div>This story isn’t available any more.</div>
                </StageState>
              )}
          </div>
        </div>
      </div>
    )
  }
  return <StoryViewer authorId={authorId} author={state.author} onClose={close}/>
}
