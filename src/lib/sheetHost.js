/* =========================================================
   Host-pause registry — "a sheet over a story pauses the story".

   An <AppSheet pauseHost> acquires a pause while it is open and releases it on close. Any host that plays time-based
   content (the story viewer; later a reel or a video post) subscribes with `useHostPaused()` and freezes its timer and
   media while the count is above zero, then resumes from the same frame — no rebuffer, nothing re-fetched.

   `pauseMedia()` / `resumeMedia()` additionally pause the <video>/<audio> elements that were actually playing under a
   scope when the pause began, and resume exactly those (never a clip the user had paused themselves).

   Plain module state + a window event so it works across React roots and in tests (node --test, no DOM).
   ========================================================= */

export const HOST_PAUSE_EVENT = 'ika:host-pause'

let count = 0
const listeners = new Set()

const emit = () => {
  for (const fn of [...listeners]) { try { fn(count > 0) } catch { /* a bad listener must not break the others */ } }
  try { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(HOST_PAUSE_EVENT, { detail: { paused: count > 0, depth: count } })) } catch { /* no window */ }
}

/** Ask hosts to pause. Returns a release function (idempotent). */
export function acquireHostPause() {
  count += 1
  emit()
  let released = false
  return () => {
    if (released) return
    released = true
    count = Math.max(0, count - 1)
    emit()
  }
}

export const isHostPaused = () => count > 0
export const hostPauseDepth = () => count

/** Subscribe to pause changes; returns an unsubscribe. The listener receives the boolean "paused". */
export function subscribeHostPause(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Test helper: back to a clean slate. */
export function resetHostPause() { count = 0; listeners.clear() }

/**
 * Pause the media that is playing inside `root` (default: the whole document) and return a resume function that restarts
 * only those elements, from where they stopped.
 */
export function pauseMedia(root) {
  const scope = root || (typeof document !== 'undefined' ? document : null)
  if (!scope?.querySelectorAll) return () => {}
  const paused = []
  scope.querySelectorAll('video,audio').forEach(el => {
    try {
      if (!el.paused && !el.ended) { el.pause(); paused.push(el) }
    } catch { /* element detached or not playable */ }
  })
  return () => {
    paused.forEach(el => {
      try { if (el.isConnected !== false) { const p = el.play?.(); p?.catch?.(() => {}) } } catch { /* autoplay policy — leave it paused */ }
    })
  }
}
