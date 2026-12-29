/* =========================================================
   Digit style — Western (0–9) or Arabic-Indic (٠–٩), a user-visible setting.

   Stored next to the UI language (localStorage `ika_digits`). The default is Western digits in every language — the
   page looked like that before the setting existed, and it is the safe choice for counts and handles. Intl formatters
   take the result as `numberingSystem`; a locale whose data lacks the requested system simply falls back to `latn`.
   ========================================================= */

export const DIGITS_KEY = 'ika_digits'
export const DIGITS_EVENT = 'ika:digits-changed'
export const DIGIT_OPTIONS = [
  ['latn', 'Western (0 1 2 3)'],
  ['arab', 'Arabic-Indic (٠ ١ ٢ ٣)'],
]

/** 'latn' | 'arab'. */
export function getDigitsPref() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(DIGITS_KEY) : null
    return v === 'arab' ? 'arab' : 'latn'
  } catch { return 'latn' }
}

export function setDigitsPref(v) {
  try { localStorage.setItem(DIGITS_KEY, v === 'arab' ? 'arab' : 'latn') } catch { /* private mode */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(DIGITS_EVENT))
}
