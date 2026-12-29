/* =========================================================
   Search attribution — what happens AFTER a search result is opened.

   The ranker learns from "click plus meaningful watch" (search spec §7.4 / §15.2). The results page sends the
   CLICK; this module remembers it (per tab, 30 minutes) so the viewers can report what followed, at most once per
   click and event:
     · a reel watched to the end (first finished loop)      → WATCH_COMPLETE (dwellMs = clip length)
     · a post read for ≥ READ_MS while the tab was visible → WATCH_COMPLETE (dwellMs = visible reading time)
     · save / share / follow on that item                   → SAVE · SHARE · FOLLOW
   Nothing is sent for items that were not opened from search, or when the response carried no queryId.

   Pure core (`createSearchAttribution`) is unit-tested with an in-memory store and a fake sink.
   ========================================================= */

export const READ_MS = 10_000
const TTL_MS = 30 * 60 * 1000
const KEY = 'nb.search.clicks'
const MAX = 40

export function createSearchAttribution({ store, sink, now = Date.now }) {
  const load = () => {
    try { const v = JSON.parse(store.get(KEY) || '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
  }
  const save = (rows) => { try { store.set(KEY, JSON.stringify(rows.slice(-MAX))) } catch { /* storage full / disabled */ } }
  const live = (rows) => rows.filter(r => now() - r.at < TTL_MS)

  return {
    /** Called with the CLICK the results page just sent. */
    remember({ queryId, contentType, contentId, position }) {
      if (!queryId || !contentId) return
      const rows = live(load()).filter(r => String(r.contentId) !== String(contentId))
      rows.push({ queryId: String(queryId), contentType: contentType === 'REEL' ? 'REEL' : 'POST', contentId: String(contentId), position: Number(position) || 0, at: now(), sent: [] })
      save(rows)
    },
    /** The remembered click for this item, or null. */
    origin(contentId) {
      return live(load()).find(r => String(r.contentId) === String(contentId)) || null
    },
    /** Report one follow-up event (once per click + event). Returns true when something was queued. */
    report(contentId, event, dwellMs) {
      const rows = live(load())
      const r = rows.find(x => String(x.contentId) === String(contentId))
      if (!r || r.sent.includes(event)) return false
      r.sent.push(event)
      save(rows)
      sink({ queryId: r.queryId, contentType: r.contentType, contentId: r.contentId, position: r.position, event, ...(Number.isFinite(dwellMs) ? { dwellMs } : {}) })
      return true
    },
  }
}

/* ---- the tab's instance (sessionStorage + the shared feedback queue) ---- */
let inst = null
async function sinkToQueue(e) {
  const { searchFeedbackQueue } = await import('./searchFeedbackQueue.js')
  searchFeedbackQueue().push(e)
}
function tab() {
  if (!inst) {
    const ss = typeof sessionStorage !== 'undefined' ? sessionStorage : null
    inst = createSearchAttribution({
      store: { get: k => ss?.getItem(k) ?? null, set: (k, v) => ss?.setItem(k, v) },
      sink: (e) => { void sinkToQueue(e) },
    })
  }
  return inst
}

export const rememberSearchClick = (c) => tab().remember(c)
export const searchOrigin = (id) => tab().origin(id)
export const reportSearchSignal = (id, event, dwellMs) => tab().report(id, event, dwellMs)
