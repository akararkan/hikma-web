/* The visitor's settings sheet (GUEST_SETTINGS = language and theme, nothing else; BRIEF 4.2). It opens from the top corner of the
   guest shell. Language writes the same `ika_lang` preference the member settings use (lib/uiLang.js), so a visitor who signs up keeps
   it; theme is kept on this device only (`ika_guest_theme`) and painted with the shared applyPrefs. */
import React from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { UI_LANGS, getUiLangPref, setUiLangPref, onUiLangChange } from '../../lib/uiLang.js'
import { THEMES, readGuestTheme, saveGuestTheme, applyGuestTheme } from '../../lib/guest/guestTheme.js'
import { useGuestText } from '../../lib/guestStrings.js'
import { GuestSheet } from './GuestSheet.jsx'

const choiceClass = (on) => cn('h-11 cursor-pointer justify-start px-4 font-medium', on && 'ring-2 ring-primary')

export function GuestSettingsSheet({ open, onOpenChange }) {
  const { t } = useGuestText()
  const [lang, setLang] = React.useState(getUiLangPref)
  const [theme, setTheme] = React.useState(readGuestTheme)
  React.useEffect(() => onUiLangChange(() => setLang(getUiLangPref())), [])
  const pickLang = (v) => { setUiLangPref(v); setLang(getUiLangPref()) }
  const pickTheme = (v) => { saveGuestTheme(v); setTheme(v); applyGuestTheme() }
  const themeLabel = { LIGHT: t('settings.themeLight'), DARK: t('settings.themeDark'), SYSTEM: t('settings.themeSystem') }
  return (
    <GuestSheet open={open} onOpenChange={onOpenChange} title={t('settings.title')}
      footer={<Button type="button" className="h-11 w-full cursor-pointer font-semibold" onClick={() => onOpenChange(false)}>{t('settings.done')}</Button>}>
      <div className="flex flex-col gap-4">
        <section aria-labelledby="gs-lang" className="flex flex-col gap-2">
          <h3 id="gs-lang" className="text-sm font-semibold text-foreground">{t('settings.language')}</h3>
          <div role="group" aria-labelledby="gs-lang" className="grid gap-2">
            {UI_LANGS.filter(([v]) => v !== '').map(([v, label]) => (
              <Button key={v} type="button" variant="secondary" aria-pressed={lang === v} className={choiceClass(lang === v)} onClick={() => pickLang(v)}>{label}</Button>
            ))}
          </div>
        </section>
        <section aria-labelledby="gs-theme" className="flex flex-col gap-2">
          <h3 id="gs-theme" className="text-sm font-semibold text-foreground">{t('settings.theme')}</h3>
          <div role="group" aria-labelledby="gs-theme" className="grid gap-2">
            {THEMES.map(v => (
              <Button key={v} type="button" variant="secondary" aria-pressed={theme === v} className={choiceClass(theme === v)} onClick={() => pickTheme(v)}>{themeLabel[v]}</Button>
            ))}
          </div>
        </section>
      </div>
    </GuestSheet>
  )
}
