/* GENERATED — do not edit. Source: nibras-mobile/src/shared/i18n/core/citationRef.ts
   Regenerate with: npm run i18n:sync   (npm run i18n:check fails when this copy is stale) */
/* =========================================================
   Quran and Hadith citations — REFERENCE PARSING ONLY.

   A citation is a reference object, never pasted text. The text is shown from a dataset the owner approves
   (licensed, versioned, one checksum per entry); nothing in this app types, generates, translates or corrects it.
   Verse counts are INJECTED from that dataset — there is no table of them here, on purpose.

   Until the dataset is chosen (owner decision 16) only this parser exists; there is no citation UI.
   ========================================================= */
import { normalizeDigits } from './digits.js'

/**
 * Accepts "2:255", "2:255-257", "2:255–257", "٢:٢٥٥", "۲:۲۵۵", "2 : 255" and a bare surah ("112" = the whole surah).
 * A range stays inside one surah. `ayahCount` comes from the verified dataset.
 */
export function parseQuranRef(input        , ayahCount                                       )              {
  const s = normalizeDigits(String(input ?? '')).replace(/[\u2010-\u2015\u2212]/g, '-').replace(/[\s\u200E\u200F\u061C]+/g, '')
  const m = /^(\d{1,3})(?::(\d{1,3})(?:-(\d{1,3}))?)?$/.exec(s)
  if (!m) return { ok: false, error: 'format' }
  const surah = Number(m[1])
  if (surah < 1 || surah > 114) return { ok: false, error: 'surah_range' }
  const max = ayahCount(surah)
  if (max === undefined) return { ok: false, error: 'no_data' }
  if (m[2] === undefined) return { ok: true, value: { kind: 'quran', surah, from: 1, to: max } }
  const from = Number(m[2])
  const to = m[3] === undefined ? from : Number(m[3])
  if (from < 1 || to > max) return { ok: false, error: 'ayah_range' }
  if (to < from) return { ok: false, error: 'order' }
  return { ok: true, value: { kind: 'quran', surah, from, to } }
}

/** Always ASCII: this is the stored and transmitted form. Display converts digits and isolates it left-to-right. */
export function formatQuranRef(r          )         {
  return r.from === r.to ? `${r.surah}:${r.from}` : `${r.surah}:${r.from}-${r.to}`
}
