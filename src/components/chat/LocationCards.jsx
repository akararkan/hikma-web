/* =========================================================
   Location cards — what a received (or sent) location looks like in a bubble.
   ---------------------------------------------------------
   · StaticLocationCard — a pin: map preview when a tile provider is configured, coordinates otherwise, accuracy and
     "Approximate" / "Unverified" chips, Open in maps, Copy coordinates, Share.
   · LiveLocationCard   — a live share: opens a viewer that follows the sender (GET on open + every ~30 s while it stays
     open — that is what registers the viewer for `live_location.update` pushes), "Updated 12 s ago", remaining time,
     grey "Updated 3 min ago" when stale, "Location unavailable", "Live location ended". Stop watching just closes it.

   The viewer's OWN location is never requested. Notifications elsewhere show only the word "Location".

   MAP PREVIEW: there is no map library and none is added. When the deployment sets VITE_MAP_TILE_URL (a provider the
   owner is entitled to use, e.g. a self-hosted tile server) a plain-<img> tile mosaic is drawn; without it the card
   shows coordinates and an "Open in maps" link. The public openstreetmap.org tile servers must NOT be pointed at here:
   their usage policy forbids app traffic. VITE_MAP_ATTRIBUTION is shown on the preview when set.
   ========================================================= */
import React from 'react'
import { Icon, showToast } from '../ui.jsx'
import { api } from '../../api/index.js'
import { useChat } from '../../context/ChatContext.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { chatText } from '../../lib/chatMedia.js'
import { currentVideoLang } from '../../lib/videoLimit.js'
import {
  tileMosaic, tileUrl, mapsUrl, formatCoords, freshnessOf, updatedAgo, remainingText, accuracyTier,
} from '../../lib/geo.js'
import { stop as stopShare } from './liveShare.js'
import { MAP_TILE_URL, MAP_ATTRIBUTION, MAPS_LINK_TEMPLATE } from '../../lib/mapConfig.js'

const TILE_URL = MAP_TILE_URL
const TILE_ATTRIBUTION = MAP_ATTRIBUTION
const MAPS_TEMPLATE = MAPS_LINK_TEMPLATE
const WATCH_REFRESH_MS = 30_000

const tx = (k, p) => chatText(k, p, currentVideoLang())

/** A tile-mosaic preview centred on the position, or null when no tile provider is configured. */
export function TileMap({ lat, lng, accuracy, height = 150, zoom = 15 }) {
  if (!TILE_URL) return null
  const m = tileMosaic(lat, lng, zoom, 1)
  return (
    <div className="lc-map" style={{ height }} role="img" aria-label={`Map near ${formatCoords(lat, lng, 4)}`}>
      <div className="lc-tiles" style={{ width: m.cols * m.size, transform: `translate(${-m.marker.px}px, ${-m.marker.py}px)` }}>
        {m.tiles.map(t => (
          <img key={`${t.col}-${t.row}`} alt="" loading="lazy" decoding="async" draggable="false"
            src={tileUrl(TILE_URL, t)} width={m.size} height={m.size}
            style={{ left: t.col * m.size, top: t.row * m.size }}/>
        ))}
      </div>
      {accuracy > 0 && <span className="lc-acc" aria-hidden="true" style={{ '--r': `${Math.min(90, Math.max(10, accuracy / 4))}px` }}/>}
      <span className="lc-pin" aria-hidden="true"><Icon name="pin"/></span>
      {TILE_ATTRIBUTION && <span className="lc-attr">{TILE_ATTRIBUTION}</span>}
    </div>
  )
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); showToast('Coordinates copied') }
  catch { showToast('Could not copy — select the numbers instead') }
}

function Actions({ lat, lng, label }) {
  const href = mapsUrl(lat, lng, MAPS_TEMPLATE)
  const canShare = typeof navigator !== 'undefined' && !!navigator.share
  return (
    <div className="lc-actions">
      {href && <a className="lc-act" href={href} target="_blank" rel="noopener noreferrer"><Icon name="external" className="xs"/>{tx('chat.location.open_in_maps')}</a>}
      <button type="button" className="lc-act" onClick={() => copyText(formatCoords(lat, lng))}><Icon name="copy" className="xs"/>{tx('chat.location.copy')}</button>
      {canShare && href && (
        <button type="button" className="lc-act" onClick={() => navigator.share({ title: label || 'Location', url: href }).catch(() => {})}>
          <Icon name="share" className="xs"/>Share
        </button>
      )}
    </div>
  )
}

