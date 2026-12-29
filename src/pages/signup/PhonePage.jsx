/* Step 1 — phone number. Country picker (Iraq first, default from the browser's region), the number in national or international
   form, the cleaned number shown back before anything is sent, and the note that people who have your number can find you.
   The server answers the same for known and unknown numbers; nothing here depends on that. The number is kept in memory only
   (signupFlow.setPending) for the next screen. */
import React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { SignupShell } from '../../components/nibras/signup/SignupShell.jsx'
import { CountryPicker } from '../../components/nibras/signup/CountryPicker.jsx'
import { focusField } from '../../components/nibras/signup/focus.js'
import { Icon } from '../../components/ui.jsx'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { signup } from '@/api/signup.js'
import { signupErrorText, useSignupText } from '@/lib/signupStrings'
import { NOTICE_KEYS, ROUTES, BLOCKED_ROUTE, clearPending, clearSessionId, countryOptions, defaultRegion, errorInfo, formatPhone, getSessionId, resendAtFrom, ruleKey, setPending } from '@/lib/signupFlow'
import { readPhone } from '@/lib/signupPhone'

const OPTIONS = countryOptions()
const SUPPORTED = new Set(OPTIONS.map(c => c.iso2))
const PHONE_ID = 'signup-phone'

export function PhonePage() {
  const { t } = useSignupText()
  const navigate = useNavigate()
  const loc = useLocation()
  const [region, setRegion] = React.useState(() => defaultRegion(typeof navigator !== 'undefined' ? navigator.languages : [], SUPPORTED))
  const [raw, setRaw] = React.useState('')
  const [touched, setTouched] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [serverError, setServerError] = React.useState(null)   // { message } from the last send
  const noticeKey = NOTICE_KEYS[loc.state?.notice]

  const read = readPhone(raw, region)
  const fieldError = serverError?.message
    ?? (touched && read.state !== 'ok' ? t(ruleKey('phone', read.state)) || t('phone.invalid') : '')
  const errors = fieldError ? [{ field: PHONE_ID, message: fieldError }] : []

  const submit = async (ev) => {
    ev.preventDefault()
    if (busy) return
    setTouched(true)
    if (read.state !== 'ok') { setServerError(null); focusField(PHONE_ID); return }
    setBusy(true); setServerError(null)
    try {
      /* Starting again from here means the old sign-up (if any) is abandoned: delete it first (edge case E4). Best effort. */
      const old = getSessionId()
      if (old) { clearSessionId(); signup.discard(old).catch(() => {}) }
      const res = await signup.sendCode({ phone: read.e164, region: read.region })
      setPending({ phone: read.e164, region: read.region, resendAt: resendAtFrom(res?.resendAfterMs), sends: 1 })
      navigate(ROUTES.otp)
    } catch (err) {
      const info = errorInfo(err)
      if (info.kind === 'blocked') { clearPending(); navigate(BLOCKED_ROUTE, { replace: true }); return }
      setServerError({ message: signupErrorText(info, t) })
      focusField(PHONE_ID)
    } finally { setBusy(false) }
  }

  return (
    <SignupShell step="phone" title={t('phoneTitle')} lede={t('phoneLede')} notice={noticeKey ? t(noticeKey) : ''} errors={errors}>
      <form onSubmit={submit} noValidate className="grid gap-4">
        <div className="grid gap-1.5">
          <label htmlFor={PHONE_ID} className="text-sm font-medium leading-none">{t('phoneNumber')}</label>
          <div className="grid gap-2 sm:grid-cols-[auto_1fr]">
            <CountryPicker id="signup-country" options={OPTIONS} value={region} onChange={(v) => { setRegion(v); setServerError(null) }}/>
            <Input id={PHONE_ID} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" autoFocus placeholder={t('phonePlaceholder')}
              className="h-11 rounded-lg text-start" maxLength={32}
              value={raw} onChange={e => { setRaw(e.target.value); setServerError(null) }} onBlur={() => raw.trim() && setTouched(true)}
              aria-invalid={fieldError ? true : undefined}
              aria-describedby={[fieldError ? `${PHONE_ID}-err` : '', `${PHONE_ID}-hint`].filter(Boolean).join(' ')}/>
          </div>
          {fieldError ? <p id={`${PHONE_ID}-err`} className="text-footnote text-danger">{fieldError}</p> : null}
          <p id={`${PHONE_ID}-hint`} className="text-footnote text-muted-foreground">{t('phoneHint')}</p>
          <p className="min-h-5 text-sm font-medium text-foreground" aria-live="polite" dir="auto">
            {read.state === 'ok' ? t('phonePreview', { number: formatPhone(read.e164) }) : ''}
          </p>
        </div>

        <p className="flex items-start gap-2 text-footnote text-muted-foreground [&_.ico]:mt-0.5 [&_.ico]:size-4 [&_.ico]:flex-none">
          <Icon name="users"/><span>{t('phoneFindable')}</span>
        </p>

        <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>{busy ? t('phoneSending') : t('phoneSend')}</Button>

        <p className="text-center text-sm text-muted-foreground">
          {t('haveAccount')}{' '}
          <Link to="/login" className="rounded-sm font-medium text-link underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{t('signIn')}</Link>
        </p>
      </form>
    </SignupShell>
  )
}
