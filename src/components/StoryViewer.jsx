/* =========================================================
   StoryViewer — the entry point the app opens stories through.
   ---------------------------------------------------------
   A thin wrapper: all playback lives in components/story/StoryPlayer.jsx (rules in lib/storyPlayback.js).

   · from the tray: `queue` is the ordered list of authors (unseen first, mine first when I opened mine) and `start` the
     index that was tapped — playback then CONTINUES person to person and finishes after the last one;
   · from a profile / deep link: just `authorId` (+ `author`) — that one person plays, then the viewer closes.

   Moderation, polls, the Seen-by / highlight / insights / privacy sheets, reply and reactions are all inside the player.
   ========================================================= */
import React from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { singleAuthorQueue } from '../lib/storyPlayback.js'
import StoryPlayer from './story/StoryPlayer.jsx'

export function StoryViewer({ authorId, author, queue, start, onClose, onFinish }) {
  const { user } = useAuth()
  const plan = React.useMemo(
    () => (queue?.length ? { queue, start: start ?? 0 } : singleAuthorQueue(authorId, author, user)),
    [queue, start, authorId, author, user],
  )
  return <StoryPlayer queue={plan.queue} start={plan.start} onClose={onClose} onFinish={onFinish}/>
}

export default StoryViewer
