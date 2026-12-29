/* GENERATED — do not edit. Source: nibras-mobile/src/shared/i18n/core/searchFold.ts
   Regenerate with: npm run i18n:sync   (npm run i18n:check fails when this copy is stale) */
/* =========================================================
   Search folding for matching and highlighting ON THE DEVICE (filtering a list that is already loaded, typeahead
   over local data). Search results from the server arrive with their own highlight ranges and do not use this.

   The rules are the SERVER'S (nibras-backend … search/text/TextNormalizer.java), because a query that finds a
   post on the server must find the same words in a local list:

     strict  format characters (ZWNJ, ZWJ, bidi marks, soft hyphen), tatweel, Arabic vowel marks and Quran
             annotation marks removed · alef forms أ إ آ ٱ → ا · ك → ک · ي ى → ی · every digit family → 0-9 ·
             lower case · apostrophes dropped (don't → dont).
             Sorani letters, ة and Latin accents STAY distinct.
     loose   strict, plus what an Arabic or plain Latin keyboard types instead:
             ڕ → ر · ڵ → ل · ێ → ی · ۆ → و · ە ھ ة → ه · ڤ → ف · Latin accents dropped (Çiya → ciya) · ı → i.

   This differs from the sample in the localization brief in two places (the brief folds ة and Latin accents at
   the strict level); the server is the contract, so the server wins. Loose is the level for a search box; an exact
   or strict match is ranked first by the caller.

   Highlight ranges point into the ORIGINAL text (marks and ZWNJ included): `foldWithMap` keeps, for every folded
   UTF-16 unit, the original range it came from. Pure; no \p{Script=…} (see bidi.ts).
   ========================================================= */

const FORMAT = /\p{Cf}/u
const MARK = /\p{M}/u
const APOSTROPHE = /['\u2019\u02BC\u02BB]/

function isArabicStrip(c        )          {
  return c === 0x0640 // tatweel
    || (c >= 0x064b && c <= 0x065f) // harakat, hamza marks
    || c === 0x0670 // superscript alef
    || (c >= 0x06d6 && c <= 0x06dc) // Quran annotation signs
    || (c >= 0x06df && c <= 0x06e4)
    || c === 0x06e7 || c === 0x06e8
    || (c >= 0x06ea && c <= 0x06ed)
}

const STRICT = new Map                ([
  ['\u0623', '\u0627'], ['\u0625', '\u0627'], ['\u0622', '\u0627'], ['\u0671', '\u0627'], // alef forms → ا
  ['\u0643', '\u06A9'], // ك → ک
  ['\u064A', '\u06CC'], ['\u0649', '\u06CC'], // ي ى → ی
])

const LOOSE = new Map                ([
  ['\u0131', 'i'], // dotless ı
  ['\u0695', '\u0631'], // ڕ → ر
  ['\u06B5', '\u0644'], // ڵ → ل
  ['\u06CE', '\u06CC'], // ێ → ی
  ['\u06C6', '\u0648'], // ۆ → و
  ['\u06D5', '\u0647'], // ە → ه
  ['\u06BE', '\u0647'], // ھ → ه
  ['\u0629', '\u0647'], // ة → ه
  ['\u06A4', '\u0641'], // ڤ → ف
  ['\u064A', '\u06CC'], ['\u0649', '\u06CC'], // arrive from the decomposition of ئ
  ['\u0643', '\u06A9'],
])

function digitToAscii(ch        )         {
  const n = ch.codePointAt(0)
  if (n >= 0x0660 && n <= 0x0669) return String(n - 0x0660)
  if (n >= 0x06f0 && n <= 0x06f9) return String(n - 0x06f0)
  return ch
}

function strictChar(ch        )         {
  let out = ''
  for (const c of ch.normalize('NFKC')) {
    if (FORMAT.test(c) || isArabicStrip(c.codePointAt(0)          ) || APOSTROPHE.test(c)) continue
    const d = digitToAscii(c).toLowerCase()
    for (const x of d) out += STRICT.get(x) ?? x
  }
  return out
}

/** One original character (code point) → its folded form; may be empty (a mark) or longer (a ligature). */
export function foldChar(ch        , level            = 'loose')         {
  const strict = strictChar(ch)
  if (level === 'strict') return strict
  let out = ''
  for (const c of strict.normalize('NFD')) {
    if (MARK.test(c)) continue
    out += LOOSE.get(c) ?? c
  }
  return out
}

export function foldWithMap(input        , level            = 'loose')         {
  let text = ''
  const starts           = []
  const ends           = []
  let i = 0
  for (const ch of String(input ?? '')) {
    const start = i
    i += ch.length
    const folded = foldChar(ch, level)
    for (let k = 0; k < folded.length; k += 1) {
      starts.push(start)
      ends.push(i)
    }
    text += folded
  }
  return { text, starts, ends }
}

export function fold(input        , level            = 'loose')         {
  return foldWithMap(input, level).text
}

/**
 * Ranges in the ORIGINAL text to highlight. Every word of the query must be found or nothing is returned.
 * Trailing marks (vowel signs, ZWNJ) stay inside a highlight; overlapping ranges are merged; a range never splits
 * a surrogate pair, because it is built from whole code points.
 */
export function findHighlights(text        , query        , level            = 'loose')          {
  const words = fold(query, level).split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const src = String(text ?? '')
  const f = foldWithMap(src, level)
  const found          = []
  for (const w of words) {
    let from = 0
    let hit = false
    for (;;) {
      const at = f.text.indexOf(w, from)
      if (at === -1) break
      hit = true
      let end = f.ends[at + w.length - 1]
      for (const ch of src.slice(end)) {
        if (foldChar(ch, level) !== '') break
        end += ch.length
      }
      found.push({ start: f.starts[at], end })
      from = at + w.length
    }
    if (!hit) return []
  }
  found.sort((a, b) => a.start - b.start || a.end - b.end)
  const merged          = []
  for (const r of found) {
    const last = merged[merged.length - 1]
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end)
    else merged.push({ ...r })
  }
  return merged
}

