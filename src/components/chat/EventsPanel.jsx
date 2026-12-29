/* =========================================================
   Group events and meeting points (backend docs/chat/CHAT_GROUPS.md §11).

   A modal over the thread: the group's upcoming events (and, on demand, past ones), each with its RSVP control,
   attendee counts, reminder, place and — for the organiser or an admin — Edit / Cancel. A create / edit form sits in
   the same dialog. Realtime `group.event` frames re-read the list (their broadcast copy has no `myResponse`).

   Places are personal data: shown to members only, never logged; "Use my location" asks the browser once.
   ========================================================= */
import React from 'react'
import { Icon, showToast } from '../ui.jsx'
import { Loader, EmptyState } from '../states.jsx'
import { uiConfirm } from '../Dialog.jsx'
import { api } from '../../api/index.js'
import { useChat } from '../../context/ChatContext.jsx'
import { useModalFocus } from '../../lib/useModalFocus.js'
import { chatError } from './chatErrors.js'
import {
  REMIND_OPTIONS, rsvpChoices, eventCountsLabel, eventPhase,
} from '../../lib/chatEventsModel.js'
import { validateEventForm, toLocalInputValue, fromLocalInputValue } from '../../lib/chatExtras.js'
import { mapsUrl, formatCoords } from '../../lib/geo.js'
import { MAPS_LINK_TEMPLATE } from '../../lib/mapConfig.js'

const RSVP_LABEL = { GOING: 'Going', MAYBE: 'Maybe', NOT_GOING: "Can't go", CONFIRMED: "I'll be there" }
const REMIND_LABEL = { 0: 'No reminder', 10: '10 minutes before', 30: '30 minutes before', 60: '1 hour before', 1440: '1 day before' }
const PHASE_LABEL = { upcoming: 'Upcoming', live: 'Happening now', ended: 'Ended', cancelled: 'Cancelled', active: 'Meeting point' }

function whenText(ev) {
  if (!ev.startsAt) return ''
  const opts = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
  const start = new Date(ev.startsAt).toLocaleString(undefined, opts)
  if (!ev.endsAt) return start
  const end = new Date(ev.endsAt)
  const sameDay = new Date(ev.startsAt).toDateString() === end.toDateString()
  return `${start} – ${sameDay ? end.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : end.toLocaleString(undefined, opts)}`
}

const emptyForm = () => ({
  kind: 'EVENT', title: '', description: '', startsAt: '', endsAt: '', remindMinutesBefore: 30,
  placeName: '', lat: '', lng: '',
})

function formFromEvent(ev) {
  return {
    kind: ev.kind, title: ev.title, description: ev.description,
    startsAt: ev.startsAt ? toLocalInputValue(ev.startsAt) : '',
    endsAt: ev.endsAt ? toLocalInputValue(ev.endsAt) : '',
    remindMinutesBefore: ev.remindMinutesBefore ?? 30,
    placeName: ev.place?.name || '', lat: ev.place ? String(ev.place.latitude) : '', lng: ev.place ? String(ev.place.longitude) : '',
  }
}

/** Form state → API payload (ISO instants; place only when both coordinates are filled). */
function payloadOf(f) {
  const hasPlace = f.lat !== '' && f.lng !== ''
  return {
    kind: f.kind,
    title: f.title.trim(),
    description: f.description.trim(),
    startsAt: f.kind === 'EVENT' ? fromLocalInputValue(f.startsAt) : undefined,
    endsAt: f.kind === 'EVENT' ? (fromLocalInputValue(f.endsAt) || null) : undefined,
    remindMinutesBefore: f.kind === 'EVENT' ? Number(f.remindMinutesBefore) : undefined,
    place: hasPlace ? { latitude: Number(f.lat), longitude: Number(f.lng), name: f.placeName.trim() || undefined } : null,
  }
}