/** A static pin. */
export function StaticLocationCard({ location }) {
  if (!location) return null
  const { latitude, longitude, name, address, accuracyMeters, approximate, unverified } = location
  const tier = accuracyTier(accuracyMeters)
  return (
    <div className="lc">
      <TileMap lat={latitude} lng={longitude} accuracy={approximate ? 0 : accuracyMeters}/>
      <div className="lc-body">
        <span className="lc-ico" aria-hidden="true"><Icon name="pin"/></span>
        <span className="lc-text">
          <span className="lc-name" dir="auto"><bdi>{name || 'Shared location'}</bdi></span>
          {address && <span className="lc-addr" dir="auto"><bdi>{address}</bdi></span>}
          <span className="lc-co">{formatCoords(latitude, longitude, approximate ? 3 : 5)}</span>
          <span className="lc-chips">
            {approximate && <span className="lc-chip">{tx('chat.location.approximate')}</span>}
            {unverified && <span className="lc-chip warn">{tx('chat.location.unverified')}</span>}
            {!approximate && Number.isFinite(accuracyMeters) && (
              <span className={'lc-chip' + (tier === 'poor' ? ' warn' : '')}>±{Math.round(accuracyMeters)} m</span>
            )}
          </span>
        </span>
      </div>
      <Actions lat={latitude} lng={longitude} label={name}/>
    </div>
  )
}

/** The viewer state of one live session: the position, refreshed by SSE pushes and a ~30 s pull while `open`. */
function useLiveView(sessionId, open) {
  const { subscribe } = useChat()
  const [view, setView] = React.useState(null)
  const [error, setError] = React.useState(null)
  const [now, setNow] = React.useState(() => Date.now())

  React.useEffect(() => {
    if (!open || !sessionId) return undefined
    let alive = true
    const pull = async () => {
      try { const v = await api.chatMedia.live.get(sessionId); if (alive) { setView(v); setError(null) } }
      catch (e) { if (alive) setError(e?.status === 410 ? 'ENDED' : e?.status === 403 || e?.status === 404 ? 'GONE' : 'OFFLINE') }
    }
    pull()
    const poll = setInterval(pull, WATCH_REFRESH_MS)
    const clock = setInterval(() => setNow(Date.now()), 5_000)
    const off = subscribe?.((evt) => {
      if ((evt?.type === 'live_location.update' || evt?.type === 'live_location.ended') && evt.liveLocation?.sessionId === sessionId) {
        setView(evt.liveLocation)
      }
    })
    return () => { alive = false; clearInterval(poll); clearInterval(clock); off?.() }
  }, [open, sessionId, subscribe])

  return { view, error, now }
}

/** A live share. `mine` = I am the sender (offers Stop sharing). */
export function LiveLocationCard({ location, mine = false }) {
  const { user } = useAuth()
  const sessionId = location?.sessionId || null
  const [open, setOpen] = React.useState(false)
  const { view, error, now } = useLiveView(sessionId, open)

  const endsAtMs = Date.parse(view?.endsAt || location?.endsAt || '')
  const ended = error === 'ENDED' || (view && !view.active) || (Number.isFinite(endsAtMs) && endsAtMs <= now && open)
  const pos = view?.position
  const updatedMs = pos?.updatedAt ? Date.parse(pos.updatedAt) : NaN
  const fresh = ended ? 'ENDED' : (pos?.freshness || (Number.isFinite(updatedMs) ? freshnessOf(updatedMs, now) : 'UNAVAILABLE'))
  const sender = mine || (view && user && view.userId === (user.id || user.userId))

  return (
    <div className={'lc lc-live' + (ended ? ' ended' : '')}>
      <div className="lc-body">
        <span className="lc-ico live" aria-hidden="true"><Icon name="pin"/></span>
        <span className="lc-text">
          <span className="lc-name">{ended ? tx('chat.live.ended') : 'Live location'}</span>
          {!ended && Number.isFinite(endsAtMs) && <span className="lc-addr">{remainingText(endsAtMs, now)}</span>}
          {!sessionId && <span className="lc-addr">{tx('chat.live.ended')}</span>}
        </span>
        {!ended && sessionId && (
          <button type="button" className="lc-act" aria-expanded={open} onClick={() => setOpen(o => !o)}>
            {open ? 'Stop watching' : 'View'}
          </button>
        )}
      </div>

      {open && !ended && (
        <div className="lc-viewer">
          {pos && fresh !== 'UNAVAILABLE' ? (
            <>
              <TileMap lat={pos.latitude} lng={pos.longitude} accuracy={pos.accuracyMeters}/>
              <div className={'lc-fresh' + (fresh === 'STALE' ? ' stale' : '')} role="status" aria-live="polite">
                {Number.isFinite(updatedMs) ? updatedAgo(updatedMs, now) : ''}
              </div>
              <div className="lc-co">{formatCoords(pos.latitude, pos.longitude)}</div>
              <Actions lat={pos.latitude} lng={pos.longitude} label="Live location"/>
            </>
          ) : (
            <div className="lc-fresh stale" role="status">
              {error === 'OFFLINE' ? 'Could not reach the server. Retrying…' : 'Location unavailable'}
            </div>
          )}
          {sender && <button type="button" className="lc-act danger" onClick={() => stopShare(sessionId)}>Stop sharing</button>}
        </div>
      )}
    </div>
  )
}

/** The bubble's location renderer: a live share or a static pin. */
export function LocationCard({ location, mine = false }) {
  if (!location) return null
  if (location.live && (location.sessionId || location.endsAt)) return <LiveLocationCard location={location} mine={mine}/>
  return <StaticLocationCard location={location}/>
}

export default LocationCard
