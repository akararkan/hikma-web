/* =========================================================
   storyData — load, cache, warm and report stories (browser side)
   ---------------------------------------------------------
   · loadPlayback(authorId): the playback contract first (GET /stories/users/{id}); a server without it (404/405/501) or a
     failed call falls back to GET /stories/by-author/{id} + the local frame-level seen record. Either way the caller gets
     the same player-shaped result (lib/storyItems.js). Cached ~45 s and coalesced, so a tray that already warmed an
     author makes opening them instant.
   · warmItems(items): decode the next images and ask the browser to buffer the next clips, so "next" paints at once.
   · reportSeen(ids): ONE batch request (POST /stories/seen); a server without it falls back to the old per-story view call.
   ========================================================= */
import { api, adapters, assetUrl } from '../api/index.js'
import { pickImageUrl } from './imageVariants.js'
import { imageSupportNow } from './imageSupport.js'
import { thumbHashToDataURL } from './thumbhash.js'
import { isItemSeen } from './storySeen.js'
import { normalizePlayback, warmTargets, mapLegacyRow } from './storyItems.js'

export const storyHelpers = {
  assetUrl,
  pickImage: (abs, raw) => pickImageUrl(abs, 'large', raw, { ...(imageSupportNow() || {}), dpr: (typeof window !== 'undefined' && window.devicePixelRatio) || 1 }),
  thumbHashToDataURL,
  timeAgo: adapters.timeAgo,
  isSeen: isItemSeen,
}

const TTL_MS = 45_000
const cache = new Map()          // String(authorId) → { at, data, promise }

const notThere = (e) => e && (e.status === 404 || e.status === 405 || e.status === 501)

/** @returns {Promise<{items, firstUnseenIndex, nextAuthorId, prevAuthorId, preload, author, self, contract}>} */
export function loadPlayback(authorId, { force = false } = {}) {
  const key = String(authorId)
  const hit = cache.get(key)
  if (!force && hit) {
    if (hit.promise) return hit.promise
    if (Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.data)
  }
  const promise = (async () => {
    let data
    try {
      const resp = await api.stories.user(authorId)
      data = normalizePlayback(resp, storyHelpers)
    } catch {
      // contract missing or failing (an old server, a 5xx) → the legacy list; if THAT also fails the caller sees the error
      const rows = await api.stories.byAuthor(authorId)
      data = normalizePlayback((rows || []).map(r => ({ ...r })), storyHelpers)
    }
    // the local record can only ADD "seen" (another device may have seen more, never fewer)
    data.items = data.items.map(it => (it.seen || !isItemSeen(it.id) ? it : { ...it, seen: true }))
    const i = data.items.findIndex(it => !it.seen)
    data.firstUnseenIndex = i < 0 ? 0 : i
    cache.set(key, { at: Date.now(), data })
    return data
  })()
  cache.set(key, { at: Date.now(), promise })
  promise.catch(() => { if (cache.get(key)?.promise === promise) cache.delete(key) })
  return promise
}

export function invalidatePlayback(authorId) {
  if (authorId == null) cache.clear()
  else cache.delete(String(authorId))
}

/** Peek at a cached author without fetching (used to size the queue before everything is loaded). */
export const cachedPlayback = (authorId) => { const h = cache.get(String(authorId)); return h && !h.promise ? h.data : null }

/* ---- warming --------------------------------------------------------------- */
const warmedImages = new Set()
const warmedVideos = new Map()   // url → <video>
const MAX_WARM_VIDEOS = 3

export function warmItems(items, limit = 3) {
  if (typeof document === 'undefined') return
  for (const t of warmTargets(items, limit)) {
    if (t.kind === 'image') {
      if (warmedImages.has(t.url)) continue
      warmedImages.add(t.url)
      if (warmedImages.size > 80) warmedImages.delete(warmedImages.values().next().value)
      const img = new Image(); img.decoding = 'async'; img.src = t.url
    } else {
      if (t.poster && !warmedImages.has(t.poster)) { warmedImages.add(t.poster); const p = new Image(); p.src = t.poster }
      if (warmedVideos.has(t.url) || /\.m3u8(\?|$)/i.test(t.url)) continue   // HLS playlists are fetched by the player itself
      const v = document.createElement('video')
      v.preload = 'auto'; v.muted = true; v.playsInline = true; v.src = t.url
      warmedVideos.set(t.url, v)
      while (warmedVideos.size > MAX_WARM_VIDEOS) {
        const [oldUrl, old] = warmedVideos.entries().next().value
        try { old.removeAttribute('src'); old.load() } catch { /* noop */ }
        warmedVideos.delete(oldUrl)
      }
    }
  }
}

/* ---- seen ------------------------------------------------------------------ */
/** Send a batch of seen ids. Throws only when nothing at all could be sent. */
export async function reportSeen(ids) {
  if (!ids?.length) return
  try {
    await api.stories.markSeen(ids)
  } catch (e) {
    if (!notThere(e)) throw e
    // an older server: the single-story view call is the same fact, one request each (capped)
    await Promise.allSettled(ids.slice(0, 25).map(id => api.stories.recordView(id)))
  }
}

export { mapLegacyRow }
