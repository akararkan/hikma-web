/* =========================================================
   Reels feed tabs — ONLY "For you" and "Following" (docs/feed-tabs/WEB.md; the owner's later word replaces the earlier
   "Latest + Following").
     · FOR_YOU    the ranked Reels engine (GET /reels/feed with its session): reactions, comments, watching and sharing.
                  When the engine answers an EMPTY first batch the viewer falls back to the newest public reels
                  (the "latest" read, public for guests), so the tab is never empty while reels exist.
     · FOLLOWING  reels from the accounts the reader follows, newest first (needs a signed-in reader).
   LATEST is no longer a tab; it lives on only as that fallback. Every entry point goes through `normalizeReelTab`, which
   maps any other name (a stale `?tab=latest` link, an old stored 'LATEST', Friends, a typo) to FOR_YOU. The reader's
   last choice is remembered.

   Pure functions only (no React): unit-tested in tests/reelTabs.test.js.
   ========================================================= */

export const REEL_TABS = Object.freeze(['FOR_YOU', 'FOLLOWING'])
export const DEFAULT_REEL_TAB = 'FOR_YOU'
export const REEL_TAB_KEY = 'ika_reels_tab'

/** Any spelling of "following" → FOLLOWING; everything else (latest, friends, for-you, '', null, junk) → FOR_YOU. */
export function normalizeReelTab(value) {
  const s = String(value ?? '').trim().toUpperCase().replace(/[\s-]+/g, '_')
  return s === 'FOLLOWING' ? 'FOLLOWING' : DEFAULT_REEL_TAB
}

const store = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null } }

/**
 * The tab to open on. An explicit request (a `?tab=` deep link) wins — and a stale name falls back to FOR_YOU, it does
 * not fall through to whatever was remembered. With no request, the remembered choice, then the default.
 */
export function initialReelTab(requested, storage = store()) {
  if (requested != null && String(requested).trim() !== '') return normalizeReelTab(requested)
  const saved = (() => { try { return storage?.getItem(REEL_TAB_KEY) ?? null } catch { return null } })()
  return normalizeReelTab(saved)
}

export function rememberReelTab(tab, storage = store()) {
  try { storage?.setItem(REEL_TAB_KEY, normalizeReelTab(tab)) } catch { /* private mode: not remembered */ }
}

export const reelTabLabel = (tab) => (normalizeReelTab(tab) === 'FOLLOWING' ? 'Following' : 'For you')

/** Following only makes sense for a signed-in reader. */
export const tabNeedsSignIn = (tab) => normalizeReelTab(tab) === 'FOLLOWING'

/* ---- Latest = newest first -------------------------------------------------------------------------------------- */

const timeOf = (r) => {
  const t = Date.parse(r?.publishedAt || r?._reel?.publishedAt || r?.createdAt || '')
  return Number.isFinite(t) ? t : null
}

/** Newest first, stable. Rows without a time keep their relative order and sort after the dated ones. */
export function newestFirst(list) {
  return (list || [])
    .map((r, i) => ({ r, i, t: timeOf(r) }))
    .sort((a, b) => {
      if (a.t == null && b.t == null) return a.i - b.i
      if (a.t == null) return 1
      if (b.t == null) return -1
      return b.t - a.t || a.i - b.i
    })
    .map(x => x.r)
}

/** Append `items` to `list` without repeating an id, keeping everything newest-first. */
export function mergeNewestFirst(list, items) {
  const seen = new Set((list || []).map(x => String(x.id)))
  const fresh = (items || []).filter(x => x && !seen.has(String(x.id)))
  return newestFirst([...(list || []), ...fresh])
}

/* ---- Day buckets (GET /posts/reels?day=YYYY-MM-DD is UTC, one day at a time) ------------------------------------ */

/** 'YYYY-MM-DD' (UTC) for `from` shifted back `back` days. */
export function utcDay(from, back = 0) {
  const d = new Date(from instanceof Date ? from.getTime() : from)
  d.setUTCDate(d.getUTCDate() - back)
  return d.toISOString().slice(0, 10)
}

/** The next day to ask after `day`, or null once `limitDays` days back from `today` have been walked. */
export function nextDay(day, today, limitDays = 60) {
  const t = Date.parse(day + 'T00:00:00Z')
  if (!Number.isFinite(t)) return null
  const next = utcDay(t, 1)
  const age = Math.round((Date.parse(utcDay(today, 0) + 'T00:00:00Z') - Date.parse(next + 'T00:00:00Z')) / 864e5)
  return age > limitDays ? null : next
}
