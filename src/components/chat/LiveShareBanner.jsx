/* =========================================================
   LiveShareBanner — the persistent "you are sharing your location" indicator.
   ---------------------------------------------------------
   Mounted once in the app shell so it is visible on EVERY screen while any live share is running (spec §6.4: a
   persistent banner, a visible Stop, Stop all). Oxford blue for the state, red for Stop. Never yellow.

   It is also the host of the sender: it re-attaches to shares the server still has ACTIVE after a reload, and forgets a
   share the server ended (block, removal, expiry elsewhere).
   ========================================================= */
import React from 'react'
import { Icon } from '../ui.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useChat } from '../../context/ChatContext.jsx'
import { chatText } from '../../lib/chatMedia.js'
import { currentVideoLang } from '../../lib/videoLimit.js'
import { clockTime } from '../../lib/geo.js'
import * as live from './liveShare.js'
import { useLiveShares } from './useLiveShares.js'

export function LiveShareBanner() {
  const { user } = useAuth()
  const { subscribe } = useChat()
  const shares = useLiveShares()
  const uid = user?.id || user?.userId || null

  React.useEffect(() => {
    if (!uid) { live.reset(); return undefined }
    live.resume()
    return undefined
  }, [uid])

  React.useEffect(() => subscribe?.((evt) => {
    if (evt?.type === 'live_location.ended' && evt.liveLocation?.sessionId) live.ended(evt.liveLocation.sessionId)
  }), [subscribe])

  if (!shares.length) return null
  const lang = currentVideoLang()
  const first = shares.slice().sort((a, b) => a.endsAt - b.endsAt)[0]
  const many = shares.length > 1
  const until = clockTime(new Date(first.endsAt).toISOString())

  return (
    <div className="lsb" role="status" aria-live="polite">
      <span className="lsb-dot" aria-hidden="true"/>
      <Icon name="pin" className="sm"/>
      <span className="lsb-text">
        {many
          ? `Sharing live location in ${shares.length} chats`
          : chatText('chat.live.sharing_until', { time: until }, lang)}
        <small>{' · '}This tab must stay open</small>
      </span>
      {!many && (
        <button type="button" className="lsb-btn stop" onClick={() => live.stop(first.sessionId)}>Stop sharing</button>
      )}
      {many && (
        <button type="button" className="lsb-btn stop" onClick={() => live.stopAll()}>{chatText('chat.live.stop_all', {}, lang)}</button>
      )}
    </div>
  )
}

export default LiveShareBanner
