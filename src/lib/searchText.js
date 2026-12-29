/* =========================================================
   searchText — the pure logic behind web search, tag pages and the composer's tag help.
   No React, no DOM, no network: everything here is unit-tested with `node --test tests/`.

   Contract source: backend docs/search/TAG_SEARCH.md (§4 tags, §7 API) and the Tag & Search brief.

   · Hashtags: the SAME grammar as the backend's TagExtractor — letters, marks, digits, underscore and ZWNJ, at most
     100 chars, not glued to a preceding letter/digit/&/. The old client pattern was `#[\w]+`, which in JS is ASCII-only,
     so Arabic, Sorani and Kurmanji (ç ş ê î û) tags were never linked. Full-width (＃) and small (﹟) hash signs are
     folded to '#' one-for-one (UTF-16 length is preserved, so indices into the original text stay valid).
   · Highlights: the server sends [start, end) ranges in UTF-16 code units of the caption it returned — exactly a JS
     string index. They are clamped, merged and never allowed to split a surrogate pair.
   · Highlight colour: a tint of the Oxford Blue family. NO YELLOW (brand rule) — see HIGHLIGHT_TOKENS.
   ========================================================= */

/* ---------------- hashtags & mentions ---------------- */

const HASH_VARIANTS = /[＃﹟]/g           // ＃ FULLWIDTH NUMBER SIGN, ﹟ SMALL NUMBER SIGN
export const foldHash = (s) => String(s ?? '').replace(HASH_VARIANTS, '#')

const TAG_BODY = '[\\p{L}\\p{M}\\p{N}_\\u200C]{1,100}'
/** Fresh RegExp each call — global regexes keep lastIndex state. */
const tagRe = () => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_&/])#(${TAG_BODY})`, 'gu')
const mentionRe = () => new RegExp('(?<![\\p{L}\\p{M}\\p{N}_.])@([\\p{L}\\p{N}_.]{2,40})', 'gu')

export const MAX_TAGS_PER_ITEM = 30

/** Split a text into plain / tag / mention segments; concatenating `.text` gives the input back exactly. */
export function segmentText(text) {
  const src = String(text ?? '')
  if (!src) return []
  const folded = foldHash(src)
  const hits = []
  for (const m of folded.matchAll(tagRe())) hits.push({ kind: 'tag', start: m.index, end: m.index + m[0].length, key: m[1] })
  for (const m of folded.matchAll(mentionRe())) hits.push({ kind: 'mention', start: m.index, end: m.index + m[0].length, key: m[1] })
  hits.sort((a, b) => a.start - b.start)
  const out = []
  let at = 0
  for (const h of hits) {
    if (h.start < at) continue                      // overlapped by an earlier hit
    if (h.start > at) out.push({ kind: 'text', text: src.slice(at, h.start) })
    out.push({ kind: h.kind, text: src.slice(h.start, h.end), key: h.key })
    at = h.end
  }
  if (at < src.length) out.push({ kind: 'text', text: src.slice(at) })
  return out
}

/**
 * Chat body → segments: bare http(s) URLs first (so a `#fragment` inside a link is never read as a tag), then the
 * same #tag / @mention grammar as posts (segmentText) on the text between them. Pure; used by the chat bubble.
 */
const CHAT_URL_RE = /https?:\/\/[^\s<]+/g
export function chatSegments(text) {
  const src = String(text ?? '')
  if (!src) return []
  const out = []
  let at = 0
  for (const m of src.matchAll(CHAT_URL_RE)) {
    if (m.index > at) out.push(...segmentText(src.slice(at, m.index)))
    out.push({ kind: 'url', text: m[0] })
    at = m.index + m[0].length
  }
  if (at < src.length) out.push(...segmentText(src.slice(at)))
  return out
}

