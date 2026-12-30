/* =========================================================
   Your activity: the deferred commit behind Undo for comments (docs/activity-manage PHASE0_REPORT 3.2, decision D8).
   A comment delete is physical (and takes its replies with it), so no server rule can bring it back. Instead the row leaves
   the screen at once and the request is sent only when the 10 s window ends. Undo inside the window cancels it: nothing was ever
   sent. The page leaving (navigating away, a tab change, `pagehide`) sends what is waiting NOW (`flush`): a delete the person
   saw happen is never lost, and nothing is held back after they are gone. That also matches E7: no Undo after the page closed.

   Everything the queue touches is injected (timers, the commit), so node --test drives it with fakes. It never logs.
   ========================================================= */
export const WINDOW_MS = 10000

/**
 * @param deps {
 *   windowMs?                       the Undo window (10 s)
 *   commit(batch, { keepalive })    -> Promise<result>   the real call
 *   onCommitted(batch, result)      the call answered
 *   onFailed(batch, error)          the call failed: the caller puts the rows back and says so
 *   setTimer?, clearTimer?          setTimeout / clearTimeout
 * }
 */
export function createUndoQueue(deps) {
  const { windowMs = WINDOW_MS, commit, onCommitted, onFailed, setTimer = setTimeout, clearTimer = clearTimeout } = deps
  const waiting = new Map()          // batch id -> { batch, timer }
  const inFlight = new Set()         // promises of commits already sent (so flush can wait for them)
  let seq = 0

  async function send(entry, opts) {
    const p = (async () => {
      try {
        const result = await commit(entry.batch, opts)
        onCommitted?.(entry.batch, result)
      } catch (e) {
        onFailed?.(entry.batch, e)
      }
    })()
    inFlight.add(p)
    try { await p } finally { inFlight.delete(p) }
  }

  function commitNow(id, opts) {
    const entry = waiting.get(id)
    if (!entry) return null
    clearTimer(entry.timer)
    waiting.delete(id)
    return send(entry, opts)
  }

  return {
    /** Start the window for a batch ({ rows, ... }); returns the batch id. */
    enqueue(batch) {
      const id = `b${++seq}`
      const b = { ...batch, id }
      const entry = { batch: b, timer: null }
      entry.timer = setTimer(() => { commitNow(id, { keepalive: false }) }, windowMs)
      waiting.set(id, entry)
      return id
    },
    /** Undo: true when the batch was still waiting (nothing was sent), false when it is already on its way or gone. */
    undo(id) {
      const entry = waiting.get(id)
      if (!entry) return false
      clearTimer(entry.timer)
      waiting.delete(id)
      return true
    },
    /** Send everything that is waiting, now. `keepalive` for the page going away (the request survives the unload). Resolves when all answered. */
    async flush({ keepalive = false } = {}) {
      const ids = [...waiting.keys()]
      const sent = ids.map(id => commitNow(id, { keepalive })).filter(Boolean)
      await Promise.all([...sent, ...inFlight])
    },
    pending: () => waiting.size,
    has: (id) => waiting.has(id),
    /** The ids of every row still waiting to be deleted (a reload while the window is open hides them). */
    pendingKeys() { const out = new Set(); for (const { batch } of waiting.values()) for (const r of batch.rows || []) out.add(r.key); return out },
  }
}
