/* =========================================================
   A page chunk that cannot be loaded after a deploy (docs/update/BRIEF.md 4.7, "Failed chunk").
   Vite fires `vite:preloadError` on window when a dynamic import (or its CSS) fails. The updater decides with
   chunkErrorAction: the first failure reloads once, a second one within 5 minutes (or a busy person) shows the force
   dialog, so there is never a reload loop.

   The event is NOT cancelled here: cancelling would make React.lazy resolve to undefined, which is a second, stranger error.
   The error is left to travel to <ChunkBoundary/>, which keeps the page quiet while the dialog (or the reload) takes over.
   ========================================================= */

const CHUNK_MESSAGES = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
  /unable to preload css/i,
  /loading (?:css )?chunk \S+ failed/i,
]

/** Does this error look like "a lazy file could not be fetched"? Never throws. */
export function isChunkError(err) {
  try {
    const text = `${err?.name || ''} ${err?.message || err || ''}`
    return CHUNK_MESSAGES.some(re => re.test(text))
  } catch { return false }
}

/** Listen for Vite's preload failure. Returns the stop function. `target` is injectable. */
export function installChunkGuard(onChunkError, target = typeof window === 'undefined' ? null : window) {
  if (!target?.addEventListener) return () => {}
  const handler = (event) => { try { onChunkError(event?.payload ?? null) } catch { /* the guard itself must never throw */ } }
  target.addEventListener('vite:preloadError', handler)
  return () => target.removeEventListener('vite:preloadError', handler)
}
