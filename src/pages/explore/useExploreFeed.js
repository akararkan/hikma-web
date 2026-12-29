/* =========================================================
   useExploreFeed — the discovery grid's data.

   Source of truth: GET /api/v1/feed/trending (the personalised "Trending" surface of the feed v2 — already filtered for
   blocked / muted / private / not-interested, ranked, cursor-paged, and carrying each post's media geometry).
   `scope=topic&scopeId=<id>` narrows it to a topic subtree. Nothing here invents an endpoint.

   Older servers (or a mock without that route) answer 404 / empty: the grid then falls back to the legacy reel and post
   feeds that the old Explore already used, mapped to the same tiles.

   Back-navigation: opening a tile leaves the page; coming back (browser Back) must land on the same tiles at the same
   scroll position. The tiles, cursor and scroll offset are kept in a module-level cache per topic (and the last 3
   topics), so the grid appears instantly and the scroll is restored before paint.
   ========================================================= */
import React from 'react'
import { http } from '../../api/http.js'
import { assetUrl } from '../../api/config.js'
import { api } from '../../api/index.js'
import { tilesFromItems, tileFromPostView } from '../../lib/exploreTiles.js'

const PAGE = 30
const FIRST_TARGET = 24          // keep paging on first load until the grid has about this many tiles
const MAX_FIRST_PAGES = 3
const CACHE_MAX = 3
const FRESH_MS = 5 * 60 * 1000   // a cached grid older than this reloads on a fresh visit (not on Back)

/** topic key → { tiles, seen, cursor, sessionId, done, scrollY, at, degraded } */
const cache = new Map()
const keyOf = (topic) => topic || 'all'

function remember(topic, state) {
  cache.delete(keyOf(topic))
  cache.set(keyOf(topic), { ...state, at: Date.now() })
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value)
}

/** Save the scroll offset for the topic on screen (called just before a tile navigates away). */
export function saveExploreScroll(topic, y) {
  const c = cache.get(keyOf(topic))
  if (c) c.scrollY = y
}
export function exploreScrollFor(topic) { return cache.get(keyOf(topic))?.scrollY || 0 }
export function __resetExploreCache() { cache.clear() }

async function fetchPage(topic, cursor, sessionId, signal) {
  const res = await http.get('/api/v1/feed/trending', {
    cursor: cursor || undefined, limit: PAGE, sessionId: sessionId || undefined,
    scope: topic ? 'topic' : 'global', scopeId: topic || undefined,
  }, { signal })
  return {
    items: res?.items || [], cursor: res?.nextCursor || null,
    sessionId: res?.feedSessionId || sessionId || null, degraded: !!res?.degraded,
  }
}

/** The pre-v2 sources, mapped to tiles: the reels the old Explore showed plus the home feed's media posts. */
async function legacyTiles(signal) {
  const out = []
  const seen = new Set()
  const push = (rows) => {
    for (const r of rows || []) {
      const t = tileFromPostView(r)
      if (t && !seen.has(t.key)) { seen.add(t.key); out.push(t) }
    }
  }
  const settled = await Promise.allSettled([
    api.reels.forYou({ pageSize: 24 }).then(r => (r?.length ? r : api.reels.feed({ pageSize: 24 }))),
    api.posts.home({ pageSize: 30 }).then(r => r?.items || r || []),
  ])
  if (signal?.aborted) return { tiles: [], seen }
  for (const s of settled) if (s.status === 'fulfilled') push(s.value)
  return { tiles: out, seen }
}

const isAbort = (e) => e?.name === 'AbortError'
const isMissing = (e) => e?.status === 404 || e?.status === 405 || e?.status === 501

