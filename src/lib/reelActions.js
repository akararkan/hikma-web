/* =========================================================
   Optimistic, debounced, offline-tolerant toggles for the reels viewer (like · save · repost) — spec §5.3 / §9.2.

   The screen changes at once; this queue decides what the SERVER hears:
     · Rapid taps are debounced — only the FINAL state is sent (tap-tap-tap on the heart is one request or none).
     · Each request carries a fresh idempotency key, so a retry can never apply twice.
     · Offline (or a network failure): the wanted state is kept (and persisted, so a reload does not lose it) and
       sent when the browser comes back online; the caller is told it was queued.
     · A real refusal (4xx/5xx with a status): the caller is told to roll back to the last CONFIRMED state.
     · A state toggled back to where the server already is sends nothing.

   `send(kind, id, wanted, idempotencyKey)` does the request and resolves with the server's answer (e.g. the new count).
   `onResult({ kind, id, ok, value, result, queued, error })` reports the outcome; `value` is the state to show.
   ========================================================= */

const uuid = () => (globalThis.crypto?.randomUUID?.()
  || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16) }))

/** A failure that says nothing about the request itself (no HTTP status): offline, DNS, CORS, aborted connection. */
export const isNetworkFailure = (e) => !e || e.status == null || e.status === 0

export function createToggleQueue({
  send,
  onResult = () => {},
  delay = 350,
  storageKey = null,
  isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  storage = (typeof localStorage !== 'undefined' ? localStorage : null),
} = {}) {
  const entries = new Map()      // key → { kind, id, confirmed, desired, timer, inflight }
  const keyOf = (kind, id) => kind + ':' + id

  function persist() {
    if (!storageKey || !storage) return
    const pending = []
    for (const e of entries.values()) if (e.queued && e.desired !== e.confirmed) pending.push({ kind: e.kind, id: e.id, desired: e.desired, confirmed: e.confirmed })
    try { if (pending.length) storage.setItem(storageKey, JSON.stringify(pending)); else storage.removeItem(storageKey) } catch { /* quota / private mode */ }
  }

  function schedule(e, ms = delay) {
    clearTimeout(e.timer)
    e.timer = setTimeout(() => { void flush(e) }, ms)
  }

  async function flush(e) {
    e.timer = null
    if (e.inflight) return
    const k = keyOf(e.kind, e.id)
    if (e.desired === e.confirmed) {
      entries.delete(k); persist()
      onResult({ kind: e.kind, id: e.id, ok: true, value: e.confirmed, noop: true })
      return
    }
    if (!isOnline()) {
      e.queued = true; persist()
      onResult({ kind: e.kind, id: e.id, ok: true, value: e.desired, queued: true })
      return
    }
    const want = e.desired
    e.inflight = true
    try {
      const result = await send(e.kind, e.id, want, uuid())
      e.inflight = false
      e.confirmed = want
      e.queued = false
      if (e.desired !== want) { schedule(e, 0); return }       // toggled again while in flight → send the newest
      entries.delete(k); persist()
      onResult({ kind: e.kind, id: e.id, ok: true, value: want, result })
    } catch (error) {
      e.inflight = false
      if (isNetworkFailure(error) || !isOnline()) {
        e.queued = true; persist()
        onResult({ kind: e.kind, id: e.id, ok: true, value: e.desired, queued: true, error })
        return
      }
      const back = e.confirmed
      entries.delete(k); persist()
      onResult({ kind: e.kind, id: e.id, ok: false, value: back, error })
    }
  }

  const api = {
    /** The reader wants `kind` on reel `id` to be `desired`; `confirmed` is what the server last said (first call only). */
    set(kind, id, desired, confirmed) {
      const k = keyOf(kind, id)
      let e = entries.get(k)
      if (!e) { e = { kind, id, confirmed: !!confirmed, desired: !!desired, timer: null, inflight: false, queued: false }; entries.set(k, e) }
      e.desired = !!desired
      schedule(e)
    },
    /** The state to show for `kind`/`id` while a change is pending (undefined when nothing is pending). */
    pending(kind, id) { const e = entries.get(keyOf(kind, id)); return e ? e.desired : undefined },
    /** Send everything that waited for the network (called on the `online` event). */
    resume() { for (const e of entries.values()) if (e.queued && !e.inflight) schedule(e, 0) },
    /** Restore persisted offline changes from a previous page (sent when online). */
    restore() {
      if (!storageKey || !storage) return
      let list
      try { list = JSON.parse(storage.getItem(storageKey) || '[]') } catch { list = [] }
      if (!Array.isArray(list)) list = []
      for (const p of list) {
        if (!p || p.id == null || !p.kind) continue
        const k = keyOf(p.kind, p.id)
        if (!entries.has(k)) entries.set(k, { kind: p.kind, id: p.id, confirmed: !!p.confirmed, desired: !!p.desired, timer: null, inflight: false, queued: true })
      }
      if (isOnline()) api.resume()
    },
    size: () => entries.size,
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', () => api.resume())
  }
  return api
}
