/* =========================================================
   Reel events — what the viewer DID, sent to the Reels engine.

   Web port of the mobile telemetry (nibras-mobile reelEvents.ts). The engine
   learns within minutes from watch behaviour, so every reel shown reports the
   raw observations of §14.11:

     reel_impression    visible for at least 1s
     reel_view_start    first frame played
     reel_view_progress 25 / 50 / 75 / 100 %
     reel_loop          every finished loop
     reel_view_end      watchMs / durationMs / exitReason
     reel_interaction   like, comment, save, share, follow, sound on/off
     reel_feedback      not interested, show fewer, hide, report
     reel_stall         telemetry only — never preference

   Only RAW numbers are sent. Whether a view was qualified, a fast skip or a
   completion is decided on the server from watchMs and durationMs — a client's
   word is never taken for it.

   Events are buffered and flushed every ~5 s, at 20 queued, when the tab is
   hidden and when the viewer closes. Every failure is swallowed (a lost event
   costs a signal, never playback) and each event is retried once.
   ========================================================= */
import { api } from '../api/index.js'
import { reportSearchSignal } from './searchAttribution.js'

/* Reel interactions the search ranker also learns from (after a search click only). */
const SEARCH_EVENT_OF = { save: 'SAVE', share: 'SHARE', follow: 'FOLLOW' }

const FLUSH_MS = 5000
const FLUSH_AT = 20
const MAX_BATCH = 50
const MAX_QUEUE = 400

let enabled = false
/* Guest mode (docs/guest/BRIEF.md 4.5, AC15): a visitor sends NO telemetry. While silenced nothing is queued, flushed or ended on the server. */
let silent = false
export function silenceReelEvents(on) { silent = !!on; if (silent) { queue = []; vQueue = [] } }
let sessionId = null
let batchId = null
let queue = []
let timer = null
let flushing = false
const retried = new WeakSet()

const uuid = () => (globalThis.crypto?.randomUUID?.()
  || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16) }))

/** `enabled` only when the list came from the engine (a session exists): legacy lists carry no feed request to attribute to. */
export function configureReelEvents(o) {
  if (o.enabled !== undefined) enabled = o.enabled
  if (o.sessionId !== undefined) sessionId = o.sessionId
  if (o.batchId !== undefined) batchId = o.batchId
}

function push(reelId, type, extra = {}) {
  if (silent || !enabled || !reelId) return
  if (queue.length >= MAX_QUEUE) queue.shift()
  queue.push({
    eventId: uuid(), type, reelId: String(reelId), sessionId, feedRequestId: batchId,
    at: new Date().toISOString(), ...extra,
  })
  if (queue.length >= FLUSH_AT) void flushReelEvents()
  else if (!timer) timer = setTimeout(() => { void flushReelEvents() }, FLUSH_MS)
}

export async function flushReelEvents(leaving = false) {
  if (timer) { clearTimeout(timer); timer = null }
  if (silent || flushing || !queue.length) return
  flushing = true
  try {
    const taken = queue.splice(0, queue.length)
    const byReel = new Map()
    for (const e of taken) {
      const l = byReel.get(e.reelId) || []
      l.push(e); byReel.set(e.reelId, l)
    }
    for (const [reelId, events] of byReel) {
      for (let i = 0; i < events.length; i += MAX_BATCH) {
        const chunk = events.slice(i, i + MAX_BATCH)
        try {
          await api.reels.sendEvents(reelId, chunk, leaving ? { keepalive: true } : undefined)
        } catch {
          /* One retry, once per event: the eventId makes it idempotent, so a
             request that actually landed is not counted twice. */
          for (const e of chunk) { if (!retried.has(e)) { retried.add(e); queue.push(e) } }
        }
      }
    }
  } finally {
    flushing = false
    if (queue.length && !timer) timer = setTimeout(() => { void flushReelEvents() }, FLUSH_MS)
  }
}

