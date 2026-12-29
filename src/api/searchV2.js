/* =========================================================
   Search engine v2 + tags v2 — the "TikTok-style" tag & search backend (docs/search/TAG_SEARCH.md §7).

   Path rule (backend): the legacy Elasticsearch search keeps GET /api/v1/search and GET /api/v1/tags/{tag}/content.
   The new engine answers them only with `v=2`; search is also always at /api/v1/search/v2. This module therefore uses
   `/api/v1/search/v2` and `/api/v1/tags/{key}/content?v=2` — the legacy modules (api/search.js, api/tags.js) are
   untouched and keep serving Questions, Research, Sounds and the old tag leaderboard.

   Everything here is best-effort and cancellable: callers pass an AbortSignal; a failure never throws past a feedback
   call; the visibility contract lives on the server (only approved, visible content is ever returned).
   ========================================================= */
import { http } from './http.js'
import { v2Params } from '../lib/searchText.js'

const clampLimit = (n, d, max) => Math.max(1, Math.min(max, Number(n) || d))

export const searchV2 = {
  /**
   * Universal search. `state` = { q, type, time, language, sort } (see lib/searchText.parseSearchParams).
   * Returns the raw SearchResponse: { query, sections, relatedSearches, relatedTags, supportCard, nextCursor, meta }.
   */
  search(state, { cursor, limit = 20, signal } = {}) {
    return http.get('/api/v1/search/v2', {
      ...v2Params(state),
      cursor: cursor || undefined,
      limit: clampLimit(limit, 20, 50),
    }, { signal })
  },

  /** Autocomplete. `types` ⊆ TAG, PERSON, QUERY, RECENT. An empty `q` returns the viewer's recent searches. */
  suggest(q, { types, limit = 8, signal } = {}) {
    return http.get('/api/v1/search/suggest', {
      q: q || '',
      types: types?.length ? types.join(',') : undefined,
      limit: clampLimit(limit, 8, 20),
    }, { signal })
  },

  trending({ language, limit = 12, signal } = {}) {
    return http.get('/api/v1/search/trending', { language: language && language !== 'any' ? language : undefined, limit: clampLimit(limit, 12, 30) }, { signal })
  },

  history({ limit = 20 } = {}) { return http.get('/api/v1/search/history', { limit: clampLimit(limit, 20, 50) }) },
  /** Clear all history, or one entry when `q` is given. */
  clearHistory(q) { return http.del(`/api/v1/search/history${q ? `?q=${encodeURIComponent(q)}` : ''}`) },

  settings() { return http.get('/api/v1/search/settings') },
  /** Any subset of { historyEnabled, personalizationEnabled, hiddenFromSearch }. Returns the merged settings. */
  saveSettings(patch) { return http.put('/api/v1/search/settings', patch) },

  /**
   * Impression / click / dwell events. `beacon:true` (page hide) uses fetch keepalive so the batch survives the
   * unload. Never throws for beacon sends — feedback is best-effort.
   */
  async feedback(events, { beacon = false } = {}) {
    if (!events?.length) return { accepted: 0 }
    if (!beacon) return http.post('/api/v1/search/feedback', { events })
    try { return await http.post('/api/v1/search/feedback', { events }, { keepalive: true }) } catch { return { accepted: 0 } }
  },
}

export const tagsV2 = {
  /** Tag page header. `key` may be any spelling, alias or '#'-prefixed form. 404 TAG_NOT_FOUND for unknown/hidden/banned. */
  page(key, { signal } = {}) { return http.get(`/api/v1/tags/${encodeURIComponent(key)}`, undefined, { signal }) },

  /** Tag content. `tab` = top|recent; `type` = all|reels|posts|photos. → { tag, items, related, nextCursor }. */
  content(key, { tab = 'top', type, cursor, limit = 20, signal } = {}) {
    return http.get(`/api/v1/tags/${encodeURIComponent(key)}/content`, {
      v: 2, tab, type: type && type !== 'all' ? type : undefined, cursor: cursor || undefined, limit: clampLimit(limit, 20, 50),
    }, { signal })
  },

  /** Composer suggestions with counts (ACTIVE tags only). */
  suggest(q, { limit = 8, signal } = {}) { return http.get('/api/v1/tags/suggest', { q, limit: clampLimit(limit, 8, 20) }, { signal }) },

  /** Auto-tag suggestions from a draft caption: { suggestions: [{ key, displayName, confidence, basis, postCount }] }. */
  autoSuggest(caption, { signal } = {}) { return http.post('/api/v1/tags/auto-suggest', { caption }, { signal }) },

  /** Tag states for composer warnings: { tags: { key: ACTIVE|PENDING_REVIEW|RESTRICTED|HIDDEN|BANNED }, count, max }. */
  check({ caption, tags } = {}, { signal } = {}) { return http.post('/api/v1/tags/check', caption != null ? { caption } : { tags }, { signal }) },

  follow(key) { return http.post(`/api/v1/tags/${encodeURIComponent(key)}/follow`) },
  unfollow(key) { return http.del(`/api/v1/tags/${encodeURIComponent(key)}/follow`) },
}
