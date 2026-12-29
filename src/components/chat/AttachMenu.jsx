/* =========================================================
   AttachMenu — the paperclip menu.
   ---------------------------------------------------------
   Photo or video · Document · Audio file · Location · Poll (groups) · Contact.
   An entry the group's permissions forbid is shown greyed with the reason, never hidden: "why can't I?" is the
   question a hidden item leaves unanswered. The server is still the authority.
   Keyboard: the menu is a real role="menu" with arrow-key roving focus.
   ========================================================= */
import React from 'react'
import { Icon } from '../ui.jsx'
import { Popover } from './Popover.jsx'

export function AttachMenu({
  allowed = { media: true, polls: true }, isGroup = false,
  onPickMedia, onPickFile, onPickAudio, onLocation, onPoll, onContact, onEvent,
}) {
  const [open, setOpen] = React.useState(false)
  const btn = React.useRef(null)
  const list = React.useRef(null)

  const items = [
    { key: 'media', icon: 'image', label: 'Photo or video', hint: 'Up to 10 · videos up to 30 MB', run: onPickMedia, off: allowed.media === false },
    { key: 'file', icon: 'doc', label: 'Document', hint: 'PDF, Office, text, ZIP · up to 50 MB', run: onPickFile, off: allowed.media === false },
    { key: 'audio', icon: 'music', label: 'Audio file', hint: 'Music or a recording — not a voice message', run: onPickAudio, off: allowed.media === false },
    { key: 'loc', icon: 'pin', label: 'Location', hint: 'Send a pin or share live location', run: onLocation, off: allowed.media === false || !onLocation },
    ...(isGroup && onPoll ? [{ key: 'poll', icon: 'qna', label: 'Poll', hint: '2–12 options', run: onPoll, off: allowed.polls === false }] : []),
    /* Group events / meeting points use the poll permission (backend CHAT_GROUPS §11). */
    ...(isGroup && onEvent ? [{ key: 'event', icon: 'calendar', label: 'Event or meeting point', hint: 'Time, place and RSVP', run: onEvent, off: allowed.polls === false }] : []),
    ...(onContact ? [{ key: 'contact', icon: 'user', label: 'Contact', hint: 'A name and number', run: onContact, off: false }] : []),
  ]

  const onKey = (e) => {
    const els = Array.from(list.current?.querySelectorAll('button:not([disabled])') || [])
    const i = els.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') { e.preventDefault(); els[(i + 1) % els.length]?.focus() }
    if (e.key === 'ArrowUp') { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus() }
  }

  return (
    <>
      <button
        type="button" ref={btn}
        className={'ch-cbtn' + (open ? ' on' : '')}
        onClick={() => setOpen(v => !v)}
        aria-label="Attach"
        aria-haspopup="menu" aria-expanded={open}
        title="Attach"
      >
        <Icon name="paperclip"/>
      </button>
      <Popover anchorRef={btn} open={open} onClose={() => setOpen(false)} className="am-pop" role="menu" ariaLabel="Attach" align="start" prefer="top">
        <div className="am-list" ref={list} onKeyDown={onKey}>
          {items.map(it => (
            <button
              key={it.key} type="button" role="menuitem" className="am-item"
              disabled={it.off}
              title={it.off ? 'Not allowed for you in this group' : undefined}
              onClick={() => { setOpen(false); it.run?.() }}
            >
              <span className="am-ico" aria-hidden="true"><Icon name={it.icon}/></span>
              <span className="am-txt">
                <span className="am-label">{it.label}</span>
                <span className="am-hint">{it.off ? (it.key === 'loc' && !onLocation ? 'Not available here' : 'Only admins can do this here') : it.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </Popover>
    </>
  )
}

export default AttachMenu
