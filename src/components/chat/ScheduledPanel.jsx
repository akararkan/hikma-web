/* =========================================================
   ScheduledPanel — this conversation's send-later queue.
   ---------------------------------------------------------
   The rows are Postgres, not the message log: a scheduled message
   does not exist in the timeline until a poller fires it (~15s
   granularity) through the NORMAL send path, so it gets the same
   permission checks, idempotency, fan-out and realtime as a live
   send. Two consequences the copy has to carry:

   · the fire time is approximate (the poll interval), and
   · permission is re-checked AT FIRE TIME — a message queued
     before you were blocked, removed or restricted lands FAILED
     rather than sneaking through a closed door. Only permission
     and validation failures are terminal; a rate limit or a
     datastore blip leaves the row PENDING for the next poll.
   ========================================================= */
import React from 'react'
import { Icon } from '../ui.jsx'
import { EmptyState } from '../states.jsx'
import { uiConfirm } from '../Dialog.jsx'
import { validateScheduleTime, toLocalInputValue, fromLocalInputValue } from '../../lib/chatExtras.js'

/** ISO → "Tomorrow 09:00" / "Thu 14:30" / "3 Sep 14:30". */
function whenLabel(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return `Today ${time}`
  const t = new Date(now); t.setDate(t.getDate() + 1)
  if (d.toDateString() === t.toDateString()) return `Tomorrow ${time}`
  if (d - now < 7 * 86400000 && d > now) {
    return `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${time}`
  }
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${time}`
}

const STATUS_COPY = {
  PENDING:   { label: 'Queued',   tone: '' },
  SENT:      { label: 'Sent',     tone: 'ok' },
  CANCELLED: { label: 'Cancelled', tone: '' },
  FAILED:    { label: 'Failed',   tone: 'bad' },
}

/** Inline edit (time + text). There is no edit endpoint: the page cancels and re-schedules (api.chat.scheduled.reschedule). */
function EditRow({ row, onSave, onDone }) {
  const [when, setWhen] = React.useState(() => toLocalInputValue(row.scheduledAt))
  const [body, setBody] = React.useState(row.body || '')
  const [err, setErr] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const save = async () => {
    const iso = fromLocalInputValue(when)
    const problem = validateScheduleTime(iso)
    if (problem) { setErr(problem); return }
    if (row.type === 'TEXT' && !body.trim()) { setErr('Write something to send.'); return }
    setBusy(true)
    const ok = await onSave(row, { scheduledAt: iso, body: row.type === 'TEXT' ? body.trim() : undefined })
    setBusy(false)
    if (ok) onDone()
  }
  return (
    <div className="ch-schededit">
      <input type="datetime-local" className="field" aria-label="New time" value={when} onChange={(e) => setWhen(e.target.value)}/>
      {row.type === 'TEXT' && (
        <textarea className="field" aria-label="Message" rows={2} value={body} onChange={(e) => setBody(e.target.value)} dir="auto"/>
      )}
      {err && <p className="ev-err" role="alert">{err}</p>}
      <div className="ev-actions">
        <button type="button" className="btn btn-ghost" onClick={onDone} disabled={busy}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </div>
  )
}

export function ScheduledPanel({ rows = [], onClose, onCancel, onEdit, title = 'Scheduled', convoTitle, onOpenConversation }) {
  const [editingId, setEditingId] = React.useState(null)
  React.useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const drop = async (row) => {
    const ok = await uiConfirm({
      title: 'Cancel this scheduled message?',
      message: 'It will not be sent. You can always write it again.',
      danger: true,
      confirmLabel: 'Cancel it',
    })
    if (ok) onCancel?.(row.id)
  }

  return (
    <div className="ch-search ch-sched" role="region" aria-label="Scheduled messages">
      <div className="ch-search-head">
        <h3><Icon name="calendar" className="sm"/>{title}</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Close scheduled messages" title="Close">
          <Icon name="close" className="sm"/>
        </button>
      </div>

      <div className="ch-search-body">
        {rows.length === 0 ? (
          <EmptyState
            icon="calendar"
            title="Nothing scheduled"
            sub="Hold the send button — or use the clock in the composer — to pick a time."
          />
        ) : (
          <>
            <p className="ch-search-hint">
              Queued messages are sent through the normal path, so permission is
              re-checked when they fire. Times are approximate to about 15 seconds.
            </p>
            {rows.map(row => {
              const st = STATUS_COPY[row.status] || STATUS_COPY.PENDING
              return (
                <div key={row.id} className="ch-schedrow">
                  <div className="ch-schedrow-main">
                    <div className="ch-schedrow-when">
                      <Icon name="clock" className="xs"/>
                      {whenLabel(row.scheduledAt)}
                      {/* PENDING is the norm and the time already says it —
                          only the outcomes get a tag. */}
                      {row.status !== 'PENDING' && (
                        <span className={'ch-schedrow-tag ' + st.tone}>{st.label}</span>
                      )}
                    </div>
                    {convoTitle && row.conversationId && (
                      <button type="button" className="ch-schedrow-convo" onClick={() => onOpenConversation?.(row.conversationId)}>
                        {convoTitle(row) || 'Open conversation'}
                      </button>
                    )}
                    <div className="ch-schedrow-body" dir="auto">
                      {row.body || { IMAGE: 'Photo', VIDEO: 'Video', VOICE: 'Voice message', FILE: 'File' }[row.type] || 'Message'}
                    </div>
                    {editingId === row.id && (
                      <EditRow row={row} onSave={onEdit} onDone={() => setEditingId(null)}/>
                    )}
                  </div>
                  {row.pending && onEdit && editingId !== row.id && (
                    <button type="button" className="ch-schedrow-x" onClick={() => setEditingId(row.id)}
                      aria-label="Edit this scheduled message" title="Edit">
                      <Icon name="edit" className="sm"/>
                    </button>
                  )}
                  {row.pending && (
                    <button type="button" className="ch-schedrow-x" onClick={() => drop(row)}
                      aria-label="Cancel this scheduled message" title="Cancel">
                      <Icon name="trash" className="sm"/>
                    </button>
                  )}
                </div>
              )
            })}
          </>
        )}
      </div>
    </div>
  )
}

export default ScheduledPanel
