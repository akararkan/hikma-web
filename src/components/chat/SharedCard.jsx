/* =========================================================
   Shared content card in a chat (brief §21, contract §6). A shared post / reel / profile is a CARD built from a REFERENCE, not a
   copy: author avatar + name + a type label, the approved thumbnail in its TRUE shape (reserved from the aspect ratio so the
   list never jumps), a play mark + duration for reels, "1/5" for carousels, two lines of caption. The server evaluates
   visibility per viewer at read time; an unavailable card carries no author, caption or thumbnail — it renders only the calm
   "This content isn't available". On tap the item is checked AGAIN (`GET /share/options`) so a card that went stale since it
   was drawn degrades instead of opening a dead page. Replying to / reacting to the card works like any message (the bubble).
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Icon } from '../ui.jsx'
import { api } from '../../api/index.js'
import { useNscText } from '../../lib/nscStrings.js'
import { webRoute } from '../../lib/notify/routes.js'

const LABEL = { POST: 'sh.card.post', REEL: 'sh.card.reel', PROFILE: 'sh.card.profile', STORY: 'sh.card.post' }
const DEAD = new Set(['NOT_FOUND', 'NOT_VISIBLE', 'REMOVED', 'BLOCKED', 'NOT_APPROVED'])

const clock = (ms) => {
  const s = Math.max(0, Math.round((ms || 0) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function SharedCard({ share }) {
  const navigate = useNavigate()
  const { t } = useNscText()
  const [dead, setDead] = React.useState(false)
  if (!share) return null
  if (!share.available || dead) {
    return (
      <div className="chs-card gone" role="group" aria-label={t('sh.card.unavailable')}>
        <Icon name="lock" className="sm"/><span>{t('sh.card.unavailable')}</span>
      </div>
    )
  }
  const open = async (e) => {
    e.stopPropagation()
    const to = webRoute(share.route) || (share.contentType === 'POST' ? `/posts/${share.contentId}` : share.contentType === 'REEL' ? `/reels/${share.contentId}` : share.contentType === 'PROFILE' ? `/u/${share.contentId}` : null)
    if (!to) { setDead(true); return }
    try {
      if (share.contentType === 'POST' || share.contentType === 'REEL') {
        const o = await api.share.optionsOrNull(share.contentType, share.contentId)     // re-check at tap time (§21)
        if (o && !o.shareable && DEAD.has(o.reason)) { setDead(true); return }
      }
    } catch { /* offline: let the destination page decide */ }
    navigate(to)
  }
  const a = share.author
  const ratio = share.aspectRatio || (share.width && share.height ? share.width / share.height : null)
  const caption = share.caption || ''
  const label = `${t(LABEL[share.contentType] || 'sh.card.post')}${a ? ` — ${a.full}` : ''}${caption ? `: ${caption}` : ''}`
  return (
    <button type="button" className="chs-card" onClick={open} aria-label={label}>
      <span className="chs-head">
        {a && <Avatar size={24} src={a.profileImage} initials={a.initials} color={a.avc}/>}
        <span className="chs-who" dir="auto">{a?.full || ''}</span>
        <span className="chs-kind">{t(LABEL[share.contentType] || 'sh.card.post')}</span>
      </span>
      {(share.thumbnailUrl || ratio) && (
        <span className="chs-media" style={{ aspectRatio: ratio ? String(Math.max(0.45, Math.min(2.2, ratio))) : '16 / 9' }}>
          {share.thumbnailUrl && <img src={share.thumbnailUrl} alt="" loading="lazy" decoding="async"/>}
          {share.contentType === 'REEL' && <span className="chs-play" aria-hidden="true"><Icon name="play" className="sm"/>{share.durationMs ? <i>{clock(share.durationMs)}</i> : null}</span>}
          {share.carouselCount > 1 && <span className="chs-count" aria-hidden="true">1/{share.carouselCount}</span>}
        </span>
      )}
      {caption && <span className="chs-cap" dir="auto">{caption}</span>}
    </button>
  )
}
