/* =========================================================
   Creator names on the reels viewer — sanitising, grapheme-safe truncation, bidi isolation (spec §3.2).

   · @handle: the stable account name. Rendered as ONE isolated left-to-right run (the JSX uses <bdi dir="ltr">; plain
     strings such as aria-labels use LRI…PDI) so the "@" never jumps to the wrong side on a right-to-left page.
   · Display name: its own auto-direction isolate (FSI…PDI / <bdi>), first strong letter decides.
   · Sanitised on render (the server sanitises on save): control characters, hidden direction overrides/isolates
     (U+202A–U+202E, U+2066–U+2069) and marks (LRM/RLM/ALM), zero-width tricks and invisible fillers are removed —
     EXCEPT the zero-width non-joiner Persian and Kurdish writing needs, and a zero-width joiner that sits between two
     emoji (it is what makes 👩‍💻 one picture). Runs of spaces collapse; a name of only invisible characters is empty.
   · A check mark in a name never looks like a badge: ✓ ✔ ☑ ✅ 🗸 🗹 (and their emoji forms) are stripped. The badge
     comes from the server's `verified` flag only.
   · Length is counted in GRAPHEMES (what a person sees as one character), never in code units, so a Kurdish letter
     with its mark or a flag emoji is never cut in half.
   ========================================================= */

/* Character classes are built from code points: invisible characters typed literally into a source file are exactly
   the kind of hidden text this module exists to remove, so none appear here. */
const cp = (...codes) => String.fromCodePoint(...codes)
const rng = (a, b) => cp(a) + '-' + cp(b)
const cls = (body, flags) => new RegExp('[' + body + ']', flags)

// C0 controls except tab/newline/carriage return (collapsed later), DEL and C1 controls
const CONTROL = cls(rng(0x00, 0x08) + cp(0x0B, 0x0C) + rng(0x0E, 0x1F) + rng(0x7F, 0x9F), 'g')
// embeddings/overrides (LRE RLE PDF LRO RLO), isolates (LRI RLI FSI PDI), LRM, RLM, ALM
const BIDI = cls(rng(0x202A, 0x202E) + rng(0x2066, 0x2069) + cp(0x200E, 0x200F, 0x061C), 'g')
// zero-width space, word joiner and invisible operators, BOM, Mongolian vowel separator, soft hyphen, CGJ,
// Hangul fillers, halfwidth filler, braille blank
const INVISIBLE = cls(cp(0x200B) + rng(0x2060, 0x2064) + cp(0xFEFF, 0x180E, 0x00AD, 0x034F, 0x115F, 0x1160, 0x3164, 0xFFA0, 0x2800), 'g')
const ZWJ = cp(0x200D)
const ZWNJ = cp(0x200C)
// a ZWJ that is NOT between emoji → removed (inside an emoji sequence it is what makes one picture)
const LONE_ZWJ = new RegExp('(?<![\\p{Extended_Pictographic}\\p{Emoji_Modifier}' + cp(0xFE0F) + '])' + ZWJ + '|' + ZWJ + '(?!\\p{Extended_Pictographic})', 'gu')
// check-mark glyphs that could pass for a verified badge (✓ ✔ ☑ ✅ 🗸 🗹 🗳 ⮽), with an optional variation selector
const BADGE_LIKE = new RegExp('[' + cp(0x2713, 0x2714, 0x2611, 0x2705, 0x1F5F8, 0x1F5F9, 0x2BBD, 0x1F5F3) + '][' + cp(0xFE0E, 0xFE0F) + ']?', 'gu')
const SPACES = new RegExp('[\\s' + cp(0x00A0, 0x1680) + rng(0x2000, 0x200A) + cp(0x2028, 0x2029, 0x202F, 0x205F, 0x3000) + ']+', 'g')
const VISIBLE = new RegExp('[^\\s' + ZWNJ + ZWJ + '\\p{M}]', 'u')

const LRI = cp(0x2066)
const FSI = cp(0x2068)
const PDI = cp(0x2069)

/** Render-time sanitiser for display names and other free text shown beside a name. */
export function sanitizeName(input) {
  if (input == null) return ''
  let s = String(input).normalize('NFC')
  s = s.replace(CONTROL, '').replace(BIDI, '').replace(INVISIBLE, '').replace(LONE_ZWJ, '')
  s = s.replace(SPACES, ' ').trim()
  return VISIBLE.test(s) ? s : ''
}

/** A display name with badge look-alikes removed (spaces re-collapsed afterwards). */
export function displayNameOf(input, maxGraphemes = 30) {
  const s = sanitizeName(sanitizeName(input).replace(BADGE_LIKE, ''))
  return truncateGraphemes(s, maxGraphemes)
}

let segmenter = null
function graphemes(s) {
  if (!s) return []
  try {
    if (!segmenter && typeof Intl !== 'undefined' && Intl.Segmenter) segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    if (segmenter) return Array.from(segmenter.segment(s), x => x.segment)
  } catch { /* fall through */ }
  // Fallback: a base code point with its combining marks (and joined emoji) stays together.
  return s.match(new RegExp('\\P{M}\\p{M}*(?:' + ZWJ + '\\P{M}\\p{M}*)*', 'gu')) || []
}

export const graphemeLength = (s) => graphemes(String(s ?? '')).length

/** Cut to `max` graphemes, adding an ellipsis when something was cut. Never splits a grapheme. */
export function truncateGraphemes(s, max, ellipsis = '…') {
  const str = String(s ?? '')
  if (!Number.isFinite(max) || max <= 0) return ''
  const g = graphemes(str)
  if (g.length <= max) return str
  return g.slice(0, Math.max(0, max - 1)).join('').trimEnd() + ellipsis
}

/** The handle as displayed: no leading @, only the characters handles may hold (Latin letters, digits, dot, underscore). */
export function cleanHandle(h) {
  return String(h ?? '').replace(BIDI, '').replace(CONTROL, '').replace(/^@+/, '').replace(/[^A-Za-z0-9._]/g, '')
}

/** Matching key for a handle (case-insensitive). */
export const handleKey = (h) => cleanHandle(h).toLowerCase()

/** "@handle" as ONE left-to-right isolate, for plain strings (aria-labels, titles, clipboard text in RTL UIs). */
export function isolateHandle(h) {
  const c = cleanHandle(h)
  return c ? LRI + '@' + c + PDI : ''
}

/** Any free text as a first-strong (auto-direction) isolate. */
export const isolateAuto = (s) => (s ? FSI + s + PDI : '')

/** Strip the isolate controls again (e.g. before comparing in tests or copying a plain handle). */
export const stripIsolates = (s) => String(s ?? '').replace(cls(rng(0x2066, 0x2069), 'g'), '')
