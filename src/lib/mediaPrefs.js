/* Environment preferences that decide whether media may move on its own (create-flow brief §6.4, §9). */
export function prefersReducedMotion() {
  try { return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches } catch { return false }
}
/** The browser's Data Saver hint (Chromium: navigator.connection.saveData). */
export function saveDataOn() {
  try { return !!(navigator.connection && navigator.connection.saveData) } catch { return false }
}
export const autoplayAllowed = () => !prefersReducedMotion() && !saveDataOn()
export const isRtlDocument = () => (typeof document !== 'undefined' && document.documentElement.dir === 'rtl')

/** m:ss (h:mm:ss over an hour) from milliseconds. */
export function formatDuration(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  const pad = (n) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`
}

/** A tall portrait video that meets the Reel limits can be offered as a Reel (spec §6.4). Duration limit: 90 s (owner confirms). */
export function reelEligible(item, { maxSeconds = 90 } = {}) {
  if (!item || item.type !== 'VIDEO') return false
  const r = item.width && item.height ? item.width / item.height : null
  if (!r || r > 0.75) return false
  const sec = item.durationMs ? item.durationMs / 1000 : null
  return sec == null || sec <= maxSeconds
}