export function useExploreFeed(topic, { fresh = false } = {}) {
  const [state, setState] = React.useState(() => {
    const c = cache.get(keyOf(topic))
    if (c && (!fresh || Date.now() - c.at < FRESH_MS)) return { status: c.tiles.length ? 'ready' : 'empty', tiles: c.tiles, done: c.done, degraded: c.degraded, error: null, more: false }
    return { status: 'loading', tiles: [], done: false, degraded: false, error: null, more: false }
  })
  const live = React.useRef({ cursor: null, sessionId: null, seen: new Set(), ctl: null, busy: false, topic })

  /* (Re)load when the topic changes. A warm cache hit skips the network entirely. */
  React.useEffect(() => {
    const k = keyOf(topic)
    const c = cache.get(k)
    const L = live.current
    L.ctl?.abort()
    const ctl = new AbortController()
    L.ctl = ctl; L.topic = topic; L.busy = false

    if (c && (!fresh || Date.now() - c.at < FRESH_MS)) {
      L.cursor = c.cursor; L.sessionId = c.sessionId; L.seen = c.seen
      setState({ status: c.tiles.length ? 'ready' : 'empty', tiles: c.tiles, done: c.done, degraded: c.degraded, error: null, more: false })
      return () => ctl.abort()
    }

    setState({ status: 'loading', tiles: [], done: false, degraded: false, error: null, more: false })
    L.cursor = null; L.sessionId = null; L.seen = new Set()

    ;(async () => {
      try {
        let tiles = []; let cursor = null; let sessionId = null; let degraded = false; let pages = 0
        do {
          const p = await fetchPage(topic, cursor, sessionId, ctl.signal)
          if (ctl.signal.aborted) return
          tiles = tiles.concat(tilesFromItems(p.items, assetUrl, L.seen))
          cursor = p.cursor; sessionId = p.sessionId; degraded = degraded || p.degraded
          pages += 1
        } while (cursor && tiles.length < FIRST_TARGET && pages < MAX_FIRST_PAGES)

        let done = !cursor
        if (!tiles.length && !topic) {
          // Nothing from the v2 surface: use what the old Explore showed (no cursor → one page).
          const legacy = await legacyTiles(ctl.signal)
          if (ctl.signal.aborted) return
          tiles = legacy.tiles; L.seen = legacy.seen; done = true; cursor = null
        }
        L.cursor = cursor; L.sessionId = sessionId
        remember(topic, { tiles, seen: L.seen, cursor, sessionId, done, degraded, scrollY: 0 })
        setState({ status: tiles.length ? 'ready' : 'empty', tiles, done, degraded, error: null, more: false })
      } catch (e) {
        if (isAbort(e) || ctl.signal.aborted) return
        if (isMissing(e) && !topic) {
          try {
            const legacy = await legacyTiles(ctl.signal)
            if (ctl.signal.aborted) return
            L.seen = legacy.seen; L.cursor = null
            remember(topic, { tiles: legacy.tiles, seen: L.seen, cursor: null, sessionId: null, done: true, degraded: false, scrollY: 0 })
            setState({ status: legacy.tiles.length ? 'ready' : 'empty', tiles: legacy.tiles, done: true, degraded: false, error: null, more: false })
            return
          } catch (e2) { if (isAbort(e2)) return }
        }
        setState(s => ({ ...s, status: 'error', error: e, more: false }))
      }
    })()
    return () => ctl.abort()
  }, [topic, fresh])

  const loadMore = React.useCallback(async () => {
    const L = live.current
    if (L.busy || !L.cursor) return
    L.busy = true
    setState(s => ({ ...s, more: true }))
    const ctl = L.ctl
    try {
      const p = await fetchPage(L.topic, L.cursor, L.sessionId, ctl?.signal)
      if (ctl?.signal.aborted) return
      const add = tilesFromItems(p.items, assetUrl, L.seen)
      L.cursor = p.cursor; L.sessionId = p.sessionId
      setState(s => {
        const tiles = s.tiles.concat(add)
        const done = !p.cursor
        remember(L.topic, { tiles, seen: L.seen, cursor: L.cursor, sessionId: L.sessionId, done, degraded: s.degraded, scrollY: cache.get(keyOf(L.topic))?.scrollY || 0 })
        return { ...s, tiles, done, more: false }
      })
    } catch (e) {
      if (!isAbort(e)) setState(s => ({ ...s, more: false, loadMoreFailed: true }))
    } finally {
      L.busy = false
    }
  }, [])

  const retry = React.useCallback(() => {
    cache.delete(keyOf(live.current.topic))
    setState({ status: 'loading', tiles: [], done: false, degraded: false, error: null, more: false })
    // re-run the load effect by flipping through a no-op topic change is overkill: just call the loader directly
    ;(async () => {
      const L = live.current
      L.ctl?.abort()
      const ctl = new AbortController(); L.ctl = ctl; L.seen = new Set(); L.cursor = null; L.sessionId = null
      try {
        const p = await fetchPage(L.topic, null, null, ctl.signal)
        if (ctl.signal.aborted) return
        let tiles = tilesFromItems(p.items, assetUrl, L.seen)
        L.cursor = p.cursor; L.sessionId = p.sessionId
        let done = !p.cursor
        if (!tiles.length && !L.topic) { const lg = await legacyTiles(ctl.signal); tiles = lg.tiles; L.seen = lg.seen; done = true; L.cursor = null }
        remember(L.topic, { tiles, seen: L.seen, cursor: L.cursor, sessionId: L.sessionId, done, degraded: p.degraded, scrollY: 0 })
        setState({ status: tiles.length ? 'ready' : 'empty', tiles, done, degraded: p.degraded, error: null, more: false })
      } catch (e) { if (!isAbort(e)) setState(s => ({ ...s, status: 'error', error: e })) }
    })()
  }, [])

  return { ...state, loadMore, retry, sessionId: live.current.sessionId }
}
