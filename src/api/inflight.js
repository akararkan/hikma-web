/* In-flight request sharing (pure; no browser APIs, so it is unit-tested under node:test).

   shareInflight(key, run) — while a request for `key` is pending, further callers join it instead of starting another.
     - nothing is cached: the entry is removed the moment the request settles, so a later call always asks again;
     - every caller gets its OWN copy of the result (callers mutate what they receive). The first caller receives the
       original object; joiners receive deep copies taken from a snapshot made at resolution time, BEFORE any caller's
       continuation can run and mutate the shared value;
     - a rejection is shared (same error for everyone). */
const pending = new Map()

/** A deep copy for joiners; falls back to the shared value for anything structuredClone cannot copy. */
export function copyOf(v) {
  if (v === null || typeof v !== 'object') return v
  try { return structuredClone(v) } catch { return v }
}

export function shareInflight(key, run) {
  const hit = pending.get(key)
  if (hit) {
    hit.joined = true
    return hit.promise.then(() => copyOf(hit.snapshot))
  }
  const entry = { joined: false, snapshot: undefined, promise: null }
  entry.promise = run().then(
    (value) => { if (entry.joined) entry.snapshot = copyOf(value); pending.delete(key); return value },
    (err) => { pending.delete(key); throw err },
  )
  pending.set(key, entry)
  return entry.promise
}

export const pendingCount = () => pending.size
