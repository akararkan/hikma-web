/* Step 2 — the code. One labelled six-digit control (autofill, paste with spaces or Arabic-Indic digits), a visible resend timer
   from the server's resendAfterMs, "Wrong number?" back to step 1. The number comes from memory only: after a reload it is gone
   and the person is asked to type it again — the code that was sent still counts against the limits, so nothing is hidden from them.
   A known number answers "accountExists" only AFTER the right code: then it is the sign-in page, never a session. */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { SignupShell } from '../../components/nibras/signup/SignupShell.jsx'
import { OtpField } from '../../components/nibras/signup/OtpField.jsx'
import { focusField } from '../../components/nibras/signup/focus.js'
import { Button } from '@/components/ui/button'
import { signup } from '@/api/signup.js'
import { nextStep } from '@/lib/signup/index.js'
import { clockText, signupErrorText, useSignupText } from '@/lib/signupStrings'
import { BLOCKED_ROUTE, ROUTES, clearPending, errorInfo, formatPhone, getPending, resendAtFrom, routeFor, setPending, setSessionId, stateFromResume } from '@/lib/signupFlow'

const CODE_ID = 'signup-code'

export function CodePage() {
  const { t } = useSignupText()
  const navigate = useNavigate()
  const [pending] = React.useState(getPending)
  const [code, setCode] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [message, setMessage] = React.useState('')   // the last error sentence
  const [sent, setSent] = React.useState('')         // "a new code is on its way" (polite)
  const [resendAt, setResendAt] = React.useState(pending?.resendAt ?? 0)
  const [sends, setSends] = React.useState(pending?.sends ?? 1)
  const [now, setNow] = React.useState(() => Date.now())
  const working = React.useRef(false)

  React.useEffect(() => { if (!pending) navigate(ROUTES.phone, { replace: true, state: { notice: 'number_again' } }) }, [pending, navigate])

  const left = Math.max(0, resendAt - now)
  React.useEffect(() => {
    if (left <= 0) return undefined
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [left > 0]) // eslint-disable-line react-hooks/exhaustive-deps -- only the "is it counting" edge matters; the interval re-reads Date.now()

  const verify = async (value) => {
    if (!pending || working.current || value.length !== 6) return
    working.current = true; setBusy(true); setMessage(''); setSent('')
    try {
      const res = await signup.verifyCode({ phone: pending.phone, region: pending.region, code: value })
      if (res?.accountExists) { clearPending(); navigate('/login', { replace: true, state: { notice: 'account_exists' } }); return }
      if (!res?.sessionId) throw Object.assign(new Error('no session'), { status: 500 })
      setSessionId(res.sessionId)
      clearPending()
      const st = stateFromResume(res.resumeStep || 'name')
      navigate(routeFor(nextStep(st ?? stateFromResume('name'))) || ROUTES.name, { replace: true })
    } catch (err) {
      const info = errorInfo(err)
      if (info.kind === 'blocked') { clearPending(); navigate(BLOCKED_ROUTE, { replace: true }); return }
      setMessage(signupErrorText(info, t))
      setCode('')
      focusField(CODE_ID)
    } finally { working.current = false; setBusy(false) }
  }

  const resend = async () => {
    if (!pending || left > 0 || working.current) return
    working.current = true; setBusy(true); setMessage(''); setSent('')
    try {
      const res = await signup.sendCode({ phone: pending.phone, region: pending.region })
      const at = resendAtFrom(res?.resendAfterMs)
      const n = sends + 1
      setPending({ ...pending, resendAt: at, sends: n })
      setResendAt(at); setSends(n); setNow(Date.now()); setCode(''); setSent(t('codeResent'))
      focusField(CODE_ID)
    } catch (err) {
      const info = errorInfo(err)
      if (info.kind === 'blocked') { clearPending(); navigate(BLOCKED_ROUTE, { replace: true }); return }
      if (info.retryAfterMs > 0) { const at = Date.now() + info.retryAfterMs; setResendAt(at); setNow(Date.now()) }
      setMessage(signupErrorText(info, t))
    } finally { working.current = false; setBusy(false) }
  }

  const wrongNumber = () => { clearPending(); navigate(ROUTES.phone) }

  if (!pending) return null
  const errors = message ? [{ field: CODE_ID, message }] : []
  return (
    <SignupShell step="otp" title={t('codeTitle')} lede={t('codeLede', { number: formatPhone(pending.phone) })} errors={errors} onBack={wrongNumber} backLabel={t('codeWrongNumber')}>
      <form onSubmit={(e) => { e.preventDefault(); verify(code) }} noValidate className="grid gap-4">
        <div className="grid gap-2">
          <label htmlFor={CODE_ID} className="text-sm font-medium leading-none">{t('codeLabel')}</label>
          <OtpField id={CODE_ID} value={code} onChange={(v) => { setCode(v); if (message) setMessage('') }} onComplete={verify} disabled={busy} invalid={!!message}
            aria-describedby={`${CODE_ID}-hint`}/>
          <p id={`${CODE_ID}-hint`} className="text-center text-footnote text-muted-foreground">{t('codeHint')}</p>
        </div>

        <Button type="submit" size="lg" className="h-11 w-full" disabled={busy || code.length !== 6}>{busy ? t('codeVerifying') : t('codeVerify')}</Button>

        <div className="grid justify-items-center gap-2 text-sm">
          <Button type="button" variant="ghost" className="h-11 px-4" onClick={resend} disabled={busy || left > 0}>
            {left > 0 ? t('codeResendIn', { time: clockText(left) }) : t('codeResend')}
          </Button>
          <button type="button" onClick={wrongNumber}
            className="min-h-11 rounded-sm px-2 font-medium text-link underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            {t('codeWrongNumber')}
          </button>
          {sends >= 3 ? <p className="text-center text-footnote text-muted-foreground">{t('codeStillWaiting')}</p> : null}
        </div>
        <p className="sr-only" role="status" aria-live="polite">{sent || (left <= 0 && sends > 0 ? t('codeResendReady') : '')}</p>
      </form>
    </SignupShell>
  )
}