/** Free the server-side session (closing the viewer). Fire-and-forget. */
export function endReelSession() {
  const id = sessionId
  void flushReelEvents(true).finally(() => {
    if (id && enabled && !silent) api.reels.endSession(id, { keepalive: true }).catch(() => {})
  })
}

/* ---------------------------------------------------------
   The reel on screen. One at a time: the viewer opens it when the active
   index changes and closes it on a swipe, a tab switch, the tab being hidden
   or leaving.
   --------------------------------------------------------- */

let cur = null
/* Playback state can arrive BEFORE the viewer opens the reel (a child's effect
   runs before its parent's), so it is remembered per id and applied on open. */
let desired = null

function accrue(c) {
  if (c.since != null) { c.watchMs += Date.now() - c.since; c.since = Date.now() }
}

function applyPlaying(c, playing, muted) {
  c.muted = muted
  if (playing) {
    if (c.since == null) c.since = Date.now()
    if (!c.started) {
      c.started = true
      /* While the viewer channel is live, the view start (with its time to first frame) travels there and the backend
         turns it into the engine's reel_view_start (REELS_VIEWER.md §3) — sending both would count it twice. */
      if (vOff) push(c.id, 'reel_view_start', { autoplay: true, muted, position: c.position })
    }
  } else if (c.since != null) {
    accrue(c); c.since = null
  }
  c.playing = playing
}

export const reelTelemetry = {
  open(id, position, durationMs) {
    if (cur) reelTelemetry.close('swipe')
    const c = {
      id: String(id), position, durationMs: Math.max(0, Math.round(durationMs || 0)), watchMs: 0, since: null,
      marks: new Set(), loops: 0, started: false, playing: false, muted: true, impression: null, lastT: 0,
    }
    cur = c
    c.impression = setTimeout(() => push(c.id, 'reel_impression', { position, visiblePct: 100, dwellMs: 1000 }), 1000)
    if (desired && desired.id === c.id) applyPlaying(c, desired.playing, desired.muted)
  },

  playing(id, playing, muted) {
    desired = { id: String(id), playing, muted }
    if (cur && cur.id === String(id)) applyPlaying(cur, playing, muted)
  },

  /** Called on every timeupdate of the active clip: progress marks + loop detection (currentTime wrapped back). */
  tick(id, timeSec, durationSec) {
    const c = cur
    if (!c || c.id !== String(id) || !durationSec) return
    if (!c.durationMs) c.durationMs = Math.round(durationSec * 1000)
    if (c.lastT > durationSec * 0.8 && timeSec < durationSec * 0.2 && c.playing) reelTelemetry.loop(id)
    c.lastT = timeSec
    const pct = (timeSec / durationSec) * 100
    for (const mark of [25, 50, 75]) {
      if (pct >= mark && !c.marks.has(mark)) { c.marks.add(mark); push(c.id, 'reel_view_progress', { mark, position: c.position }) }
    }
  },

  /** One finished loop. The first one is also the 100% mark. */
  loop(id) {
    const c = cur
    if (!c || c.id !== String(id)) return
    c.loops += 1
    if (!c.marks.has(100)) {
      c.marks.add(100); push(c.id, 'reel_view_progress', { mark: 100, position: c.position })
      reportSearchSignal(c.id, 'WATCH_COMPLETE', c.durationMs || undefined)   // only when opened from a search result
    }
    push(c.id, 'reel_loop', { loopCount: c.loops, position: c.position })
  },

  /** interaction: like | comment | share | save | follow | caption_toggle | sound_on | sound_off */
  interaction(id, interaction) {
    push(id, 'reel_interaction', { interaction, position: cur && cur.id === String(id) ? cur.position : undefined })
    if (SEARCH_EVENT_OF[interaction]) reportSearchSignal(id, SEARCH_EVENT_OF[interaction])
  },

  /** feedback: not_interested | hide | show_fewer | report */
  feedback(id, feedback, reason) {
    push(id, 'reel_feedback', { feedback, reason })
    void flushReelEvents()          // an explicit "no" should land at once
  },

  /** Telemetry only — the server keeps stalls out of preference learning. */
  stall(id, stallMs) {
    push(id, 'reel_stall', { stallMs: Math.round(stallMs) })
  },

  close(reason) {
    const c = cur
    if (!c) return
    cur = null
    if (c.impression) clearTimeout(c.impression)
    accrue(c); c.since = null
    /* A reel that never played and was never watched is not a view. */
    if (c.watchMs > 0 || c.started) {
      push(c.id, 'reel_view_end', {
        watchMs: Math.round(c.watchMs), durationMs: c.durationMs || undefined,
        exitReason: reason, loopCount: c.loops, position: c.position, muted: c.muted,
      })
    }
  },
}