/** Distinct tag keys (as typed, ZWNJ kept) in author order, at most `max`. */
export function extractTagKeys(text, max = MAX_TAGS_PER_ITEM) {
  const seen = new Set()
  const out = []
  for (const s of segmentText(text)) {
    if (s.kind !== 'tag') continue
    const k = s.key.replace(/‌/g, '').toLowerCase()
    if (seen.has(k)) continue
    seen.add(k); out.push(s.key)
    if (out.length >= max) break
  }
  return out
}

/** Route for a tag key. The backend resolves any spelling, alias or '#'-prefixed form. */
export const tagHref = (key) => `/tags/${encodeURIComponent(String(key ?? '').replace(/^[#＃﹟]+/, ''))}`

/* ---------------- composer: "#" help ---------------- */

/**
 * The hashtag being typed at the caret, if any: `{ start, end, query }` where [start, end) covers "#que".
 * `null` when the caret is not inside (or right after) a tag token.
 */
export function activeHashQuery(value, caret) {
  const v = foldHash(value)
  const pos = Math.max(0, Math.min(Number(caret ?? v.length), v.length))
  let i = pos
  while (i > 0 && /[\p{L}\p{M}\p{N}_‌]/u.test(v[i - 1])) i--
  if (i === 0 || v[i - 1] !== '#') return null
  const start = i - 1
  const before = start > 0 ? v[start - 1] : ''
  if (before && /[\p{L}\p{M}\p{N}_&/]/u.test(before)) return null
  let j = pos
  while (j < v.length && /[\p{L}\p{M}\p{N}_‌]/u.test(v[j])) j++
  return { start, end: j, query: v.slice(start + 1, pos) }
}

