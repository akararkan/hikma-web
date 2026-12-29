/* Web update-prompt copy (docs/update/BRIEF.md 4.9). English only for now (owner, 2026-12-26): no ar / ckb / kmr drafts.
   The keys are the brief's own (`update.webToast` …). A key that does not exist answers '' and never the raw key.
   tests/updateWeb.test.js proves the five keys, their exact words, and that no key is empty. */
import React from 'react'
import { uiLang, UI_LANG_EVENT } from './uiLang.js'

export const UPDATE_STRINGS = {
  en: {
    'update.webToast': 'A new version of Nibras is ready',
    'update.webRefresh': 'Refresh',
    'update.later': 'Later',
    'update.webForce': 'Please refresh to keep using Nibras.',
    'update.webSaved': 'Your draft is saved.',
  },
}

export const updateKeysOf = () => Object.keys(UPDATE_STRINGS.en)

export function updateText(key, vars, lang = 'en') {
  let s = UPDATE_STRINGS[lang]?.[key] ?? UPDATE_STRINGS.en[key]
  if (typeof s !== 'string') return ''
  if (vars) for (const k of Object.keys(vars)) s = s.replaceAll(`{${k}}`, String(vars[k]))
  return s
}

export function useUpdateText() {
  const [lang, setLang] = React.useState(uiLang)
  React.useEffect(() => {
    const h = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, h)
    return () => window.removeEventListener(UI_LANG_EVENT, h)
  }, [])
  return { t: React.useCallback((k, v) => updateText(k, v, lang), [lang]), lang }
}
