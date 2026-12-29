/* =========================================================
   Live-location SENDER — one manager for the whole tab.
   ---------------------------------------------------------
   On the web a live share only runs while this tab is open (browsers give a page no background location). That is
   stated to the person before they start, and the banner (LiveShareBanner) is visible on every screen while any share
   is active, with Stop and Stop all always one click away.

   Rules from the spec / server (docs/chat/CHAT_MEDIA_LOCATION.md §4.5):
     · a new position when the person moved ≈ 20 m, or every 30 s while moving, every 2–5 min when still;
       NEVER faster than every 10 s (the server answers 429 otherwise);
     · a jump faster than 1 000 km/h is dropped client-side too;
     · one `watchPosition` serves every share; it is cleared the moment the last share ends;
     · permission lost → tell the server (PERMISSION_LOST) and stop everything;
     · coordinates are personal data: nothing is logged, stored or cached beyond the last fix in memory.
   ========================================================= */
import { api } from '../../api/index.js'
import { shouldSendUpdate, isImpossibleJump, validCoords, LIVE_POLICY } from '../../lib/geo.js'

const TICK_MS = 15_000

/** sessionId → { sessionId, conversationId, title, endsAt (ms), lastSent:{lat,lng,t}|null, sending:boolean, holdUntil:number } */
const shares = new Map()
const listeners = new Set()
let snapshot = []
let watchId = null
let tick = null
let latest = null                     // the newest fix from the device: { lat, lng, acc, t }
let permissionDenied = false

const emit = () => {
  snapshot = Array.from(shares.values()).map(s => ({
    sessionId: s.sessionId, conversationId: s.conversationId, title: s.title, endsAt: s.endsAt, approximate: s.approximate,
  }))
  listeners.forEach(fn => { try { fn() } catch { /* a bad subscriber must not stop the manager */ } })
}

export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
export const getSnapshot = () => snapshot

const ms = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : 0 }

function ensureWatch() {
  if (watchId != null || !shares.size) return
  if (typeof navigator === 'undefined' || !navigator.geolocation) return
  permissionDenied = false
  watchId = navigator.geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: true, maximumAge: 5_000, timeout: 30_000 })
  tick = setInterval(onTick, TICK_MS)
}

function stopWatch() {
  if (watchId != null) { try { navigator.geolocation.clearWatch(watchId) } catch { /* noop */ } watchId = null }
  clearInterval(tick); tick = null
  latest = null
}

function drop(sessionId) {
  shares.delete(sessionId)
  emit()
  if (!shares.size) stopWatch()
}

function onPosition(pos) {
  const c = pos?.coords
  if (!c || !validCoords(c.latitude, c.longitude, c.accuracy)) return
  latest = { lat: c.latitude, lng: c.longitude, acc: c.accuracy, t: Date.now() }
  for (const s of shares.values()) maybeSend(s)
}

function onError(err) {
  // 1 = PERMISSION_DENIED. 2 (unavailable) and 3 (timeout) are transient: the watch keeps trying.
  if (err?.code === 1 && !permissionDenied) {
    permissionDenied = true
    api.chatMedia.live.permissionLost().catch(() => {})
    for (const id of Array.from(shares.keys())) shares.delete(id)
    emit(); stopWatch()
  }
}

function onTick() {
  const now = Date.now()
  for (const s of Array.from(shares.values())) {
    if (s.endsAt && now >= s.endsAt) { drop(s.sessionId); continue }
    // Standing still: the browser stays silent, so a heartbeat re-sends the last fix to keep the viewer's "fresh" honest.
    if (latest) maybeSend(s, now)
  }
}

async function maybeSend(s, now = Date.now()) {
  if (!latest || s.sending || now < s.holdUntil) return
  const cur = { lat: latest.lat, lng: latest.lng, t: now }
  if (s.lastSent && isImpossibleJump(s.lastSent, cur)) return
  if (!shouldSendUpdate(s.lastSent, cur, LIVE_POLICY)) return
  s.sending = true
  try {
    const r = await api.chatMedia.live.update(s.sessionId, {
      latitude: s.approximate ? Math.round(latest.lat * 1000) / 1000 : latest.lat,
      longitude: s.approximate ? Math.round(latest.lng * 1000) / 1000 : latest.lng,
      accuracyMeters: latest.acc,
    })
    if (r?.accepted !== false) s.lastSent = cur
    else if (r?.reason === 'IMPOSSIBLE_JUMP') s.lastSent = cur          // the server dropped it; do not hammer it
    if (r?.endsAt) s.endsAt = ms(r.endsAt) || s.endsAt
  } catch (e) {
    if (e?.status === 410 || e?.code === 'LIVE_LOCATION_ENDED' || e?.status === 403 || e?.status === 404) { s.sending = false; drop(s.sessionId); return }
    if (e?.status === 429) s.holdUntil = now + (Number(e?.retryAfterSeconds ?? e?.details?.retryAfterSeconds) || 15) * 1000
    // A network error: try again on the next fix.
  } finally { s.sending = false }
}

/* ---------- public API ---------- */

/** Register a share the server already started (LiveLocationView from `live.start`). Starts the device watch. */
export function track(view, { title = '', approximate = false } = {}) {
  if (!view?.sessionId) return
  shares.set(view.sessionId, {
    sessionId: view.sessionId, conversationId: view.conversationId, title, approximate: approximate || !!view.approximate,
    endsAt: ms(view.endsAt), lastSent: null, sending: false, holdUntil: 0,
  })
  emit()
  ensureWatch()
}

export async function stop(sessionId) {
  const s = shares.get(sessionId)
  if (s) drop(sessionId)
  try { await api.chatMedia.live.stop(sessionId) } catch { /* it may already have ended */ }
}

export async function stopAll() {
  for (const id of Array.from(shares.keys())) shares.delete(id)
  emit(); stopWatch()
  try { await api.chatMedia.live.stopAll() } catch { /* the server also ends them on sign-out */ }
}

export async function extend(sessionId, seconds) {
  const v = await api.chatMedia.live.extend(sessionId, seconds)
  const s = shares.get(sessionId)
  if (s && v?.endsAt) { s.endsAt = ms(v.endsAt); emit() }
  return v
}

/** The server ended a share I own (block, removal, expiry on another device) — forget it locally. */
export function ended(sessionId) { if (shares.has(sessionId)) drop(sessionId) }

/** After a page load: re-attach to the shares the server still has ACTIVE for me, so a reload does not silently stop sharing. */
export async function resume() {
  try {
    const active = await api.chatMedia.live.active()
    for (const v of active) {
      if (v?.active && !shares.has(v.sessionId)) track(v, { title: '' })
    }
  } catch { /* offline or the feature is off: nothing to resume */ }
}

/** Forget everything locally (sign-out). The server ends the shares itself. */
export function reset() {
  shares.clear(); emit(); stopWatch()
}

export const isSharing = (conversationId) => snapshot.some(s => s.conversationId === conversationId)
