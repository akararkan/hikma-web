/* =========================================================
   Live job updates over SSE (Create-flow brief §5.1, backend CREATE_FLOW.md §2.7).

   `GET /api/v1/publish-jobs/{id}/events` pushes `event: job` (the FULL job JSON) on connect and on every state or progress
   change, `event: heartbeat` every 25 s, and `event: end` when the job is terminal. Auth for a browser EventSource is
   `?token=<access token>` (the same way the story / post streams do it); the token is read on EVERY connect because it
   rotates about hourly.

   This replaces the 2–3 s poll while the stream is healthy. Polling stays the complete fallback: no EventSource, mock
   mode, a stream the browser has given up on (readyState CLOSED), or three errors in a row with nothing received all
   mark the stream DOWN, and the runner goes back to polling. Pure and injectable (EventSource, token, base) so it is
   unit-tested with a fake source.
   ========================================================= */

export const STREAM_END = Symbol('job-stream-end')
export const STREAM_WAIT_MS = 30_000      // a little over the server's 25 s heartbeat; silence this long → one authoritative GET

/**
 * @returns {null | { nextJob(ms, signal?): Promise<object|null|symbol>, healthy(): boolean, close(): void }}
 *   null when a stream can't be used at all (caller polls).
 */
export function openJobStream(id, { apiBase = '', getToken = () => null, EventSourceImpl = (typeof EventSource !== 'undefined' ? EventSource : null), disabled = false, maxSilentErrors = 3 } = {}) {
  if (disabled || !EventSourceImpl || !id) return null
  let es = null
  let latest = null
  let ended = false
  let down = false
  let errors = 0
  let waiter = null                       // { resolve }

  const wake = (v) => { if (waiter) { const w = waiter; waiter = null; w.resolve(v) } }
  const parse = (e) => { try { return JSON.parse(e.data) } catch { return null } }

  try {
    const token = getToken()
    const url = `${apiBase}/api/v1/publish-jobs/${encodeURIComponent(id)}/events` + (token ? `?token=${encodeURIComponent(token)}` : '')
    es = new EventSourceImpl(url, { withCredentials: true })
  } catch { return null }

  es.addEventListener('job', (e) => {
    errors = 0
    const job = parse(e)
    if (!job) return
    latest = job
    wake(null)                            // wake the waiter; it reads `latest`
  })
  es.addEventListener('heartbeat', () => { errors = 0 })
  es.addEventListener('end', () => { ended = true; wake(null) })
  es.onerror = () => {
    errors += 1
    // CLOSED (2): the browser will not reconnect (e.g. a 404/401 on connect). Otherwise it retries on its own.
    if (es.readyState === 2 || errors >= maxSilentErrors) { down = true; wake(null) }
  }

  const takeLatest = () => { const j = latest; latest = null; return j }

  return {
    healthy: () => !down,
    /** Resolves with the newest job JSON, STREAM_END after `event: end`, or null on timeout / abort / stream down. */
    nextJob(ms = STREAM_WAIT_MS, signal) {
      if (latest) return Promise.resolve(takeLatest())
      if (ended) return Promise.resolve(STREAM_END)
      if (down) return Promise.resolve(null)
      return new Promise((resolve) => {
        const finish = (v) => { clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); resolve(v) }
        const timer = setTimeout(() => { waiter = null; finish(null) }, ms)
        const onAbort = () => { waiter = null; finish(null) }
        signal?.addEventListener?.('abort', onAbort, { once: true })
        waiter = { resolve: () => finish(latest ? takeLatest() : ended ? STREAM_END : null) }
      })
    },
    close() { try { es?.close() } catch { /* noop */ } wake(null) },
  }
}
