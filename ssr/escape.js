/* =========================================================
   The ONE place text becomes safe for HTML (and for a JSON blob inside a <script>).

   Every string that comes from a user or from the API (caption, name, bio, tag, comment, URL) reaches the page through `esc` (text and
   attribute values alike) or `safeJson` (JSON-LD and the guest seed). Nothing else in ssr/ builds markup out of data.

     esc(v)       & < > " ' become entities; control characters (except tab, newline) are dropped; null/undefined → ''.
     safeJson(v)  JSON.stringify, then < > & U+2028 U+2029 become \uXXXX escapes, so no value can close the <script> element,
                  open a comment (<!--) or break a JavaScript string. The result is still valid JSON (and valid JavaScript).
     cleanText(v) a plain string with control, zero-width and direction-control characters turned into spaces, whitespace collapsed,
                  cut at `max` characters (by code point) with an ellipsis. For titles and descriptions.
   ========================================================= */

const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
// eslint-disable-next-line no-control-regex -- the control characters are exactly what is removed
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g

export function esc(v) {
  if (v === null || v === undefined) return ''
  return String(v).replace(CONTROL, '').replace(/[&<>"']/g, (c) => ENT[c])
}

const JSON_ESC = { '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029' }
export function safeJson(v) {
  const text = JSON.stringify(v)
  return (text === undefined ? 'null' : text).replace(/[<>&\u2028\u2029]/g, (c) => JSON_ESC[c])
}

// U+200C (ZWNJ) and U+200D (ZWJ) stay: they are letters' shaping in Persian, Kurdish and Arabic ("می‌گیرم"), not invisible noise.
// eslint-disable-next-line no-control-regex -- see above
const SPACEY = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]+/g
export function cleanText(v, max = 0) {
  const t = String(v ?? '').replace(SPACEY, ' ').replace(/\s+/g, ' ').trim()
  if (!max) return t
  const chars = Array.from(t)
  return chars.length <= max ? t : chars.slice(0, Math.max(1, max - 1)).join('').trimEnd() + '…'
}
