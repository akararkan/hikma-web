/* =========================================================
   useSearchFeedback — impression / click / dwell events for the search ranker (POST /api/v1/search/feedback).

   · An IMPRESSION is counted once a card has been ≥50 % visible for ≥1 s (the app's qualified-impression rule), with
     the visible time as dwellMs. Scrolling back never re-counts (the batcher de-duplicates per query + item).
   · A CLICK is sent when a result is opened; it is flushed straight away — the page is about to change.
   · Batched (≤100/call), rate-limit aware (a 429 pauses sends and sheds impressions, never clicks), flushed on
     `pagehide` / tab hide with fetch keepalive so it survives the unload. Never surfaces an error to the reader.
   · Only sends when the response carried a `meta.queryId` (the server did not log the query otherwise, e.g. history off).

   The batching logic is pure and tested: lib/searchText.js → createFeedbackBatcher.
   ========================================================= */
import React from 'react'
import { searchFeedbackQueue as getBatcher } from '../../lib/searchFeedbackQueue.js'
import { rememberSearchClick } from '../../lib/searchAttribution.js'

const VISIBLE_RATIO = 0.5
const QUALIFIED_MS = 1000

/**
 * @param {string|null} queryId  `meta.queryId` of the response being shown
 * @returns {{ observe: (el, item, position) => (() => void), click: (item, position) => void }}
 */
export function useSearchFeedback(queryId) {
  const qid = React.useRef(queryId)
  React.useEffect(() => { qid.current = queryId }, [queryId])
  const io = React.useRef(null)
  const state = React.useRef(new WeakMap())    // element → { item, position, since, timer, sent }

  React.useEffect(() => () => { io.current?.disconnect(); io.current = null }, [])

  const ensureObserver = React.useCallback(() => {
    if (io.current || typeof IntersectionObserver === 'undefined') return io.current
    io.current = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const s = state.current.get(e.target)
        if (!s || s.sent) continue
        if (e.isIntersecting && e.intersectionRatio >= VISIBLE_RATIO) {
          if (s.timer == null) {
            s.since = performance.now()
            s.timer = setTimeout(() => {
              s.sent = true
              s.timer = null
              if (qid.current) getBatcher().push({ queryId: qid.current, contentType: s.item.contentType, contentId: s.item.id, position: s.position, event: 'IMPRESSION', dwellMs: performance.now() - s.since })
            }, QUALIFIED_MS)
          }
        } else if (s.timer != null) { clearTimeout(s.timer); s.timer = null }
      }
    }, { threshold: [0, VISIBLE_RATIO, 1] })
    return io.current
  }, [])

  const observe = React.useCallback((el, item, position) => {
    const obs = ensureObserver()
    if (!obs || !el) return undefined
    state.current.set(el, { item, position, since: 0, timer: null, sent: false })
    obs.observe(el)
    return () => {
      const s = state.current.get(el)
      if (s?.timer != null) clearTimeout(s.timer)
      state.current.delete(el)
      obs.unobserve(el)
    }
  }, [ensureObserver])

  const click = React.useCallback((item, position) => {
    if (!qid.current) return
    const b = getBatcher()
    b.push({ queryId: qid.current, contentType: item.contentType, contentId: item.id, position, event: 'CLICK' })
    b.flush({ beacon: true })
    // Remembered so the viewer can report what followed (watch to the end, save, share, follow).
    rememberSearchClick({ queryId: qid.current, contentType: item.contentType, contentId: item.id, position })
  }, [])

  return { observe, click }
}
