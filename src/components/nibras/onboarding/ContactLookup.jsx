/* "Find a friend by phone number" — the web's whole contact feature: ONE number at a time (POST /me/contacts/lookup, 20 a day).
   The server's sentence is shown exactly as it comes (it never says why nobody was found), and a found account gets the usual
   follow pill. The number lives in this component's state only: it is not stored, not logged, not put in the address bar. */
import React from 'react'
import { CountryPicker } from '../signup/CountryPicker.jsx'
import { AccountRow } from './AccountRow.jsx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '../../../context/AuthContext.jsx'
import { api } from '@/api/index.js'
import { countryOptions, defaultRegion } from '@/lib/signupFlow'
import { lookupBody, lookupResult, onboardErrorInfo, readLookup } from '@/lib/onboardFlow'
import { readPhone } from '@/lib/signupPhone'
import { onboardErrorText, useOnboardText } from '@/lib/onboardStrings'

const OPTIONS = countryOptions()
const SUPPORTED = new Set(OPTIONS.map(c => c.iso2))

/** `showTitle` false when a card around it already carries the heading (Settings). */
export function ContactLookup({ idPrefix = 'lookup', showTitle = true }) {
  const { t } = useOnboardText()
  const { user } = useAuth()
  const [region, setRegion] = React.useState(() => defaultRegion(typeof navigator !== 'undefined' ? navigator.languages : [], SUPPORTED))
  const [raw, setRaw] = React.useState('')
  const [touched, setTouched] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const [found, setFound] = React.useState(null)               // { message, person, card }
  const working = React.useRef(false)
  const id = `${idPrefix}-number`

  const read = readLookup(raw, region, readPhone)
  const fieldError = error || (touched && read.state !== 'ok' ? t(read.key) : '')

  const submit = async (ev) => {
    ev.preventDefault()
    if (working.current) return
    setTouched(true); setError('')
    const body = lookupBody(read)
    if (!body) { setFound(null); document.getElementById(id)?.focus(); return }
    working.current = true; setBusy(true); setFound(null)
    try {
      setFound(lookupResult(await api.onboarding.lookup(body)))
    } catch (err) {
      setError(onboardErrorText(onboardErrorInfo(err, 'lookup'), t))
    } finally { working.current = false; setBusy(false) }
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-3" aria-labelledby={showTitle ? `${idPrefix}-title` : undefined} aria-label={showTitle ? undefined : t('conLookupTitle')}>
      {showTitle ? <h2 id={`${idPrefix}-title`} className="text-base font-semibold text-foreground">{t('conLookupTitle')}</h2> : null}
      <div className="grid gap-1.5">
        <label htmlFor={id} className="text-sm font-medium leading-none">{t('conLookupLabel')}</label>
        <div className="grid gap-2 sm:grid-cols-[auto_1fr]">
          <CountryPicker id={`${idPrefix}-country`} options={OPTIONS} value={region} onChange={(v) => { setRegion(v); setError(''); setFound(null) }}/>
          <Input id={id} type="tel" inputMode="tel" autoComplete="off" dir="ltr" maxLength={32} className="h-11 rounded-lg text-start"
            value={raw} onChange={e => { setRaw(e.target.value); setError(''); setFound(null) }} onBlur={() => raw.trim() && setTouched(true)}
            aria-invalid={fieldError ? true : undefined} aria-describedby={[fieldError ? `${id}-err` : '', `${id}-hint`].filter(Boolean).join(' ')}/>
        </div>
        {fieldError ? <p id={`${id}-err`} role="alert" className="text-footnote text-danger">{fieldError}</p> : null}
        <p id={`${id}-hint`} className="text-footnote text-muted-foreground">{t('conLookupHint')}</p>
      </div>
      <Button type="submit" variant="secondary" size="lg" className="h-11 w-full" disabled={busy}>{busy ? t('conFinding') : t('conFind')}</Button>

      <div role="status" aria-live="polite" className="grid gap-1">
        {found && !found.message && !found.person ? <p className="text-sm text-foreground">{t('conNoResult')}</p> : null}
        {found?.message ? <p className="text-sm text-foreground" dir="auto">{found.message}</p> : null}
        {found?.person ? (
          <ul aria-label={t('conResultsHeading')} className="grid">
            <AccountRow person={found.person} meId={user?.id} isPrivate={found.person.isPrivate} privateLabel={t('folPrivate')}
              seed={['NONE', 'FOLLOWING', 'REQUESTED', 'FOLLOWS_YOU', 'MUTUAL'].includes(found.card?.followStatus) ? found.card.followStatus : undefined}/>
          </ul>
        ) : null}
      </div>
    </form>
  )
}
