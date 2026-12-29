/* =========================================================
   ETA (Create-flow brief §5.4 rule 3) — pure, clock injected.

   Exponential moving average of throughput. No ETA in the first 3 seconds. Updated at most once per second and smoothed
   so it never jumps. Seconds under a minute, minutes above.
   ========================================================= */

export const ETA_WARMUP_MS = 3000
export const ETA_MIN_INTERVAL_MS = 1000
const ALPHA = 0.3

export function createEta({ now = () => Date.now() } = {}) {
  let startedAt = null
  let lastBytes = 0
  let lastT = 0
  let rate = 0               // bytes per ms (EMA)
  let shownAt = 0
  let shown = null           // last value handed out, seconds
  return {
    /** Feed CONFIRMED bytes; returns the seconds remaining to SHOW (or null while warming up / unknown). */
    update(confirmedBytes, totalBytes) {
      const t = now()
      if (startedAt == null) { startedAt = t; lastBytes = confirmedBytes; lastT = t; return null }
      const dt = t - lastT
      if (dt > 0 && confirmedBytes >= lastBytes) {
        const inst = (confirmedBytes - lastBytes) / dt
        rate = rate === 0 ? inst : rate * (1 - ALPHA) + inst * ALPHA
        lastBytes = confirmedBytes
        lastT = t
      }
      if (t - startedAt < ETA_WARMUP_MS || rate <= 0) return shown
      if (shown != null && t - shownAt < ETA_MIN_INTERVAL_MS) return shown
      const remaining = Math.max(0, (totalBytes - confirmedBytes) / rate / 1000)
      // Smooth: blend with the previous value so a burst never makes the number jump.
      const next = shown == null ? remaining : shown * 0.5 + remaining * 0.5
      shown = Math.max(0, Math.round(next))
      shownAt = t
      return shown
    },
    reset() { startedAt = null; lastBytes = 0; lastT = 0; rate = 0; shownAt = 0; shown = null },
    value: () => shown,
  }
}

/** { unit: 'seconds'|'minutes', n } for the label; minutes round up so "0 minutes left" never shows. */
export function formatEta(seconds) {
  if (seconds == null || !Number.isFinite(seconds)) return null
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return { unit: 'seconds', n: Math.max(1, s) }
  return { unit: 'minutes', n: Math.ceil(s / 60) }
}