function EventForm({ initial, onCancel, onSubmit, busy }) {
  const [f, setF] = React.useState(initial)
  const [err, setErr] = React.useState(null)
  const [locating, setLocating] = React.useState(false)
  const set = (k) => (e) => setF(prev => ({ ...prev, [k]: e.target.value }))

  const useMyLocation = () => {
    if (!navigator.geolocation) { setErr('Location is not available in this browser.'); return }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false)
        setF(prev => ({ ...prev, lat: pos.coords.latitude.toFixed(6), lng: pos.coords.longitude.toFixed(6) }))
      },
      () => { setLocating(false); setErr("Couldn't get your location. You can type the coordinates instead.") },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    )
  }

  const submit = (e) => {
    e.preventDefault()
    const body = payloadOf(f)
    const problem = validateEventForm(body)
    if (problem) { setErr(problem); return }
    setErr(null)
    onSubmit(body)
  }

  const isEvent = f.kind === 'EVENT'
  return (
    <form className="ev-form" onSubmit={submit} noValidate>
      <fieldset className="ev-kind" disabled={!!initial.id}>
        <legend className="sr-only">Kind</legend>
        <label><input type="radio" name="ev-kind" value="EVENT" checked={isEvent} onChange={set('kind')}/>Event</label>
        <label><input type="radio" name="ev-kind" value="MEETING_POINT" checked={!isEvent} onChange={set('kind')}/>Meeting point</label>
      </fieldset>
      <label className="ev-field">Title
        <input className="field" value={f.title} maxLength={120} onChange={set('title')} required dir="auto"/>
      </label>
      <label className="ev-field">Description <span className="ev-opt">(optional)</span>
        <textarea className="field" value={f.description} maxLength={1000} rows={3} onChange={set('description')} dir="auto"/>
      </label>
      {isEvent && (
        <div className="ev-row">
          <label className="ev-field">Starts
            <input className="field" type="datetime-local" value={f.startsAt} onChange={set('startsAt')} required/>
          </label>
          <label className="ev-field">Ends <span className="ev-opt">(optional)</span>
            <input className="field" type="datetime-local" value={f.endsAt} min={f.startsAt || undefined} onChange={set('endsAt')}/>
          </label>
        </div>
      )}
      {isEvent && (
        <label className="ev-field">Reminder
          <select className="ci-select" value={String(f.remindMinutesBefore)} onChange={set('remindMinutesBefore')}>
            {REMIND_OPTIONS.map(m => <option key={m} value={String(m)}>{REMIND_LABEL[m]}</option>)}
          </select>
        </label>
      )}
      <div className="ev-field">
        <span>Place {isEvent && <span className="ev-opt">(optional)</span>}</span>
        <input className="field" placeholder="Name, e.g. Central library" value={f.placeName} onChange={set('placeName')} dir="auto"
          aria-label="Place name"/>
        <div className="ev-row">
          <input className="field" inputMode="decimal" placeholder="Latitude" aria-label="Latitude" value={f.lat} onChange={set('lat')}/>
          <input className="field" inputMode="decimal" placeholder="Longitude" aria-label="Longitude" value={f.lng} onChange={set('lng')}/>
          <button type="button" className="btn btn-ghost" onClick={useMyLocation} disabled={locating}>
            <Icon name="pin" className="xs"/>{locating ? 'Locating…' : 'Use my location'}
          </button>
        </div>
        <span className="ev-hint">Only members of this group see the place.</span>
      </div>
      {err && <p className="ev-err" role="alert">{err}</p>}
      <div className="ev-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Back</button>
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : initial.id ? 'Save changes' : 'Create'}</button>
      </div>
    </form>
  )
}

function EventCard({ ev, highlight, onRsvp, onEdit, onCancel, busy }) {
  const phase = eventPhase(ev)
  const open = phase !== 'cancelled' && phase !== 'ended'
  const ref = React.useRef(null)
  React.useEffect(() => { if (highlight) ref.current?.scrollIntoView?.({ block: 'center' }) }, [highlight])
  return (
    <article ref={ref} className={`ev-card ev-${phase}${highlight ? ' ev-focus' : ''}`} aria-label={ev.title}>
      <header className="ev-card-head">
        <Icon name={ev.isMeetingPoint ? 'pin' : 'calendar'} className="sm"/>
        <h4 dir="auto">{ev.title}</h4>
        <span className={`ev-phase ev-phase-${phase}`}>{PHASE_LABEL[phase] || ''}</span>
      </header>
      {!ev.isMeetingPoint && <div className="ev-when"><Icon name="clock" className="xs"/>{whenText(ev)}</div>}
      {ev.description && <p className="ev-desc" dir="auto">{ev.description}</p>}
      {ev.place && (
        <div className="ev-place">
          <Icon name="pin" className="xs"/>
          <span dir="auto">{ev.place.name || formatCoords(ev.place.latitude, ev.place.longitude)}</span>
          <a href={mapsUrl(ev.place.latitude, ev.place.longitude, MAPS_LINK_TEMPLATE)} target="_blank" rel="noopener noreferrer">Open in maps</a>
        </div>
      )}
      <div className="ev-counts">{eventCountsLabel(ev)}
        {!ev.isMeetingPoint && ev.remindMinutesBefore ? <span className="ev-remind"> · Reminder {REMIND_LABEL[ev.remindMinutesBefore]?.toLowerCase()}</span> : null}
      </div>
      {open && (
        <div className="ev-rsvp" role="group" aria-label="Your answer">
          {rsvpChoices(ev).map(r => (
            <button key={r} type="button" className={'ev-rsvp-btn' + (ev.myResponse === r ? ' on' : '')}
              aria-pressed={ev.myResponse === r} disabled={busy}
              onClick={() => onRsvp(ev, ev.myResponse === r ? 'NONE' : r)}>
              {RSVP_LABEL[r]}
            </button>
          ))}
        </div>
      )}
      {ev.canEdit && open && (
        <div className="ev-owner">
          <button type="button" className="btn btn-ghost" onClick={() => onEdit(ev)} disabled={busy}>Edit</button>
          <button type="button" className="btn btn-ghost danger" onClick={() => onCancel(ev)} disabled={busy}>Cancel event</button>
        </div>
      )}
    </article>
  )
}