/** A hidden tab is a pause: stop the clock and flush what happened so far. */
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (cur) { reelTelemetry.playing(cur.id, false, cur.muted) }
      void flushReelEvents(true)
    }
  })
}

/* ---------------------------------------------------------
   Viewer UI events — spec §9.3 / backend REELS_VIEWER.md §3, batched (≤100) to POST /api/v1/reels/events.

   The backend maps several spec names onto engine events (view_start → reel_view_start, comment_post / share_target →
   reel_interaction, report_submit → reel_feedback, error → reel_stall). The engine signals this module already sends on
   the per-reel endpoint (interactions, feedback, progress, loops, view_end) are therefore NOT repeated here, so nothing
   is counted twice. This channel carries:
     · view_start with ttffMs — and, while the channel works, the engine path above skips its own reel_view_start;
     · view_3s (engine progress mark 3, which the per-reel path does not send) and error (engine stall, code in value);
     · the anonymous UI metrics: pause, mute_toggle, unlike, unsave, comment_open, share_open, profile_open,
       sound_open, tag_open, report_open, scrub, speed_change, quality_change.
   A backend without the endpoint switches the channel off for the page, and any queued view_start is handed back to
   the engine path so the start of the view is never lost.
   --------------------------------------------------------- */

const VIEWER_TYPES = new Set([
  'view_start', 'view_3s', 'error', 'pause', 'mute_toggle', 'unlike', 'unsave', 'comment_open', 'share_open',
  'profile_open', 'sound_open', 'tag_open', 'report_open', 'scrub', 'speed_change', 'quality_change',
])
const VIEWER_MAX_BATCH = 100
let vQueue = []
let vTimer = null
let vOff = false

export function viewerEvent(type, reelId, extra = {}) {
  if (silent || !reelId || !VIEWER_TYPES.has(type)) return
  if (vOff) {
    if (type === 'view_start') push(reelId, 'reel_view_start', { autoplay: true, ttffMs: extra.ttffMs })
    return
  }
  if (vQueue.length >= MAX_QUEUE) vQueue.shift()
  vQueue.push({ eventId: uuid(), type, reelId: String(reelId), sessionId, at: new Date().toISOString(), position: cur && cur.id === String(reelId) ? cur.position : undefined, ...extra })
  if (vQueue.length >= FLUSH_AT) void flushViewerEvents()
  else if (!vTimer) vTimer = setTimeout(() => { void flushViewerEvents() }, FLUSH_MS)
}

export async function flushViewerEvents(leaving = false) {
  if (vTimer) { clearTimeout(vTimer); vTimer = null }
  if (silent || vOff || !vQueue.length) return
  const batch = vQueue.splice(0, VIEWER_MAX_BATCH)
  try {
    const r = await api.reelsViewer.events(batch, leaving ? { keepalive: true } : undefined)
    if (r === null) {                                     // not deployed here — stop collecting, keep the view starts
      vOff = true
      for (const e of [...batch, ...vQueue]) if (e.type === 'view_start') push(e.reelId, 'reel_view_start', { autoplay: true, ttffMs: e.ttffMs })
      vQueue = []
    }
  } catch { /* a lost UI metric costs nothing */ }
  if (vQueue.length && !vTimer) vTimer = setTimeout(() => { void flushViewerEvents() }, FLUSH_MS)
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flushViewerEvents(true) })
}
