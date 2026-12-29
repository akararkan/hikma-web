/* Owner copy for guest mode (docs/guest/BRIEF.md 5.2): the two switches in Settings > Privacy and the one-time notice card.
   English only for now (owner, 2026-12-26): no ar / ckb / kmr drafts. Same pattern as guestStrings.js: a key that does not exist
   answers '' and never the raw key. tests/ownerGuest.test.js proves that every key used by the two components exists and that no
   sentence holds an id or a raw key. */
import React from 'react'
import { uiLang, UI_LANG_EVENT } from './uiLang.js'

export const OWNER_GUEST_STRINGS = {
  en: {
    /* Settings > Privacy */
    'card.title': 'People who are not signed in',
    'card.sub': 'Choose whether your public profile and posts can be seen without an account.',
    'guest.title': "Show my profile and posts to people who aren't signed in",
    'guest.desc': 'Anyone with a link can open your public profile and posts, and your posts can appear in Popular.',
    'search.title': 'Let search engines show my profile and posts',
    'search.desc': 'Search engines such as Google can list your public profile and posts.',
    'search.needsGuest': 'Turn on the first switch to use this one.',
    'private.note': "Private accounts are never shown to people who aren't signed in",
    'timing': 'Takes effect within a minute',
    'loadError': 'Could not load these settings',
    'saveError': 'Could not save. Your choice was put back.',

    /* the one-time notice (BRIEF 5.2) */
    'notice.label': 'A change to who can see your profile',
    'notice.text': "People who aren't signed in can now see your public profile and posts. Change this in Settings.",
    'notice.open': 'Open settings',
    'notice.gotIt': 'Got it',
  },
}

export const ownerGuestKeysOf = () => Object.keys(OWNER_GUEST_STRINGS.en)

export function ownerGuestText(key, vars, lang = 'en') {
  let s = OWNER_GUEST_STRINGS[lang]?.[key] ?? OWNER_GUEST_STRINGS.en[key]
  if (typeof s !== 'string') return ''
  if (vars) for (const k of Object.keys(vars)) s = s.replaceAll(`{${k}}`, String(vars[k]))
  return s
}

export function useOwnerGuestText() {
  const [lang, setLang] = React.useState(uiLang)
  React.useEffect(() => {
    const h = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, h)
    return () => window.removeEventListener(UI_LANG_EVENT, h)
  }, [])
  return { t: React.useCallback((k, v) => ownerGuestText(k, v, lang), [lang]), lang }
}
