/* =========================================================
   In-app banner (brief §9.2 rule 7): while the app is in the foreground a P0 / P1 notification appears as a quiet banner —
   not a system notification — unless the reader is already on the screen it is about (that conversation, that inbox).
   Tap opens the target (and marks it opened); the close button dismisses; it fades by itself after 6 s; a `dismiss` event from
   another device (read there) removes it. One banner at a time, newest wins. Pure presentation: Layout feeds it from the ONE
   shared notification stream.
   ========================================================= */
/* eslint-disable react-refresh/only-export-components */
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Icon } from './ui.jsx'
import { api } from '../api/index.js'
import { useNscText } from '../lib/nscStrings.js'

let push = null
let drop = null

/** Should this live row raise a banner on this path? P0 / P1 only; never for the screen it is about. */
export function bannerWanted(n, pathname) {
  if (!n || n.unread === false) return false
  if (n.priority === 'P2' || n.priority === 'P3') return false
  if (!n.priority && /REACTED|LIKED|TRENDING|POST_NEW|STORY_PUBLISHED|QUESTION_NEW/.test(n.type || '')) return false   // legacy rows: the quiet kinds
  if (pathname === '/notifications') return false
  const to = n.deepLink || n.route || ''
  const conv = to.match(/^\/chat\/([^/?#]+)/)
  if (conv && pathname === `/chat/${conv[1]}`) return false
  return true
}
export const showBanner = (n) => push?.(n)
export const dismissBanners = (ids) => drop?.(ids)

export function NotifBannerHost() {
  const [n, setN] = useState(null)
  const timer = useRef(0)
  const navigate = useNavigate()
  const { t } = useNscText()
  useEffect(() => {
    push = (row) => { setN(row); clearTimeout(timer.current); timer.current = setTimeout(() => setN(null), 6000) }
    drop = (ids) => setN(cur => (cur && ids?.includes(cur.id) ? null : cur))
    return () => { push = null; drop = null; clearTimeout(timer.current) }
  }, [])
  if (!n) return null
  const who = n.actors?.[0] || n._actor
  const text = n.text || [n.title, n.body].filter(Boolean).join(' ')
  const open = () => { api.notificationsV2.opened(n.id, 'INBOX'); setN(null); if (n.deepLink) navigate(n.deepLink); else navigate('/notifications') }
  return (
    <div className="nb-host" role="status" aria-live="polite">
      <div className="nb-card">
        <button type="button" className="nb-main" onClick={open}>
          {who?.id ? <Avatar initials={who.initials} color={who.avc} size={36} src={who.profileImage}/> : <span className="nb-ic"><Icon name="bell" className="sm"/></span>}
          <span className="nb-text" dir="auto">{text}</span>
        </button>
        <button type="button" className="nb-x" onClick={() => setN(null)} aria-label={t('sh.close')}><Icon name="close" className="sm"/></button>
      </div>
    </div>
  )
}
