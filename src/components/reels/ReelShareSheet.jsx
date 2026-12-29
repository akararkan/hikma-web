/* =========================================================
   Reels share sheet (spec §7.2):
     top    recent chats — tap to send the reel as a card (its link; the chat renders the preview) in two taps
     second Add to story · Repost (when allowed) · Copy link · QR code · Share via… (Web Share API) · More options
     third  Not interested · Report
   Links look like {origin}/reels/{id}. Sending goes through POST /reels/{id}/share (target CHAT) when the backend has
   it, else each chat gets an ordinary message with the link and the share is recorded the legacy way.
   ========================================================= */
import React from 'react'
import { Icon, Avatar, showToast } from '../ui.jsx'
import { api } from '../../api/index.js'
import { reelText, reelErrorText } from '../../lib/reelFormat.js'
import { ReelSheet } from './ReelSheets.jsx'
import { reelLink } from '../../lib/reelView.js'

export function ReelShareSheet({ reel, lang, perms, isSelf, onClose, onShared, onRepost, onMoreOptions, onNotInterested, onReport, onQr, onStory }) {
  const T = (k) => reelText(k, lang)
  const [chats, setChats] = React.useState(null)
  const [picked, setPicked] = React.useState(() => new Set())
  const [busy, setBusy] = React.useState(false)
  const link = reelLink(reel.id)

  React.useEffect(() => {
    let alive = true
    api.chat.conversations.list({ size: 12 }).then(p => { if (alive) setChats((p?.items || []).filter(c => !c.isSaved && c.myStatus !== 'LEFT')) }).catch(() => { if (alive) setChats([]) })
    return () => { alive = false }
  }, [])

  const toggle = (id) => setPicked(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else if (n.size < 5) n.add(id); return n })

  const sendToChats = async () => {
    if (!picked.size || busy) return
    setBusy(true)
    const ids = [...picked]
    let sent = 0
    try {
      const r = await api.reelsViewer.share(reel.id, { target: 'CHAT', conversationIds: ids })
      if (r?.legacy) {
        for (const cid of ids) {
          try { await api.chat.messages.send(cid, { clientNonce: api.chat.newNonce(), type: 'TEXT', body: link }); sent++ } catch { /* one chat failing does not stop the rest */ }
        }
      } else sent = Array.isArray(r?.sent) ? r.sent.length : ids.length
      if (typeof r?.shares === 'number') onShared?.(r.shares)
      // A chat the reader can no longer post to lands in `failed` with no reason (neutral failure, §2).
      const failed = Array.isArray(r?.failed) ? r.failed.length : 0
      showToast(!sent ? 'Could not send' : failed ? T('partlySent') : T('sent'), sent ? 'ok' : 'err')
      if (sent) onClose()
    } catch (e) { showToast(reelErrorText(e, lang, 'Could not send'), 'err') }
    finally { setBusy(false) }
  }

  const copy = () => {
    navigator.clipboard?.writeText(link).then(() => showToast(T('linkCopied'))).catch(() => {})
    api.reelsViewer.share(reel.id, { target: 'LINK' }).then(r => { if (typeof r?.shares === 'number') onShared?.(r.shares) }).catch(() => {})
  }
  const viaSystem = () => {
    if (navigator.share) {
      navigator.share({ title: 'Nibras', url: link }).then(() => {
        api.reelsViewer.share(reel.id, { target: 'SYSTEM' }).then(r => { if (typeof r?.shares === 'number') onShared?.(r.shares) }).catch(() => {})
      }).catch(() => {})
    } else copy()
  }

  return (
    <ReelSheet title={T('sendTo')} onClose={onClose} wide>
      <div className="rvsh-chats" role="group" aria-label={T('sendTo')}>
        {chats == null ? <div className="rvs-note">…</div>
          : !chats.length ? <div className="rvs-note">{T('noChats')}</div>
          : chats.map(c => {
              const nm = c.isGroup ? (c.title || 'Group') : (c.peer?.full || c.title || 'Chat')
              const on = picked.has(c.id)
              return (
                <button key={c.id} type="button" className={'rvsh-chat' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggle(c.id)}>
                  <span className="rvsh-av">
                    <Avatar initials={(nm || '?').slice(0, 1)} src={c.avatarUrl || c.peer?.profileImage} size={46}/>
                    {on && <span className="rvsh-tick" aria-hidden="true"><Icon name="check" className="xs"/></span>}
                  </span>
                  <bdi dir="auto" className="rvsh-nm">{nm}</bdi>
                </button>
              )
            })}
      </div>
      {picked.size > 0 && (
        <button type="button" className="btn btn-primary rvsh-send" onClick={sendToChats} disabled={busy}>
          <Icon name="send" className="sm"/>{T('send')}
        </button>
      )}
      <div className="rvsh-row">
        {perms.repost && !isSelf && (
          <button type="button" className="rvsh-act" onClick={() => { onClose(); onRepost() }} aria-pressed={!!reel.reposted}>
            <span className="rvsh-ic"><Icon name="repost"/></span>{reel.reposted ? T('undoRepost') : T('repost')}
          </button>
        )}
        {onStory && (
          <button type="button" className="rvsh-act" onClick={onStory}><span className="rvsh-ic"><Icon name="story"/></span>{T('addToStory')}</button>
        )}
        <button type="button" className="rvsh-act" onClick={copy}><span className="rvsh-ic"><Icon name="link"/></span>{T('copyLink')}</button>
        {onQr && (
          <button type="button" className="rvsh-act" onClick={() => { onClose(); onQr() }}><span className="rvsh-ic"><Icon name="qr"/></span>{T('qrCode')}</button>
        )}
        {typeof navigator !== 'undefined' && navigator.share && (
          <button type="button" className="rvsh-act" onClick={viaSystem}><span className="rvsh-ic"><Icon name="share"/></span>{T('shareVia')}</button>
        )}
        <button type="button" className="rvsh-act" onClick={() => { onClose(); onMoreOptions() }}><span className="rvsh-ic"><Icon name="more"/></span>{T('moreOptions')}</button>
      </div>
      {!isSelf && (
        <div className="rvsh-row rvsh-quiet">
          <button type="button" className="rvsh-act" onClick={() => { onClose(); onNotInterested() }}><span className="rvsh-ic"><Icon name="eyeoff"/></span>{T('notInterested')}</button>
          <button type="button" className="rvsh-act danger" onClick={() => { onClose(); onReport() }}><span className="rvsh-ic"><Icon name="flag"/></span>{T('report')}</button>
        </div>
      )}
    </ReelSheet>
  )
}