/** True when every word of the query occurs in the text at this level. */
export function matches(text        , query        , level            = 'loose')          {
  const words = fold(query, level).split(/\s+/).filter(Boolean)
  if (words.length === 0) return false
  const hay = fold(text, level)
  return words.every((w) => hay.includes(w))
}

/** 0 = no match · 1 = loose only · 2 = strict · 3 = exact substring. Higher sorts first (owner decision 17). */
export function matchRank(text        , query        )                {
  const q = String(query ?? '').trim()
  if (!q) return 0
  if (String(text ?? '').includes(q)) return 3
  if (matches(text, q, 'strict')) return 2
  return matches(text, q, 'loose') ? 1 : 0
}

/**
 * A window of the original text around the first highlight, for a long text in a one- or two-line row.
 * The cut is on a code-point boundary and never inside the match; `offset` shifts the ranges into the snippet.
 */
export function snippetAround(text        , ranges                  , radius = 40)                                                                               {
  const src = String(text ?? '')
  const first = ranges[0]
  if (!first) return { text: src, offset: 0, clippedStart: false, clippedEnd: false }
  const cps = Array.from(src)
  let unit = 0
  const startsAt           = []
  for (const cp of cps) { startsAt.push(unit); unit += cp.length }
  const idxOf = (u        )         => { let i = startsAt.length - 1; while (i > 0 && startsAt[i] > u) i -= 1; return i }
  let a = Math.max(0, idxOf(first.start) - radius)
  let b = Math.min(cps.length, idxOf(Math.max(first.start, first.end - 1)) + 1 + radius)
  /* never start or end on a combining mark that belongs to the character before the cut */
  while (a > 0 && MARK.test(cps[a])) a -= 1
  while (b < cps.length && MARK.test(cps[b])) b += 1
  return { text: cps.slice(a, b).join(''), offset: startsAt[a] ?? 0, clippedStart: a > 0, clippedEnd: b < cps.length }
}
