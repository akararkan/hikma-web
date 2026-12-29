/* =========================================================
   Reel caption — "See more".

   The feed shows two lines of caption; anything longer opens a glass panel with the FULL text (components/reels/
   ReelCaptionGlass.jsx). This module decides WHEN "See more" appears and splits the caption into blocks so each one gets
   its own `dir="auto"` (an Arabic paragraph, an English one and a mixed one can sit in the same caption and each reads
   in its own direction).

   Pure functions, unit-tested (tests/reelCaption.test.js).
   ========================================================= */

/** How many characters / lines the collapsed two-line view comfortably shows. Wider glyph runs wrap earlier. */
export const COLLAPSED_CHARS = 90
export const COLLAPSED_LINES = 2

/** Number of hard lines (a blank line counts: it is vertical space the collapsed view hides). */
const lineCount = (text) => String(text || '').split(/\r?\n/).length

/**
 * True when the caption is longer than the collapsed view can show. `measured` (optional) is what the browser
 * reports for the real rendered text — `{ scrollHeight, clientHeight }` of the clamped paragraph — and wins over the
 * character heuristic, because a narrow phone wraps a 70-character caption onto three lines.
 */
export function needsSeeMore(caption, measured) {
  const text = String(caption ?? '').trim()
  if (!text) return false
  if (measured && Number.isFinite(measured.scrollHeight) && Number.isFinite(measured.clientHeight) && measured.clientHeight > 0) {
    if (measured.scrollHeight > measured.clientHeight + 1) return true
  }
  return text.length > COLLAPSED_CHARS || lineCount(text) > COLLAPSED_LINES
}

/**
 * The caption as blocks: one per non-empty line, blank lines kept as spacers so the author's paragraph breaks survive.
 * @returns {Array<{ text: string, blank: boolean }>}
 */
export function captionBlocks(caption) {
  const lines = String(caption ?? '').replace(/\r\n?/g, '\n').split('\n')
  // trim leading/trailing blank lines; collapse runs of blanks to one spacer
  const out = []
  for (const raw of lines) {
    const t = raw.replace(/\s+$/g, '')
    if (!t.trim()) { if (out.length && !out[out.length - 1].blank) out.push({ text: '', blank: true }); continue }
    out.push({ text: t, blank: false })
  }
  while (out.length && out[out.length - 1].blank) out.pop()
  return out
}

/** The caption's own first strong direction — 'rtl' | 'ltr' | 'auto' (used for the collapsed clamp). */
export function captionDir(text) {
  const m = /\p{L}/u.exec(String(text || ''))
  if (!m) return 'auto'
  // Arabic, Hebrew, Syriac and Thaana letters read right-to-left (Script properties: no hand-typed code-point ranges).
  return /\p{Script=Arabic}|\p{Script=Hebrew}|\p{Script=Syriac}|\p{Script=Thaana}/u.test(m[0]) ? 'rtl' : 'ltr'
}
