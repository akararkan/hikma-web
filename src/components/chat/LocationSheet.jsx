/* =========================================================
   LocationSheet — "Send location" (spec §6.1–6.3, §6.7).
   ---------------------------------------------------------
   Two modes behind one sheet:
     · Send current location — a single pin, sent once;
     · Share live location   — 15 min / 1 h / 8 h (1 hour default), with a clear "who will see it / when it ends"
       confirmation, a first-time group reminder, and — on the web — the honest note that it only runs while this tab
       stays open (the persistent banner and Stop / Stop all are in LiveShareBanner).

   Permission states are all handled: not asked yet (explain, then the browser prompt), denied (explain what is lost; the
   pin can still be placed by typing coordinates), no support, GPS off / unavailable, poor accuracy (> 100 m: a visible
   warning and an explicit "Send anyway"). The position can be nudged or typed. "Approximate" rounds to ~100 m and is
   labelled as such on the message. Blue and red only — never yellow.

   Coordinates are personal data: nothing is logged or stored here.
   ========================================================= */
import React from 'react'
import { Icon, showToast } from '../ui.jsx'
import { api } from '../../api/index.js'
import { isFeatureOff } from '../../api/chatMedia.js'
import { chatError } from './chatErrors.js'
import { chatText } from '../../lib/chatMedia.js'
import { currentVideoLang } from '../../lib/videoLimit.js'
import {
  LIVE_DURATIONS, DEFAULT_LIVE_SECONDS, POOR_ACCURACY_M, validCoords, parseCoord, roundApprox, accuracyTier, formatCoords, clockTime,
} from '../../lib/geo.js'
import { TileMap } from './LocationCards.jsx'
import { track as trackShare } from './liveShare.js'
import { TILES_ENABLED } from '../../lib/mapConfig.js'

const REMINDER_KEY = 'ika.chat.liveGroupReminder'
const NUDGE = 0.0001                                  // ≈ 11 m

const tx = (k, p) => chatText(k, p, currentVideoLang())

