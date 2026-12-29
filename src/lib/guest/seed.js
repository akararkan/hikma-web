/* =========================================================
   window.__GUEST_SEED__ — the public answers the server already read (ssr/pages.js), so the first render of a reel, post, profile or tag
   page needs no request and flashes nothing (docs/guest/BRIEF.md 4.7).

   Shape: { v: 1, paths: [page addresses the seed is for], responses: { '<public API path>': <the API's own JSON> } }.
   The public API client (src/api/publicApi.js) asks `takeSeed` BEFORE it goes to the network, with the same path it would request:

     · only while the page is still the one the server rendered (location path is one of `paths`; a link followed afterwards never uses it);
     · only the first page of a list (a cursor means "more", which the seed never holds);
     · each answer is handed out ONCE and then forgotten, so going back to the page asks the API again (fresh counts, hidden = hidden);
     · a seed older than SEED_MAX_AGE_MS (a tab restored hours later) is ignored;
     · anything that is not exactly this shape is ignored. The seed holds public DTOs only (ssr/dto.js).
   Pure: the seed and the clock are passed in, so tests need no window.
   ========================================================= */
export const SEED_MAX_AGE_MS = 5 * 60 * 1000

const decode = (s) => { try { return decodeURIComponent(s) } catch { return s } }
const bare = (p) => decode(String(p || '').split('?')[0].split('#')[0]).replace(/\/+$/, '') || '/'

/** → the seeded JSON for `apiPath` (e.g. '/posts/abc'), or null. `query` is the request's query object. */
export function takeSeed(seed, apiPath, { pathname, query, now = Date.now(), at = 0 } = {}) {
  if (!seed || typeof seed !== 'object' || seed.v !== 1 || !Array.isArray(seed.paths) || !seed.responses || typeof seed.responses !== 'object') return null
  if (query && query.cursor) return null
  if (at && now - at > SEED_MAX_AGE_MS) return null
  const here = bare(pathname)
  if (!seed.paths.some(p => bare(p) === here)) return null
  const key = decode(String(apiPath || '')).split('?')[0]
  const hit = Object.keys(seed.responses).find(k => decode(k) === key)
  if (hit === undefined) return null
  const value = seed.responses[hit]
  delete seed.responses[hit]
  return value ?? null
}

/** The browser's seed: window.__GUEST_SEED__ and the address bar. Never throws; null outside a browser. */
export function browserSeed() {
  try {
    if (typeof window === 'undefined') return null
    const seed = window.__GUEST_SEED__
    if (!seed) return null
    const at = typeof performance !== 'undefined' && Number.isFinite(performance.timeOrigin) ? Math.round(performance.timeOrigin) : 0   // when this page started loading
    return { seed, pathname: window.location.pathname, at }
  } catch { return null }
}

export function takeBrowserSeed(apiPath, query) {
  const b = browserSeed()
  if (!b) return null
  return takeSeed(b.seed, apiPath, { pathname: b.pathname, query, at: b.at })
}