export function EventsPanel({ conversationId, focusEventId = null, startCreating = false, onClose }) {
  const { subscribe } = useChat()
  const [rows, setRows] = React.useState(null)
  const [past, setPast] = React.useState(false)
  const [editing, setEditing] = React.useState(() => (startCreating ? {} : null))     // null | {} (new) | event
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState(null)
  const ref = React.useRef(null)
  useModalFocus(ref)

  const load = React.useCallback(async () => {
    try {
      const list = await api.chatEvents.list(conversationId, { past })
      /* A system-line link may point at an ended / cancelled event the upcoming list hides — fetch it on its own. */
      if (focusEventId && !list.some(e => e.id === focusEventId)) {
        const one = await api.chatEvents.get(conversationId, focusEventId).catch(() => null)
        if (one) list.unshift(one)
      }
      setRows(list); setError(null)
    } catch (e) { setError(chatError(e, "Couldn't load events")); setRows([]) }
  }, [conversationId, past, focusEventId])

  React.useEffect(() => { load() }, [load])
  React.useEffect(() => subscribe?.((evt) => {
    if (evt?.type === 'group.event' && evt.conversationId === conversationId) load()
  }), [subscribe, conversationId, load])
  React.useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !editing) onClose?.() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, editing])

  const replace = (ev) => setRows(prev => (prev || []).map(r => (r.id === ev.id ? ev : r)))

  const rsvp = async (ev, response) => {
    setBusy(true)
    try { replace(await api.chatEvents.rsvp(conversationId, ev.id, response)) }
    catch (e) { showToast(chatError(e, "Couldn't save your answer"), 'err') }
    finally { setBusy(false) }
  }
  const cancel = async (ev) => {
    const ok = await uiConfirm({
      title: 'Cancel this event?', message: 'Everyone in the group sees that it was cancelled.', danger: true, confirmLabel: 'Cancel event',
    })
    if (!ok) return
    setBusy(true)
    try { await api.chatEvents.cancel(conversationId, ev.id); await load() }
    catch (e) { showToast(chatError(e, "Couldn't cancel the event"), 'err') }
    finally { setBusy(false) }
  }
  const save = async (body) => {
    setBusy(true)
    try {
      if (editing?.id) {
        const patch = { ...body, version: editing.version }
        delete patch.kind                                   // the kind never changes after creation
        replace(await api.chatEvents.update(conversationId, editing.id, patch))
      } else {
        const ev = await api.chatEvents.create(conversationId, body)
        setRows(prev => [ev, ...(prev || [])])
      }
      setEditing(null)
    } catch (e) {
      showToast(e?.status === 409 ? 'This event was changed by someone else. Reload and try again.'
        : chatError(e, "Couldn't save the event"), 'err')
      if (e?.status === 409) load()
    } finally { setBusy(false) }
  }

  return (
    <div className="vo-backdrop ev-backdrop" onClick={onClose}>
      <div className="ev-dialog" role="dialog" aria-modal="true" aria-label="Group events" ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="ch-search-head">
          <h3><Icon name="calendar" className="sm"/>{editing ? (editing.id ? 'Edit event' : 'New event') : 'Events'}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close events" title="Close"><Icon name="close" className="sm"/></button>
        </div>
        <div className="ev-body">
          {editing ? (
            <EventForm initial={editing.id ? { ...formFromEvent(editing), id: editing.id } : emptyForm()}
              busy={busy} onCancel={() => setEditing(null)} onSubmit={save}/>
          ) : (
            <>
              <div className="ev-toolbar">
                <button type="button" className="btn btn-primary" onClick={() => setEditing({})}>
                  <Icon name="compose" className="xs"/>New event or meeting point
                </button>
                <label className="ev-past"><input type="checkbox" checked={past} onChange={(e) => setPast(e.target.checked)}/>Show past and cancelled</label>
              </div>
              {error && <p className="ev-err" role="alert">{error}</p>}
              {rows == null ? <Loader/> : rows.length === 0 ? (
                <EmptyState icon="calendar" title="No events yet" sub="Plan a study circle, a trip, or share a meeting point with the group."/>
              ) : rows.map(ev => (
                <EventCard key={ev.id} ev={ev} highlight={ev.id === focusEventId} busy={busy}
                  onRsvp={rsvp} onEdit={(x) => setEditing(x)} onCancel={cancel}/>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default EventsPanel
