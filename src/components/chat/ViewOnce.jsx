/* =========================================================
   View-once photo / voice bubbles, and the placeholder for media whose bytes are gone
   (backend docs/chat/CHAT_MEDIA_LOCATION.md §15.1–15.2).

   View once: no URL ever rides on the ref. The recipient taps "Open" → POST …/view-once/open → a URL that lives
   60 s, shown in a full-screen viewer (photo) or a single-play player (voice). Closing it ends it: the server already
   counted the open. Honest limit, said on the bubble and the viewer: a screenshot or another camera can't be
   prevented. The sender sees "View once" / "Opened" (≥ 1 recipient), never the content again.
   ========================================================= */
import React from 'react'
import { Icon, showToast } from '../ui.jsx'
import { api } from '../../api/index.js'
import { useModalFocus } from '../../lib/useModalFocus.js'
import { goneMediaText, viewOnceErrorStatus, viewOnceView, VIEW_ONCE_LABEL } from '../../lib/chatExtras.js'

/** "File deleted" / "Voice message deleted" / "This file can't be shown" — keeps the bubble's text and layout. */
export function GoneMedia({ media }) {
  return (
    <div className="ch-gone" role="note">
      <Icon name="trash" className="xs"/>
      <span>{goneMediaText(media)}</span>
    </div>
  )
}

function ViewOnceViewer({ opened, onClose }) {
  const ref = React.useRef(null)
  useModalFocus(ref, '.vo-close')
  React.useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const isVoice = opened.kind === 'VOICE'
  const block = (e) => e.preventDefault()   // no "Save image as…" — the honest label still says screenshots can't be stopped
  return (
    <div className="vo-backdrop" role="dialog" aria-modal="true" aria-label={isVoice ? 'View-once voice message' : 'View-once photo'}
      ref={ref} onClick={onClose}>
      <div className="vo-sheet" onClick={(e) => e.stopPropagation()} onContextMenu={block}>
        <button type="button" className="vo-close" onClick={onClose} aria-label="Close">
          <Icon name="close" className="sm"/>
        </button>
        {isVoice ? (
          <audio className="vo-audio" src={opened.url} autoPlay controls controlsList="nodownload noplaybackrate"/>
        ) : (
          <img className="vo-img" src={opened.url} alt="View-once photo" draggable={false}
            width={opened.width || undefined} height={opened.height || undefined}/>
        )}
        <p className="vo-note">{VIEW_ONCE_LABEL}</p>
      </div>
    </div>
  )
}

/** One view-once ref inside a bubble. `mine` = I sent it. */
export function ViewOnceMedia({ media, mine }) {
  const [status, setStatus] = React.useState(null)        // local override after an open / a refused open
  const [busy, setBusy] = React.useState(false)
  const [opened, setOpened] = React.useState(null)
  const view = viewOnceView({ ...media, viewOnceStatus: status || media.viewOnceStatus }, { mine })

  const open = async () => {
    if (!view.canOpen || busy || !media.attachmentId) return
    setBusy(true)
    try {
      const res = await api.chatMedia.viewOnceOpen(media.attachmentId)
      setOpened({ url: res?.url, kind: res?.kind || media.kind, width: res?.width, height: res?.height })
      setStatus('OPENED')                       // counted server-side the moment the URL was issued
    } catch (e) {
      const s = viewOnceErrorStatus(e)
      if (s) setStatus(s)
      showToast(s === 'OPENED' ? "You've already opened this view-once message."
        : s === 'EXPIRED' ? 'This view-once message has expired.'
        : (e?.message || "Couldn't open it. Try again."))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className={`vo-chip vo-${view.state}`} onClick={open} disabled={!view.canOpen || busy}
        aria-label={`${view.label}. ${VIEW_ONCE_LABEL}`} title={VIEW_ONCE_LABEL}>
        <span className="vo-ring" aria-hidden="true">1</span>
        <span className="vo-text">{busy ? 'Opening…' : view.label}</span>
      </button>
      {opened?.url && <ViewOnceViewer opened={opened} onClose={() => setOpened(null)}/>}
    </>
  )
}

export default ViewOnceMedia