export function LocationSheet({ conversation, replyToId, onClose, onSent }) {
  const isGroup = !!conversation?.isGroup
  const [tab, setTab] = React.useState('now')                         // 'now' | 'live'
  const [perm, setPerm] = React.useState('unknown')                   // unknown | prompt | granted | denied | unsupported
  const [locating, setLocating] = React.useState(false)
  const [problem, setProblem] = React.useState(null)                  // 'UNAVAILABLE' | 'TIMEOUT' | null
  const [fix, setFix] = React.useState(null)                          // { lat, lng, acc }
  const [typed, setTyped] = React.useState({ lat: '', lng: '' })
  const [approx, setApprox] = React.useState(false)
  const [name, setName] = React.useState('')
  const [caption, setCaption] = React.useState('')
  const [seconds, setSeconds] = React.useState(DEFAULT_LIVE_SECONDS)
  const [poorOk, setPoorOk] = React.useState(false)
  const [groupOk, setGroupOk] = React.useState(() => {
    try { return localStorage.getItem(REMINDER_KEY) === '1' } catch { return false }
  })
  const [busy, setBusy] = React.useState(false)
  const [endsAt, setEndsAt] = React.useState(null)
  const [now, setNow] = React.useState(() => Date.now())          // the "until 14:52" line; refreshed while the sheet is open
  React.useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])

  const locate = React.useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) { setPerm('unsupported'); return }
    setLocating(true); setProblem(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const c = pos.coords
        setFix({ lat: c.latitude, lng: c.longitude, acc: c.accuracy })
        setTyped({ lat: c.latitude.toFixed(5), lng: c.longitude.toFixed(5) })
        setPerm('granted'); setLocating(false); setPoorOk(false)
      },
      (err) => {
        setLocating(false)
        if (err?.code === 1) setPerm('denied')
        else setProblem(err?.code === 3 ? 'TIMEOUT' : 'UNAVAILABLE')       // 2 = position unavailable (GPS / services off)
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 0 },
    )
  }, [])

  /* Permission state first, so an already-granted person never sees an explainer. */
  React.useEffect(() => {
    let alive = true
    if (!navigator.geolocation) { setPerm('unsupported'); return undefined }
    navigator.permissions?.query?.({ name: 'geolocation' }).then(r => {
      if (!alive) return
      setPerm(r.state === 'granted' ? 'granted' : r.state === 'denied' ? 'denied' : 'prompt')
      if (r.state === 'granted') locate()
    }).catch(() => { if (alive) setPerm('prompt') })
    return () => { alive = false }
  }, [locate])

  React.useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose?.() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, busy])

  /* The position the sheet would send: the typed values win (the person may have nudged or typed them). */
  const lat = parseCoord(typed.lat)
  const lng = parseCoord(typed.lng)
  const acc = fix && Math.abs(fix.lat - lat) < 1e-9 && Math.abs(fix.lng - lng) < 1e-9 ? fix.acc : undefined   // accuracy only describes the device's own fix
  const valid = validCoords(lat, lng, acc)
  const tier = accuracyTier(acc)
  const poor = tier === 'poor' && !approx
  const moved = fix && valid && (Math.abs(fix.lat - lat) > 1e-9 || Math.abs(fix.lng - lng) > 1e-9)

  const nudge = (dLat, dLng) => {
    if (!valid) return
    setTyped({ lat: (lat + dLat).toFixed(5), lng: (lng + dLng).toFixed(5) })
  }

  const who = isGroup ? `${conversation?.memberCount ?? ''} people in this group`.trim() : (conversation?.displayTitle || 'this chat')
  const groupSize = conversation?.memberCount || 0
  const needsReminder = tab === 'live' && isGroup && !groupOk
  const blockedBySize = tab === 'live' && isGroup && groupSize > 50

  const sendPin = async () => {
    const body = {
      clientNonce: api.chat.newNonce(), latitude: approx ? roundApprox(lat) : lat, longitude: approx ? roundApprox(lng) : lng,
      accuracyMeters: acc ?? undefined, approximate: approx, name: name.trim() || undefined, caption: caption.trim() || undefined,
    }
    try {
      const msg = await api.chatMedia.sendLocation(conversation.id, body)
      onSent?.(msg)
    } catch (e) {
      if (!isFeatureOff(e)) throw e
      // Static locations switched off server-side: the plain LOCATION message still works.
      const msg = await api.chat.messages.send(conversation.id, {
        clientNonce: body.clientNonce, type: 'LOCATION', replyToId: replyToId ?? undefined,
        location: { latitude: body.latitude, longitude: body.longitude, name: body.name, live: false },
      })
      onSent?.(msg)
    }
  }

  const startLive = async () => {
    const view = await api.chatMedia.live.start(conversation.id, {
      latitude: approx ? roundApprox(lat) : lat, longitude: approx ? roundApprox(lng) : lng,
      accuracyMeters: acc ?? undefined, durationSeconds: seconds, approximate: approx, caption: caption.trim() || undefined,
    })
    trackShare(view, { title: conversation?.displayTitle || '', approximate: approx })
    setEndsAt(view?.endsAt || null)
    onSent?.(null)
  }

  const submit = async () => {
    if (busy || !valid) return
    if (needsReminder) return
    if (poor && !poorOk) { setPoorOk(true); return }                  // the first press shows the warning, the second sends
    setBusy(true)
    try {
      if (tab === 'now') await sendPin()
      else await startLive()
      showToast(tab === 'now' ? 'Location sent' : 'Live location started')
      onClose?.()
    } catch (e) {
      showToast(chatError(e, 'Could not send the location'))
    } finally { setBusy(false) }
  }

  const ackGroup = () => {
    try { localStorage.setItem(REMINDER_KEY, '1') } catch { /* noop */ }
    setGroupOk(true)
  }

  return (
    <div className="ch-modal-overlay" role="dialog" aria-modal="true" aria-label="Send location"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose?.() }}>
      <div className="ch-modal fm-modal ls-modal">
        <div className="ch-modal-head">
          <h3><Icon name="pin" className="sm"/>Location</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close" disabled={busy}><Icon name="close" className="sm"/></button>
        </div>

        <div className="ch-modal-body fm-modal-body">
          <div className="pc-kinds" role="tablist" aria-label="How to share">
            <button role="tab" aria-selected={tab === 'now'} className={'pc-kind' + (tab === 'now' ? ' on' : '')} onClick={() => setTab('now')}>
              <Icon name="pin" className="sm"/><span className="pc-kind-l">Send current location</span>
              <span className="pc-kind-h">A pin, sent once. It does not move.</span>
            </button>
            <button role="tab" aria-selected={tab === 'live'} className={'pc-kind' + (tab === 'live' ? ' on' : '')} onClick={() => setTab('live')}>
              <Icon name="eye" className="sm"/><span className="pc-kind-l">Share live location</span>
              <span className="pc-kind-h">Updates while you share.</span>
            </button>
          </div>

          {/* Permission + state */}
          {perm === 'unsupported' && (
            <p className="ls-note" role="alert">This browser cannot read your location. You can still place a pin by typing coordinates.</p>
          )}
          {perm === 'prompt' && !fix && (
            <div className="ls-explain">
              <p>Nibras uses your location only to build this message. It is not used for anything else, and it is never stored as a trail.</p>
              <button type="button" className="btn btn-primary" onClick={locate} disabled={locating}>
                <Icon name="pin" className="xs"/>{locating ? 'Finding you…' : 'Use my location'}
              </button>
            </div>
          )}
          {perm === 'denied' && (
            <p className="ls-note" role="alert">
              Location access is blocked, so we can&apos;t find you automatically. Allow it from the lock icon in the address
              bar, then press <b>Try again</b> — or type the coordinates of the place below.
              <button type="button" className="fm-btn" onClick={locate}>Try again</button>
            </p>
          )}
          {problem && (
            <p className="ls-note" role="alert">
              {problem === 'TIMEOUT' ? 'Finding your position is taking too long.' : 'Your position is unavailable — location services may be off.'}
              <button type="button" className="fm-btn" onClick={locate}>Try again</button>
            </p>
          )}

          {/* Map / coordinates */}
          {(fix || valid) && (
            <div className="ls-map">
              {valid && <TileMap lat={lat} lng={lng} accuracy={approx ? 0 : acc}/>}
              <div className="ls-co">
                <span>{valid ? formatCoords(approx ? roundApprox(lat) : lat, approx ? roundApprox(lng) : lng, approx ? 3 : 5) : ''}</span>
                {Number.isFinite(acc) && !approx && <span className={'ls-acc' + (tier === 'poor' ? ' poor' : '')}>±{Math.round(acc)} m</span>}
                {approx && <span className="ls-acc">{tx('chat.location.approximate')}</span>}
                {moved && <span className="ls-acc">moved by hand</span>}
              </div>
              {!TILES_ENABLED && (
                <div className="ls-ring" aria-hidden="true"><span style={{ '--w': `${Math.min(100, Math.max(6, (acc || 0) / 5))}%` }}/></div>
              )}
            </div>
          )}

          <div className="fm-form">
            <div className="pc-two">
              <label className="fm-field"><span>Latitude</span>
                <input className="field" inputMode="decimal" value={typed.lat} onChange={e => setTyped(t => ({ ...t, lat: e.target.value }))} placeholder="36.19120"/></label>
              <label className="fm-field"><span>Longitude</span>
                <input className="field" inputMode="decimal" value={typed.lng} onChange={e => setTyped(t => ({ ...t, lng: e.target.value }))} placeholder="44.00920"/></label>
            </div>
            <div className="ls-nudge" role="group" aria-label="Move the pin by about 10 metres">
              <button type="button" className="fm-btn" onClick={() => nudge(NUDGE, 0)} aria-label="Move north"><Icon name="chevup" className="xs"/>N</button>
              <button type="button" className="fm-btn" onClick={() => nudge(-NUDGE, 0)} aria-label="Move south"><Icon name="chevdown" className="xs"/>S</button>
              <button type="button" className="fm-btn" onClick={() => nudge(0, NUDGE)} aria-label="Move east"><Icon name="chevright" className="xs"/>E</button>
              <button type="button" className="fm-btn" onClick={() => nudge(0, -NUDGE)} aria-label="Move west"><Icon name="chevleft" className="xs"/>W</button>
              {fix && <button type="button" className="fm-btn" onClick={locate} disabled={locating}><Icon name="refresh" className="xs"/>My position</button>}
            </div>

            {tab === 'now' && (
              <label className="fm-field"><span>Place name <small>optional</small></span>
                <input className="field" maxLength={120} value={name} dir="auto" onChange={e => setName(e.target.value)}/></label>
            )}
            <label className="fm-field"><span>Caption <small>optional</small></span>
              <input className="field" maxLength={200} value={caption} dir="auto" onChange={e => setCaption(e.target.value)}/></label>

            <div className="ci-row">
              <Icon name="eyeoff"/>
              <div className="ci-row-body">
                <div className="ci-row-title">Approximate only</div>
                <div className="ci-row-sub">Rounds to about 100 m. The message says it is approximate.</div>
              </div>
              <button type="button" className={'ci-switch' + (approx ? ' on' : '')} role="switch" aria-checked={approx}
                aria-label="Approximate location only" onClick={() => setApprox(v => !v)}><span/></button>
            </div>
          </div>

          {tab === 'live' && (
            <div className="ls-live">
              <div className="fm-field"><span>For how long</span>
                <div className="ls-durs" role="radiogroup" aria-label="Duration">
                  {LIVE_DURATIONS.map(d => (
                    <button key={d.seconds} type="button" role="radio" aria-checked={seconds === d.seconds}
                      className={'ls-dur' + (seconds === d.seconds ? ' on' : '')} onClick={() => setSeconds(d.seconds)}>{d.label}</button>
                  ))}
                </div>
              </div>
              <p className="ls-who" role="status">
                <Icon name="users" className="xs"/>
                <span><b dir="auto"><bdi>{who}</bdi></b> will see where you are until <b>{clockTime(new Date(now + seconds * 1000).toISOString())}</b>
                  {endsAt ? '' : '. You can stop at any time.'}</span>
              </p>
              <p className="ls-note">On the web, live location only updates while this tab stays open. A banner stays on screen while you are sharing.</p>
              {blockedBySize && <p className="ls-note" role="alert">{tx('chat.live.group_too_large')}</p>}
              {needsReminder && !blockedBySize && (
                <div className="ls-explain" role="alert">
                  <p><b>Everyone in this group can see your live location</b> — {groupSize || 'many'} people. You can stop at any time from the banner.</p>
                  <button type="button" className="btn" onClick={ackGroup}>I understand</button>
                </div>
              )}
            </div>
          )}

          {poor && (
            <p className={'ls-note' + (poorOk ? ' strong' : '')} role="alert">
              The accuracy is only about ±{Math.round(acc)} m (worse than {POOR_ACCURACY_M} m) — the pin may be in the wrong place.
              {poorOk ? ' Press again to send anyway.' : ''}
            </p>
          )}

          <div className="fm-actions">
            <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={submit}
              disabled={busy || !valid || needsReminder || blockedBySize}>
              <Icon name="send" className="xs"/>
              {busy ? 'Sending…' : poor && !poorOk ? 'Review accuracy' : poor ? 'Send anyway' : tab === 'now' ? 'Send location' : 'Start sharing'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default LocationSheet
