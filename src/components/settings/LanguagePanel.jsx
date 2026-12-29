/* =========================================================
   Settings — Language (the web's UI language).

   English (the default — unchanged layout) · en · ar · ckb · kmr, or "match my profile or browser". The choice is
   stored on this device (lib/uiLang.js) and applied at once: <html lang dir> flips to right-to-left for Arabic and
   Sorani, and every translated string follows — video and upload errors, chat copy and group system messages,
   search and tag pages, and the friend lines in the feed (unless a separate language was picked for those under
   Privacy → Activity sharing).

   Honest copy: most of the interface is still English, and every Arabic/Kurdish line is a draft awaiting native
   review — the card says so, so nobody hunts for a translation that does not exist yet.
   ========================================================= */
import React from 'react'
import { SetCard, ControlRow, Pick } from './shared.jsx'
import { UI_LANGS, getUiLangPref, setUiLangPref, uiLang, onUiLangChange } from '../../lib/uiLang.js'
import { DIGIT_OPTIONS, getDigitsPref, setDigitsPref } from '../../lib/digits.js'

const NAME = Object.fromEntries(UI_LANGS)

export function LanguagePanel() {
  const [pref, setPref] = React.useState(getUiLangPref)
  const [effective, setEffective] = React.useState(uiLang)
  React.useEffect(() => onUiLangChange(() => { setPref(getUiLangPref()); setEffective(uiLang()) }), [])

  const pick = (v) => { setPref(v); setUiLangPref(v); setEffective(uiLang()) }
  /* Digit style for counts and dates (the reels viewer first): Western or Arabic-Indic, whatever the language. */
  const [digits, setDigits] = React.useState(getDigitsPref)
  const pickDigits = (v) => { setDigits(v); setDigitsPref(v) }

  return (
    <SetCard id="language" icon="globe" title="Language"
      sub="Arabic and Kurdish switch the layout to right-to-left. Parts of the interface are still English, and every Arabic and Kurdish line is a draft awaiting native review.">
      <ControlRow title="App language"
        desc={pref === '' ? 'English, left to right — the app as it has always been.'
          : pref === 'auto' ? `Following your profile's language, else your browser's — currently ${NAME[effective] || 'English'}.`
          : 'Saved on this device.'}>
        <Pick ariaLabel="App language" value={pref} onChange={pick}
          options={UI_LANGS.map(([v, label]) => [v, label, v === 'auto' || v === '' ? undefined : v])}/>
      </ControlRow>
      <ControlRow title="Digits" desc="How numbers are written in counts and dates.">
        <Pick ariaLabel="Digits" value={digits} onChange={pickDigits} options={DIGIT_OPTIONS}/>
      </ControlRow>
    </SetCard>
  )
}

export default LanguagePanel
