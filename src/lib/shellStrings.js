/* App shell copy (sidebar, bottom tabs, command menu, shortcuts). English only for now (owner, 2026-12-26):
   a language without a key falls back to English, never to the raw key. */
import React from 'react'
import { uiLang, UI_LANG_EVENT } from './uiLang.js'

export const SHELL_STRINGS = {
  en: {
    home: 'Home', explore: 'Explore', people: 'People', reels: 'Reels', qna: 'Q&A', research: 'Research',
    notifications: 'Notifications', messages: 'Messages', chats: 'Chats', profile: 'Profile', you: 'You', settings: 'Settings',
    saved: 'Saved', activity: 'Your activity', create: 'Create', search: 'Search', searchHint: 'Search Nibras',
    signOut: 'Sign out', account: 'Account', mainNav: 'Main', skip: 'Skip to content',
    unreadSuffix: '{n} unread', searchAdmin: 'Search admin', moderation: 'Moderation',
    cmdPlaceholder: 'Search posts, research, people…', cmdGo: 'Go to', cmdSearchFor: 'Search for “{q}”', cmdEmpty: 'Type to search, or pick a page.',
    cmdActions: 'Actions', cmdNewPost: 'Create something new', cmdShortcuts: 'Keyboard shortcuts',
    keysTitle: 'Keyboard shortcuts', keysSub: 'Work the whole app without the mouse.',
    kSearch: 'Open search', kSlash: 'Open search', kNext: 'Next post', kPrev: 'Previous post', kOpen: 'Open the focused post',
    kHome: 'Go to Home', kExplore: 'Go to Explore', kChat: 'Go to Messages', kNotif: 'Go to Notifications', kNew: 'Create', kHelp: 'Show this list', kClose: 'Close a dialog or menu',
  },
}

export function shellText(key, vars, lang = uiLang()) {
  let s = SHELL_STRINGS[lang]?.[key] ?? SHELL_STRINGS.en[key] ?? key
  if (vars) for (const k of Object.keys(vars)) s = s.replaceAll(`{${k}}`, String(vars[k]))
  return s
}

export function useShellText() {
  const [lang, setLang] = React.useState(uiLang)
  React.useEffect(() => {
    const h = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, h)
    return () => window.removeEventListener(UI_LANG_EVENT, h)
  }, [])
  return { t: React.useCallback((k, v) => shellText(k, v, lang), [lang]), lang }
}
