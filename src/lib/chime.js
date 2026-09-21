/* =========================================================
   Notification chime — real sounds, autoplay-safe, one pref.
   ---------------------------------------------------------
   The chime now plays the SAME sound set as the mobile app
   (hikma-mobile/assets/sounds, re-encoded to mp3 under
   /public/sounds), so a notification sounds identical on web
   and on the phone:

     · 'message'      → /sounds/message.mp3       (chat traffic)
     · 'notification' → /sounds/notification.mp3  (the inbox)
     · 'live'         → /sounds/live.mp3          (followed user went live)

   The old synthesized two-note bell is kept as a FALLBACK, not
   deleted: if an asset hasn't finished decoding when the first
   notification lands (or the fetch 404s offline), the synth
   voice plays so the event is never silent. Assets are decoded
   once into AudioBuffers on the unlock gesture and cached for
   the life of the page.

   Autoplay policy: an AudioContext starts "suspended" until the
   page has seen a user gesture. `initChime()` (called once from
   Layout) arms one-shot listeners that create + resume the
   context on the first pointer/key interaction — and uses that
   same moment to prefetch + decode the sound files — so by the
   time a notification arrives everything is ready. When it is
   not (a notification lands before any interaction), play is
   silently skipped — the browser would refuse anyway, and a
   console warning per event is just noise.

   The call ringtone (looping /sounds/ringtone.mp3, same file
   the phone rings with) is exposed via startRingtone/stopRingtone
   for CallContext; it loops on the shared context and is cut off
   at the source node, never faded, so answer feels instant.

   The preference is app-wide, persisted, and read through a
   subscribe/snapshot pair so a `useSyncExternalStore` toggle
   re-renders every consumer the moment it flips.
   ========================================================= */

const KEY = 'ika.notifsound'

const FILES = {
  message: '/sounds/message.mp3',
  notification: '/sounds/notification.mp3',
  live: '/sounds/live.mp3',
  ringtone: '/sounds/ringtone.mp3',
}

let ctx = null
let lastPlay = 0
const subs = new Set()
const buffers = new Map()          // kind -> AudioBuffer
const loading = new Map()          // kind -> Promise (dedupe concurrent fetches)

/* ---------- preference ---------- */

export function soundEnabled() {
  try { return localStorage.getItem(KEY) !== 'off' } catch { return true }
}

export function setSoundEnabled(on) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* memory-only */ }
  for (const fn of subs) { try { fn() } catch { /* one bad listener can't stop the rest */ } }
}

export function subscribeSound(fn) {
  subs.add(fn)
  return () => subs.delete(fn)
}

/* ---------- the audio graph ---------- */

function ensureCtx() {
  if (typeof window === 'undefined') return null
  const Ctx = window.AudioContext || window.webkitAudioContext
  if (!Ctx) return null
  if (!ctx) { try { ctx = new Ctx() } catch { return null } }
  if (ctx.state === 'suspended') { try { ctx.resume() } catch { /* not unlocked yet */ } }
  return ctx
}

/** Fetch + decode one sound into the cache. Safe to call repeatedly. */
function loadBuffer(kind) {
  if (buffers.has(kind)) return Promise.resolve(buffers.get(kind))
  if (loading.has(kind)) return loading.get(kind)
  const ac = ensureCtx()
  const url = FILES[kind]
  if (!ac || !url) return Promise.resolve(null)
  const p = fetch(url)
    .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then(ab => ac.decodeAudioData(ab))
    .then(buf => { buffers.set(kind, buf); return buf })
    .catch(() => { loading.delete(kind); return null })   // retryable on next play
  loading.set(kind, p)
  return p
}

/** One-time unlock: create/resume the context on the first user gesture, and
 *  use the same moment to warm the sound cache, so a later SSE-driven play
 *  finds everything ready. Idempotent. */
export function initChime() {
  if (typeof window === 'undefined') return
  const unlock = () => {
    ensureCtx()
    for (const kind of Object.keys(FILES)) loadBuffer(kind)
  }
  window.addEventListener('pointerdown', unlock, { once: true, capture: true, passive: true })
  window.addEventListener('keydown', unlock, { once: true, capture: true })
}

/** Fallback bell note (the pre-asset voice): a sine fundamental plus a quiet
 *  octave partial, fast attack, exponential decay. */
function note(ac, when, freq, peak, dur) {
  const env = ac.createGain()
  env.gain.setValueAtTime(0.0001, when)
  env.gain.linearRampToValueAtTime(peak, when + 0.012)
  env.gain.exponentialRampToValueAtTime(0.0001, when + dur)
  env.connect(ac.destination)
  for (const [mult, g] of [[1, 1], [2, 0.28]]) {
    const osc = ac.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = freq * mult
    const part = ac.createGain()
    part.gain.value = g
    osc.connect(part)
    part.connect(env)
    osc.start(when)
    osc.stop(when + dur + 0.05)
  }
}

function playSynth(ac, kind) {
  const t = ac.currentTime + 0.02
  if (kind === 'message') {
    note(ac, t, 659.25, 0.10, 0.28)                 // E5 — one soft tap
  } else {
    note(ac, t, 783.99, 0.13, 0.42)                 // G5…
    note(ac, t + 0.11, 1046.50, 0.11, 0.5)          // …C6, an ascending fourth
  }
}

function playBuffer(ac, buf, { gain = 0.9, loop = false } = {}) {
  const src = ac.createBufferSource()
  src.buffer = buf
  src.loop = loop
  const g = ac.createGain()
  g.gain.value = gain
  src.connect(g)
  g.connect(ac.destination)
  src.start()
  return src
}

/**
 * Play the chime. Silently a no-op when the pref is off, the context is not
 * unlocked yet, or the last play was under 1.2s ago (a coalescing burst must
 * not machine-gun the speaker — one ding says everything N would).
 */
export function playChime(kind = 'notification') {
  if (!soundEnabled()) return
  const now = Date.now()
  if (now - lastPlay < 1200) return
  const ac = ensureCtx()
  if (!ac || ac.state !== 'running') return
  lastPlay = now
  const buf = buffers.get(kind === 'live' ? 'live' : kind === 'message' ? 'message' : 'notification')
  if (buf) { playBuffer(ac, buf); return }
  loadBuffer(kind in FILES ? kind : 'notification')   // warm for next time…
  playSynth(ac, kind)                                  // …but this event still sounds
}

/* ---------- call ringtone ---------- */

let ringSrc = null

/** Loop the phone's ringtone. Returns true if audio actually started (so the
 *  caller can fall back to its synth warble when the asset/context isn't
 *  ready). The notification pref does NOT gate this — an incoming call has
 *  its own mute affordance in the overlay, and missing a call because inbox
 *  dings were off would be a trap. */
export function startRingtone() {
  const ac = ensureCtx()
  if (!ac || ac.state !== 'running') { loadBuffer('ringtone'); return false }
  const buf = buffers.get('ringtone')
  if (!buf) { loadBuffer('ringtone'); return false }
  stopRingtone()
  ringSrc = playBuffer(ac, buf, { gain: 0.85, loop: true })
  return true
}

export function stopRingtone() {
  if (ringSrc) { try { ringSrc.stop() } catch { /* already stopped */ } ringSrc = null }
}