/** Replace the token `range` with "#key " and return the new value and caret. */
export function insertTagAt(value, range, key) {
  const k = String(key ?? '').replace(/^[#＃﹟]+/, '')
  const before = value.slice(0, range.start)
  const after = value.slice(range.end)
  const sep = after.startsWith(' ') ? '' : ' '
  const inserted = `#${k}${sep}`
  return { value: before + inserted + after, caret: before.length + inserted.length }
}

/** Append "#key" to a caption unless it is already there; returns the new text. */
export function appendTag(value, key) {
  const k = String(key ?? '').replace(/^[#＃﹟]+/, '')
  if (!k) return value
  const norm = (s) => s.replace(/‌/g, '').toLowerCase()
  if (extractTagKeys(value).some(t => norm(t) === norm(k))) return value
  const v = String(value ?? '')
  return (v && !/\s$/.test(v) ? v + ' ' : v) + `#${k}`
}

/* ---------------- highlights ---------------- */

/**
 * `[{ text, hit }]` for a caption and server ranges. Ranges are clamped to the string, merged when they touch, and
 * nudged off the middle of a surrogate pair. An empty/invalid range list gives one un-highlighted segment.
 */
export function segmentHighlights(text, ranges) {
  const s = String(text ?? '')
  if (!s) return []
  const cleaned = []
  for (const r of ranges || []) {
    if (!Array.isArray(r) || r.length < 2) continue
    let a = Math.max(0, Math.min(s.length, Number(r[0])))
    let b = Math.max(0, Math.min(s.length, Number(r[1])))
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue
    if (a > 0 && isLow(s.charCodeAt(a)) && isHigh(s.charCodeAt(a - 1))) a--
    if (b < s.length && isLow(s.charCodeAt(b)) && isHigh(s.charCodeAt(b - 1))) b++
    cleaned.push([a, b])
  }
  if (!cleaned.length) return [{ text: s, hit: false }]
  cleaned.sort((x, y) => x[0] - y[0])
  const merged = [cleaned[0].slice()]
  for (const [a, b] of cleaned.slice(1)) {
    const last = merged[merged.length - 1]
    if (a <= last[1]) last[1] = Math.max(last[1], b)
    else merged.push([a, b])
  }
  const out = []
  let at = 0
  for (const [a, b] of merged) {
    if (a > at) out.push({ text: s.slice(at, a), hit: false })
    out.push({ text: s.slice(a, b), hit: true })
    at = b
  }
  if (at < s.length) out.push({ text: s.slice(at), hit: false })
  return out
}
const isHigh = (c) => c >= 0xD800 && c <= 0xDBFF
const isLow = (c) => c >= 0xDC00 && c <= 0xDFFF

/** The caption's highlight ranges out of a result item's `highlights` array. */
export function captionRanges(highlights) {
  const out = []
  for (const h of highlights || []) if (h?.field === 'caption') out.push(...(h.ranges || []))
  return out
}

/**
 * Highlight tokens. Soft Oxford Blue tints on light and dark — deliberately NOT yellow, and NOT <mark>'s default.
 * The CSS variables in styles/search.css carry the same values; tests assert neither contains a yellow/amber hue.
 */
export const HIGHLIGHT_TOKENS = {
  light: 'rgba(0, 33, 71, 0.14)',
  dark: 'rgba(120, 170, 230, 0.28)',
}

/** Hue (0–360) of an `rgb()/rgba()/#hex` colour, or null for greys. Used by tests to enforce the no-yellow rule. */
export function hueOf(color) {
  let r; let g; let b
  const c = String(color).trim()
  let m = c.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i)
  if (m) { r = +m[1]; g = +m[2]; b = +m[3] }
  else if ((m = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i))) {
    const h = m[1].length === 3 ? m[1].split('').map(x => x + x).join('') : m[1]
    r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16)
  } else return null
  const mx = Math.max(r, g, b); const mn = Math.min(r, g, b)
  if (mx === mn) return null
  const d = mx - mn
  let h
  if (mx === r) h = ((g - b) / d) % 6
  else if (mx === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  h *= 60
  return h < 0 ? h + 360 : h
}

/** Yellow/amber/orange band the brand forbids (hues roughly 35°–75°). */
export const isYellowish = (color) => { const h = hueOf(color); return h != null && h >= 35 && h <= 75 }

/* ---------------- matchedOn labels ---------------- */

const MATCHED_KEYS = { caption: 'search.matched.caption', tags: 'search.matched.tags', ocr: 'search.matched.ocr', speech: 'search.matched.speech', alt: 'search.matched.alt', place: 'search.matched.place' }
/** i18n keys for a result's `matchedOn` layers, de-duplicated, unknown layers dropped. */
export function matchedKeys(matchedOn) {
  const seen = new Set()
  const out = []
  for (const l of matchedOn || []) {
    const k = MATCHED_KEYS[String(l).toLowerCase()]
    if (k && !seen.has(k)) { seen.add(k); out.push(k) }
  }
  return out
}

/* ---------------- counts ---------------- */

const LOCALE_OF = { en: 'en', ar: 'ar', ckb: 'ckb', kmr: 'tr' }   // Kurmanji has no Intl locale of its own: Latin digits, Turkish-style suffixes are not used
/**
 * "12.4K" / "1.2M" per locale. Latin digits for every language (the web has no numerals setting yet; the brief says
 * numerals follow the user's setting — this is the honest default). Falls back to a plain number if Intl lacks the locale.
 */
export function formatCount(n, lang = 'en') {
  const v = Number(n)
  if (!Number.isFinite(v)) return '0'
  if (Math.abs(v) < 1000) return String(Math.trunc(v))
  const tag = `${LOCALE_OF[lang] || 'en'}-u-nu-latn`
  try {
    return new Intl.NumberFormat(tag, { notation: 'compact', maximumFractionDigits: 1 }).format(v)
  } catch {
    try { return new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(v) } catch { return String(Math.round(v)) }
  }
}

/* ---------------- bidi ---------------- */

/** Wrap text in a first-strong isolate so a Latin tag inside an Arabic sentence (or the reverse) cannot reorder its neighbours. */
export const isolate = (s) => `⁨${s}⁩`

/* ---------------- URL state ---------------- */

export const SEARCH_TYPES = ['all', 'reels', 'posts', 'people', 'tags']
export const MORE_TYPES = ['questions', 'research', 'sounds']      // legacy Elasticsearch surfaces, kept beside the new engine
export const SEARCH_TIMES = ['any', '24h', '7d', '30d']
export const SEARCH_SORTS = ['relevance', 'newest', 'most_liked']
export const SEARCH_LANGS = ['any', 'ar', 'ckb', 'kmr', 'en']
export const MAX_QUERY_CHARS = 100

/** Validate an arbitrary query-string into a complete search state (unknown values fall back to defaults). */
export function parseSearchParams(sp) {
  const get = (k) => (typeof sp?.get === 'function' ? sp.get(k) : sp?.[k]) ?? ''
  const pick = (v, list, d) => (list.includes(v) ? v : d)
  const q = cleanQuery(get('q'))
  return {
    q,
    type: pick(get('type'), [...SEARCH_TYPES, ...MORE_TYPES], 'all'),
    time: pick(get('time'), SEARCH_TIMES, 'any'),
    language: pick(get('language'), SEARCH_LANGS, 'any'),
    sort: pick(get('sort'), SEARCH_SORTS, 'relevance'),
  }
}

/** URLSearchParams for a state, omitting defaults so shared links stay short. */
export function buildSearchParams(state) {
  const p = new URLSearchParams()
  const s = { q: '', type: 'all', time: 'any', language: 'any', sort: 'relevance', ...state }
  if (s.q) p.set('q', s.q)
  if (s.type !== 'all') p.set('type', s.type)
  if (s.time !== 'any') p.set('time', s.time)
  if (s.language !== 'any') p.set('language', s.language)
  if (s.sort !== 'relevance') p.set('sort', s.sort)
  return p
}

/** Trim, drop control characters (the server rejects them), cap at 100 characters without splitting a surrogate pair. */
export function cleanQuery(q) {
  let s = String(q ?? '').replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim()
  if (s.length > MAX_QUERY_CHARS) {
    s = s.slice(0, MAX_QUERY_CHARS)
    if (isHigh(s.charCodeAt(s.length - 1))) s = s.slice(0, -1)
  }
  return s
}

/** Query params the v2 endpoint takes for a state (legacy "more" tabs are not v2 types). */
export function v2Params(state) {
  const type = SEARCH_TYPES.includes(state.type) ? state.type : 'all'
  return {
    q: state.q,
    type: type === 'all' ? undefined : type,
    time: state.time && state.time !== 'any' ? state.time : undefined,
    language: state.language && state.language !== 'any' ? state.language : undefined,
    sort: state.sort && state.sort !== 'relevance' ? state.sort : undefined,
  }
}

/* ---------------- result plumbing ---------------- */

/** Where a result opens. */
export const contentHref = (item) => (item?.contentType === 'REEL' ? `/reels/${item.id}` : `/posts/${item?.id}`)

/** The tabs to show: Top always; the others only when the response proved they hold something, plus the active one. */
export function visibleTabs(response, active) {
  const has = new Set(['all'])
  for (const s of response?.sections || []) {
    if (s.type === 'PEOPLE' && s.people?.length) has.add('people')
    if (s.type === 'TAGS' && s.tags?.length) has.add('tags')
    if (s.type === 'TAG_CARD') has.add('tags')
    if (s.type === 'CONTENT') {
      for (const it of s.items || []) { has.add(it.contentType === 'REEL' ? 'reels' : 'posts') }
    }
  }
  if (active) has.add(active)
  return ['all', 'reels', 'posts', 'people', 'tags'].filter(t => has.has(t))
}

/* ---------------- feedback batching ---------------- */

/**
 * Batches impression/click/dwell events for POST /search/feedback (≤100 per call, 30 calls/min server-side).
 *
 *  · de-duplicates an IMPRESSION per (queryId, contentId) — scrolling back must not re-count;
 *  · flushes on a timer, on reaching `maxBatch`, and on demand (page hide → `flush({ beacon: true })`);
 *  · rate-limit aware: after a 429 (or any send failure carrying `retryAfterSeconds`) it pauses sends for that long,
 *    caps its queue (oldest impressions dropped first — clicks and watch events are kept), and never throws;
 *  · after a non-429 failure the batch is re-queued ONCE, then dropped (feedback is best-effort, never a user-facing error).
 *
 * `send(events, { beacon })` must return a promise; timers and the clock are injectable for tests.
 */
const stripInternal = (e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== '_retried'))

export function createFeedbackBatcher({ send, maxBatch = 50, flushMs = 4000, maxQueue = 300, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let queue = []
  let timer = null
  let pausedUntil = 0
  let inflight = false
  const seen = new Set()

  const schedule = () => {
    if (timer != null || !queue.length) return
    const wait = Math.max(flushMs, pausedUntil - now())
    timer = setTimer(() => { timer = null; flush() }, wait)
  }

  async function flush({ beacon = false } = {}) {
    if (!queue.length || inflight) return
    if (!beacon && now() < pausedUntil) { schedule(); return }
    const batch = queue.slice(0, Math.min(100, maxBatch))
    queue = queue.slice(batch.length)
    inflight = true
    try {
      await send(batch.map(stripInternal), { beacon })
    } catch (e) {
      const retry = Number(e?.retryAfterSeconds)
      if (e?.status === 429 || Number.isFinite(retry)) {
        pausedUntil = now() + (Number.isFinite(retry) && retry > 0 ? retry : 60) * 1000
        queue = batch.concat(queue)
      } else {
        const again = batch.filter(b => !b._retried).map(b => ({ ...b, _retried: true }))
        queue = again.concat(queue)
      }
      trim()
    } finally {
      inflight = false
      if (queue.length >= maxBatch && now() >= pausedUntil) flush()
      else schedule()
    }
  }

  function trim() {
    if (queue.length <= maxQueue) return
    const keep = []
    let drop = queue.length - maxQueue
    for (const e of queue) {
      if (drop > 0 && e.event === 'IMPRESSION') { drop--; continue }
      keep.push(e)
    }
    queue = keep.slice(-maxQueue)
  }

  function push(e) {
    if (!e || !e.queryId || !e.contentId || !e.event) return false
    if (e.event === 'IMPRESSION') {
      const k = `${e.queryId}:${e.contentId}`
      if (seen.has(k)) return false
      seen.add(k)
    }
    queue.push({
      queryId: String(e.queryId), contentType: e.contentType === 'REEL' ? 'REEL' : 'POST', contentId: String(e.contentId),
      position: Math.max(0, Math.min(32000, Number(e.position) || 0)), event: e.event,
      ...(Number.isFinite(e.dwellMs) ? { dwellMs: Math.max(0, Math.round(e.dwellMs)) } : {}),
    })
    trim()
    if (queue.length >= maxBatch) flush(); else schedule()
    return true
  }

  return {
    push,
    flush,
    size: () => queue.length,
    pausedFor: () => Math.max(0, pausedUntil - now()),
    dispose() { if (timer != null) clearTimer(timer); timer = null; queue = [] },
  }
}

/* ---------------- recent searches ---------------- */

/** Merge the server's history with unsaved local terms: newest first, case/space-insensitive de-dup, capped. */
export function mergeRecent(server, local, max = 12) {
  const out = []
  const seen = new Set()
  for (const t of [...(local || []), ...(server || [])]) {
    const q = cleanQuery(typeof t === 'string' ? t : t?.query)
    const k = q.toLowerCase()
    if (!q || seen.has(k)) continue
    seen.add(k); out.push(q)
    if (out.length >= max) break
  }
  return out
}
