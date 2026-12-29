/* One video plays at a time (create-flow brief §6.4): a feed cell claims playback, the previous owner is paused. Pure
   module state — no DOM — so it is unit-testable. */
let current = null

export function claimPlayback(id, pause) {
  if (current && current.id !== id) { try { current.pause() } catch { /* an unmounted player */ } }
  current = { id, pause }
}
export function releasePlayback(id) { if (current && current.id === id) current = null }
export const activePlayback = () => (current ? current.id : null)
export function resetPlayback() { current = null }
