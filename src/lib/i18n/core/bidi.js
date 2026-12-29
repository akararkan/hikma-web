/* GENERATED — do not edit. Source: nibras-mobile/src/shared/i18n/core/bidi.ts
   Regenerate with: npm run i18n:sync   (npm run i18n:check fails when this copy is stale) */
/* =========================================================
   Bidirectional text. Pure functions, no platform code.

   · Isolates (FSI, LRI, PDI) are added WHEN RENDERING. They are never saved in the database, the search index,
     the clipboard or the logs — `stripIsolates` is for the way out.
   · Override characters (U+202A–U+202E) are removed from everything a person typed, before saving and again
     before display: they can reverse the text after them and so fake what a link or a name says.
   · `interpolate` fills every placeholder that holds a name, tag, link or other user text.

   No `\p{Script=…}` here: the app's Hermes builds are only known to support general-category escapes (\p{L}, \p{M}),
   which the rest of the app already uses. Scripts are code-point ranges.
   ========================================================= */

export const FSI = '\u2068' // first-strong isolate
export const LRI = '\u2066' // left-to-right isolate
export const RLI = '\u2067' // right-to-left isolate
export const PDI = '\u2069' // pop directional isolate

const OVERRIDES = /[\u202A-\u202E]/g
const ISOLATES = /[\u2066-\u2069]/g
/* Hebrew, Arabic, Syriac, Arabic Supplement, Thaana, NKo, Arabic Extended-A/B, and the presentation forms. */
const STRONG_RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/
const LETTER = /\p{L}/u

export function stripBidiOverrides(text        )         {
  return String(text ?? '').replace(OVERRIDES, '')
}

/** For copy, share, search, drafts and logs: the text without the render-time isolates. */
export function stripIsolates(text        )         {
  return String(text ?? '').replace(ISOLATES, '')
}

/** What a person typed or pasted, made safe to keep: no overrides, and no run of zero-width characters longer than one. */
export function sanitizeTyped(text        )         {
  return stripBidiOverrides(text).replace(/([\u200B-\u200D\u2060\uFEFF])[\u200B-\u200D\u2060\uFEFF]+/g, '$1')
}

/** Direction of the first strong letter. Digits, punctuation, emoji and isolated runs are skipped. */
export function firstStrongDirection(text        , fallback            = 'ltr')            {
  let depth = 0
  for (const ch of String(text ?? '')) {
    if (ch === FSI || ch === LRI || ch === RLI) depth += 1
    else if (ch === PDI) depth = Math.max(0, depth - 1)
    else if (depth === 0) {
      if (STRONG_RTL.test(ch)) return 'rtl'
      if (LETTER.test(ch)) return 'ltr'
    }
  }
  return fallback
}

/** One direction per paragraph. An empty line keeps the direction of the line before it. */
export function paragraphDirections(text        , fallback            = 'ltr')                                     {
  let prev = fallback
  return String(text ?? '').split('\n').map((line) => {
    const dir = line.trim() === '' ? prev : firstStrongDirection(line, prev)
    prev = dir
    return { text: line, dir }
  })
}

/** Wrap inserted user text (names, tags) so its direction cannot disturb the translated sentence around it. */
export function isolate(text        )         {
  return FSI + stripBidiOverrides(text) + PDI
}

/** URLs, e-mail addresses, handles and phone numbers are always left-to-right. */
export function isolateLtr(text        )         {
  return LRI + stripBidiOverrides(text) + PDI
}

/**
 * Fills `{{name}}` placeholders. Strings are isolated, numbers are not; `ltrKeys` names the placeholders that hold a
 * link, handle or address. Unknown placeholders stay as written, so a typo shows up instead of vanishing.
 */
export function interpolate(template        , values                                 , ltrKeys                    = [])         {
  return String(template ?? '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (whole, name        ) => {
    if (!Object.prototype.hasOwnProperty.call(values, name)) return whole
    const v = values[name]
    if (typeof v === 'number') return String(v)
    return ltrKeys.includes(name) ? isolateLtr(v) : isolate(v)
  })
}
