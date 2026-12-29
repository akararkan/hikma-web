/* =========================================================
   feedText — the words of the social-context line.

   The server never sends sentences, only a KEY and its parameters
   ("social.liked.many" + {a, b, count}); this turns them into text in the
   reader's language. English is built in so the first frame never waits for
   the network; the catalogue for the reader's language (GET /feed/i18n)
   replaces it as soon as it lands. Arabic, Sorani and Kurmanji carry the
   product team's DRAFT strings — the server flags them as pending native
   review, and any key without a reviewed translation falls back to English
   rather than to a guess.

   Language: the web has no UI-language setting yet (the app's own text is
   English), so the FRIEND LINES follow, in order: the reader's explicit pick
   (Settings → Privacy → Activity sharing), then the browser language.
   ========================================================= */
import React from 'react'
import { api } from '../api/index.js'
import { uiLang, hasUiLangChoice, browserLang } from './uiLang.js'

export const FEED_LANGS = [
  ['auto', 'Same as the app language (else the browser’s)'],
  ['en', 'English'],
  ['ar', 'العربية'],
  ['ckb', 'کوردی (سۆرانی)'],
  ['kmr', 'Kurdî (Kurmancî)'],
]

const PREF_KEY = 'ika:feed-lang'
const PREF_EVENT = 'ika:feed-lang-changed'

const VERBS = [
  ['liked', 'liked this', 'liked this reel'],
  ['reacted', 'reacted to this', 'reacted to this reel'],
  ['commented', 'commented on this', 'commented on this reel'],
  ['replied', 'replied to a comment', 'replied on this reel'],
  ['shared', 'shared this', 'shared this reel'],
  ['answered', 'answered this question', 'answered on this'],
]

const EN = {}
for (const [k, tail, reelTail] of VERBS) {
  for (const [prefix, t] of [['social.', tail], ['social.reel.', reelTail]]) {
    EN[`${prefix}${k}.one`] = `{name} ${t}`
    EN[`${prefix}${k}.two`] = `{a} and {b} ${t}`
    EN[`${prefix}${k}.many`] = `{a}, {b} and {count} others you follow ${t}`
  }
}
Object.assign(EN, {
  'why.friend_liked': '{name} (who you follow) liked this.',
  'why.friend_reacted': '{name} (who you follow) reacted to this.',
  'why.friend_commented': '{name} (who you follow) commented on this.',
  'why.friend_replied': '{name} (who you follow) replied in this thread.',
  'why.friend_shared': '{name} (who you follow) shared this.',
  'why.friend_answered': '{name} (who you follow) answered this question.',
  'why.friend_reel_activity': '{name} (who you follow) engaged with this reel.',
  'why.topic_match': "You've been reading about this topic.",
  'why.followed_author': 'You follow the author.',
  'why.trending': 'Popular among people reading about this.',
  'why.new_content': "A new post we're showing a few people to see if it's useful.",
  'why.recommended': 'Suggested for you based on what you read.',
  // the controls offered next to an explanation
  'why.control.show_fewer': 'Show fewer posts like this',
  'why.control.mute_topic': 'Not interested in this topic',
  'why.control.mute_friend_activity': "Mute this friend's activity",
  'why.control.manage_preferences': 'Manage what friends can see about me',
})

const catalogs = { en: EN }
const loading = {}
const listeners = new Set()

export function getFeedLangPref() {
  try { return localStorage.getItem(PREF_KEY) || 'auto' } catch { return 'auto' }
}
export function setFeedLangPref(v) {
  try { if (!v || v === 'auto') localStorage.removeItem(PREF_KEY); else localStorage.setItem(PREF_KEY, v) } catch { /* private mode */ }
  window.dispatchEvent(new Event(PREF_EVENT))
}
export function feedLang() {
  const pref = getFeedLangPref()
  if (pref !== 'auto') return pref
  return hasUiLangChoice() ? uiLang() : browserLang()     // before an app-language choice: the browser, as always
}

/** Fetch the catalogue once per language; failures keep English. */
export function ensureFeedStrings(lang) {
  if (lang === 'en' || catalogs[lang] || loading[lang]) return
  loading[lang] = api.feed.i18n(lang)
    .then(res => {
      if (res?.strings) catalogs[lang] = { ...EN, ...res.strings }
      listeners.forEach(fn => fn())
    })
    .catch(() => { /* English stays */ })
}

/** Fill `{name}` placeholders. A missing parameter leaves nothing dangling. */
function fill(tpl, params) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (params[k] == null ? '' : String(params[k]))).replace(/\s{2,}/g, ' ').trim()
}

export function textFor(key, params = {}, lang = 'en') {
  const tpl = catalogs[lang]?.[key] ?? EN[key]
  return tpl ? fill(tpl, params) : ''
}

export function headlineText(h, lang = 'en') {
  return h ? textFor(h.key, h.params || {}, lang) : ''
}

/** Current reader language; re-renders on pick change and when the catalogue lands. */
function useLang() {
  const [lang, setLang] = React.useState(feedLang)
  const [, bump] = React.useReducer(n => n + 1, 0)
  React.useEffect(() => {
    const onPref = () => setLang(feedLang())
    window.addEventListener(PREF_EVENT, onPref)
    listeners.add(bump)
    return () => { window.removeEventListener(PREF_EVENT, onPref); listeners.delete(bump) }
  }, [])
  React.useEffect(() => { ensureFeedStrings(lang) }, [lang])
  return lang
}

/** `(headline) => text` in the reader's language. */
export function useHeadline() {
  const lang = useLang()
  return React.useCallback((h) => headlineText(h, lang), [lang])
}

/** `(key, params) => text` — explanation keys that carry their own params. */
export function useFeedText() {
  const lang = useLang()
  return React.useCallback((key, params) => textFor(key, params || {}, lang), [lang])
}
