/* =========================================================
   Home feed tabs: exactly TWO (docs/feed-tabs/WEB.md).
     FOR_YOU    GET /feed/for-you   the ranked feed: reactions, comments, watching and sharing (messages, stories) of the
                                    people and posts around you, plus a few discoveries.
     FOLLOWING  GET /feed/following only the accounts you follow, newest first (an optional "Top" order ranks the same window).
   Friends, Trending, Research and Questions are no longer Home tabs (Explore, Research and Q&A keep their own pages).
   Any other name (an old `?tab=` link, a stored value, a typo) opens FOR_YOU.
   Pure: unit-tested in tests/feedTabs.test.js.
   ========================================================= */
export const FEED_TABS = Object.freeze(['FOR_YOU', 'FOLLOWING'])
export const DEFAULT_FEED_TAB = 'FOR_YOU'

export function normalizeFeedTab(value) {
  const s = String(value ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  return s === 'FOLLOWING' ? 'FOLLOWING' : DEFAULT_FEED_TAB
}

/** The tab Home opens on: an explicit `?tab=` link (a stale name falls back to FOR_YOU), else FOR_YOU. Nothing is remembered:
 *  Home always opens on For you, so a reader who last looked at Following never lands on a tab they forgot they chose. */
export function initialFeedTab(search = '') {
  let asked = null
  try { asked = new URLSearchParams(search).get('tab') } catch { /* no query */ }
  return normalizeFeedTab(asked)
}

/** Tab → the v2 feed mode it reads (`latest` = /feed/following chronological, `top` = the same window ranked). */
export const FEED_MODE_OF_TAB = Object.freeze({ FOR_YOU: 'for-you', FOLLOWING: 'latest' })

/**
 * Pages to walk for a first screen. The server may answer a page with NO items but a `nextCursor` (everything in that window
 * was dropped by the eligibility gate): that is "keep going", not "empty". Reads up to `maxHops` further pages, passing each
 * answer's cursor on, and stops at the first page with items or the end.
 * @param read (cursor|null) → Promise<{items, nextCursor, sessionId?}>   @param onPage (res) called for every page read
 */
export async function readFilled(read, cursor = null, { maxHops = 6, onPage } = {}) {
  let res = await read(cursor)
  onPage?.(res)
  let hops = 0
  while (!(res.items || []).length && res.nextCursor && hops < maxHops) {
    res = await read(res.nextCursor)
    onPage?.(res)
    hops += 1
  }
  return res
}
