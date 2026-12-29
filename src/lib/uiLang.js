/* =========================================================
   The web's UI language — en · ar · ckb (Sorani) · kmr (Kurmanji).

   One preference (localStorage `ika_lang`, the key the media/video copy already read) drives:
     · <html lang dir> — ar and ckb are right-to-left, en and kmr left-to-right;
     · every per-language string module that follows the page (video/upload errors, chat copy, group system
       messages, search and tag pages, the friend lines in the feed unless the reader picked a separate language
       for those in Settings → Privacy → Activity sharing).
   Nothing saved (the default) keeps the app exactly as it was before this setting existed: an English,
   left-to-right page. `auto` (opt-in) means: the language on the reader's profile when signed in, else the browser's.
   English stays the fallback for every string that has no reviewed translation yet.

   Change events: `ika:ui-lang-changed` (and `ika:feed-lang-changed`, which the feed/search modules already listen to).
   ========================================================= */

import { matchLocale } from './i18n/core/locales.js'

export const UI_LANGS = [
  ['', 'English (default)'],
  ['auto', 'Match my profile or browser'],
  ['en', 'English'],
  ['ar', 'العربية'],
  ['ckb', 'کوردی (سۆرانی)'],
  ['kmr', 'Kurdî (Kurmancî)'],
]
const CODES = new Set(['en', 'ar', 'ckb', 'kmr'])
const RTL = new Set(['ar', 'ckb'])
export const PREF_KEY = 'ika_lang'
export const UI_LANG_EVENT = 'ika:ui-lang-changed'

let profileLang = null   // seeded from the signed-in user's profile language (EN | AR | KU)

/** Any language tag / profile code → one of the four codes (or null when unknown). */
export function toUiLang(tag) {
  const l = String(tag || '').trim().toLowerCase()
  if (!l) return null
  if (CODES.has(l)) return l
  if (l.startsWith('ar')) return 'ar'
  if (l === 'ku' || l.startsWith('ckb') || l === 'ku-arab' || l.startsWith('ku-iq') || l === 'krd' || l === 'so') return 'ckb'
  if (l.startsWith('kmr') || l === 'ku-latn' || l.startsWith('ku-tr')) return 'kmr'
  if (l.startsWith('en')) return 'en'
  return null
}

export const isRtlLang = (lang) => RTL.has(lang)

/** The saved choice: '' (nothing saved — the default), 'auto', or one of the four codes. */
export function getUiLangPref() {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(PREF_KEY) : null
    return v === 'auto' || (v && CODES.has(v)) ? v : ''
  } catch { return '' }
}

/** True once the reader has chosen anything (modules that used to follow the browser keep doing so until then). */
export const hasUiLangChoice = () => getUiLangPref() !== ''

/** A BROWSER language tag → one of the four codes, or null. Stricter than `toUiLang`, which also reads the account's
 *  codes: a browser that says only "ku" (or "ku-IQ") does not say WHICH Kurdish — it is Kurmanji as often as Sorani —
 *  so it matches nothing and the next language in the browser's list decides. Only the script settles it:
 *  `ku-Arab…` is Sorani, `ku-Latn…` is Kurmanji. Same rule as the mobile app (src/lib/i18n/core/locales.js). */
export function fromBrowserTag(tag) {
  const parts = String(tag || '').trim().toLowerCase().replace(/_/g, '-').split('-')
  if (parts[0] !== 'ku') return matchLocale(tag) ?? toUiLang(tag)
  if (parts.includes('arab')) return 'ckb'
  if (parts.includes('latn')) return 'kmr'
  return null
}

function browserLang() {
  try {
    const list = typeof navigator !== 'undefined' ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : []
    for (const t of list) { const c = fromBrowserTag(t); if (c) return c }
  } catch { /* no navigator */ }
  return 'en'
}

/** The effective UI language. */
export function uiLang() {
  const pref = getUiLangPref()
  if (pref === '') return 'en'
  if (pref !== 'auto') return pref
  return profileLang || browserLang()
}

/** The browser's language as one of the four codes (what the feed/search strings followed before this setting). */
export { browserLang }

/** Reflect the effective language on <html> (lang + dir). Safe to call repeatedly. */
export function applyUiLang() {
  if (typeof document === 'undefined') return
  const lang = uiLang()
  const el = document.documentElement
  if (el.lang !== lang) el.lang = lang
  const dir = isRtlLang(lang) ? 'rtl' : 'ltr'
  if (el.dir !== dir) el.dir = dir
  mirrorLangCookie(lang)
}

/* The server renderer (api/ssr.js, ssr/lang.js) writes <html lang dir> before any script runs, so it needs the choice on the request:
   the effective language is mirrored into a plain cookie (`ika_lang`, one year, this site only). Written only once the reader has a
   choice (or `auto`); with nothing saved the server follows Accept-Language, which is what `auto` means. No personal data: a language code. */
function mirrorLangCookie(lang) {
  try {
    if (typeof document === 'undefined') return
    if (getUiLangPref() === '') { if (document.cookie.includes(`${PREF_KEY}=`)) document.cookie = `${PREF_KEY}=; Path=/; Max-Age=0; SameSite=Lax`; return }   // choice cleared: the server follows Accept-Language again
    if (new RegExp(`(?:^|;\\s*)${PREF_KEY}=${lang}(?:;|$)`).test(document.cookie)) return
    document.cookie = `${PREF_KEY}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax${typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : ''}`
  } catch { /* cookies blocked: the server falls back to Accept-Language */ }
}

function announce() {
  applyUiLang()
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(UI_LANG_EVENT))
  window.dispatchEvent(new Event('ika:feed-lang-changed'))
}

/** Save the reader's choice ('' clears it back to the default English layout). */
export function setUiLangPref(v) {
  try {
    if (v === 'auto' || CODES.has(v)) localStorage.setItem(PREF_KEY, v)
    else localStorage.removeItem(PREF_KEY)
  } catch { /* private mode: still applies for this page */ }
  announce()
}

/** Seed `auto` from the signed-in reader's profile language (EN | AR | KU → en | ar | ckb). Null on sign-out. */
export function setProfileLanguage(code) {
  const next = code ? toUiLang(code) : null
  if (next === profileLang) return
  profileLang = next
  if (getUiLangPref() === 'auto') announce()
}

/** Subscribe to language changes (returns an unsubscribe). */
export function onUiLangChange(fn) {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(UI_LANG_EVENT, fn)
  window.addEventListener('storage', fn)
  return () => { window.removeEventListener(UI_LANG_EVENT, fn); window.removeEventListener('storage', fn) }
}
