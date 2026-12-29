/* =========================================================
   Progress maths (Create-flow brief §5.4) — pure.

   Overall progress is a weighted sum of phases, weighted by data size across items. The weights are STARTING VALUES
   (spec §5.4/§15): tune them from real timings; they live here as config.

   Rules enforced here:
     1. a percentage is shown only while COMPRESSING (video) and UPLOADING; other states are indeterminate;
     2. upload percent = CONFIRMED bytes / total bytes (acknowledged by the server, not merely sent);
     3. progress is monotonic: a restarted phase changes the label, never shrinks the bar.
   ========================================================= */

export const PHASE_WEIGHTS = {
  image: { preparing: 5, compressing: 15, uploading: 65, processing: 15 },
  video: { preparing: 3, compressing: 30, uploading: 52, processing: 15 },
}

export const PHASE_ORDER = ['preparing', 'compressing', 'uploading', 'processing']
const STATE_TO_PHASE = { PREPARING: 'preparing', COMPRESSING: 'compressing', UPLOADING: 'uploading', PROCESSING: 'processing', MODERATION_PENDING: 'processing' }

export const weightsSum = (w) => PHASE_ORDER.reduce((a, k) => a + (w[k] || 0), 0)

/** 'video' when any item is a video (the heavier weights apply), else 'image'. */
export function jobMediaKind(items = []) {
  return items.some(i => String(i.type || i.mediaKind || '').toLowerCase().startsWith('video') || i.mediaKind === 'VIDEO') ? 'video' : 'image'
}

const clamp01 = (x) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0)

/** True only when a determinate bar is honest (rule 1). */
export function showsPercent(state, mediaKind = 'image') {
  if (state === 'UPLOADING') return true
  if (state === 'COMPRESSING') return mediaKind === 'video'
  return false
}

/** Upload fraction 0..1 from CONFIRMED bytes across all items (size-weighted by construction). */
export function uploadFraction(items = []) {
  let total = 0
  let done = 0
  for (const it of items) {
    const t = Number(it.bytesTotal) || 0
    total += t
    done += Math.min(t, Number(it.bytesConfirmed) || 0)
  }
  return total > 0 ? clamp01(done / total) : 0
}

/** Overall 0..100 for a job in `state` with the active phase at `phaseFraction` (0..1). Never decreases past `prev`. */
export function overallPercent({ state, items = [], phaseFraction = 0, prev = 0, weights } = {}) {
  const kind = jobMediaKind(items)
  const w = weights || PHASE_WEIGHTS[kind]
  const sum = weightsSum(w) || 100
  if (state === 'PUBLISHED') return 100
  const phase = STATE_TO_PHASE[state]
  let pct = 0
  if (phase) {
    const idx = PHASE_ORDER.indexOf(phase)
    for (let i = 0; i < idx; i++) pct += w[PHASE_ORDER[i]]
    const frac = phase === 'uploading' && !phaseFraction ? uploadFraction(items) : clamp01(phaseFraction)
    // MODERATION_PENDING sits at the end of "processing" — waiting, not working: pin to 100 % of that phase.
    pct += w[phase] * (state === 'MODERATION_PENDING' ? 1 : frac)
  } else if (state === 'PAUSED' || state === 'FAILED_RETRYABLE') {
    return Math.min(99, Math.round(prev))          // frozen where it stopped
  } else {
    return Math.round(prev)
  }
  const out = Math.min(99, Math.round((pct / sum) * 100))   // 100 is reserved for PUBLISHED
  return Math.max(Math.round(prev), out)           // monotonic
}

/** Which percent text to render, or null when the bar must be indeterminate. */
export function displayPercent(state, percent, mediaKind = 'image') {
  return showsPercent(state, mediaKind) ? Math.max(0, Math.min(100, Math.round(percent))) : null
}

/** Announce politely: every 10 percent and on state change (a11y §5.5). */
export function shouldAnnounce(prev, next) {
  if (!prev) return true
  if (prev.state !== next.state) return true
  if (next.percent == null || prev.percent == null) return false
  return Math.floor(next.percent / 10) > Math.floor(prev.percent / 10)
}
