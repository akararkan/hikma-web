/* =========================================================
   feedImpressions — telling the server what was actually SEEN.

   Ranking learns from qualified impressions, not from deliveries: a post that
   was served but scrolled past teaches nothing, a post that sat half-visible
   for a second does. `useImpressionRef` is an IntersectionObserver that fires
   once per post when ≥50% of its card has been visible for ≥1000 ms — the same
   numbers the server's own definition uses — and queues the event here, to be
   sent in batches.

   Events carry a client-generated id, so a retried batch can never be counted
   twice; the SERVER re-derives "qualified" from the numbers and never takes
   our word for it. Every failure is swallowed — a lost impression costs one
   data point, never the feed.
   ========================================================= */
import React from 'react'
import { api } from '../api/index.js'

const FLUSH_MS = 4000
const MAX_BATCH = 40
const VISIBLE_PCT = 0.5
const VISIBLE_MS = 1000

let queue = []
let timer = null
let ctx = { surface: 'FOR_YOU', session: null }

const uuid = () => (globalThis.crypto?.randomUUID?.()
  || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16) }))

/** `leaving` = the page is going away: keepalive lets the request outlive it. */
export async function flushImpressions(leaving = false) {
  if (timer) { clearTimeout(timer); timer = null }
  if (!queue.length) return
  const batch = queue.slice(0, MAX_BATCH)
  queue = queue.slice(MAX_BATCH)
  try {
    await api.feed.impressions(
      { requestId: ctx.session || undefined, surface: ctx.surface, events: batch },
      leaving ? { keepalive: true } : undefined,   // keepalive bodies are capped at 64 KB; a batch is far below that
    )
  } catch {
    /* One retry would turn an outage into a storm; the data point is gone. */
  }
  if (queue.length) timer = setTimeout(() => { void flushImpressions() }, FLUSH_MS)
}

/** Set once per feed (surface + the session the server gave this scroll). */
export function setImpressionContext(surface, session) {
  ctx = { surface, session }
}

/** A card passed the viewability bar (≥50% for ≥1 s). */
export function noteImpression(postId, position) {
  queue.push({ eventId: uuid(), postId: String(postId), position: Math.max(0, position | 0), visibleMs: VISIBLE_MS, visiblePct: 50 })
  if (queue.length >= MAX_BATCH) { void flushImpressions(); return }
  if (!timer) timer = setTimeout(() => { void flushImpressions() }, FLUSH_MS)
}

/** Leaving the page is the last chance to report what was seen. */
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void flushImpressions(true) })
  window.addEventListener('pagehide', () => { void flushImpressions(true) })
}

/**
 * Callback ref for a feed card: reports ONE qualified impression for `postId`
 * once ≥50% of it has been on screen for ≥1 s. `position` is the card's place
 * in the page the server composed (0-based).
 */
export function useImpressionRef(postId, position, enabled = true) {
  const done = React.useRef(false)
  const io = React.useRef(null)
  const t = React.useRef(null)
  React.useEffect(() => { done.current = false }, [postId])
  return React.useCallback(node => {
    io.current?.disconnect(); io.current = null; clearTimeout(t.current)
    if (!node || !enabled || done.current || !postId || typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && e.intersectionRatio >= VISIBLE_PCT) {
        clearTimeout(t.current)
        t.current = setTimeout(() => {
          if (done.current) return
          done.current = true
          obs.disconnect()
          noteImpression(postId, position)
        }, VISIBLE_MS)
      } else clearTimeout(t.current)
    }, { threshold: [0, VISIBLE_PCT, 1] })
    obs.observe(node)
    io.current = obs
  }, [postId, position, enabled])
}
