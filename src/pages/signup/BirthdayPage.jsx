/* Step 4 — date of birth. Three Selects, never pre-filled, autocomplete off. The age gate lives on the server (UTC date); the app
   checks the date's shape and, for an impossible or future date, says so before asking. Under 13: the date is still sent (the
   server blocks the number and the device for 24 hours) and the person lands on the neutral stop screen — the date is never shown
   again, never stored here, and there is no way to edit it back. */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { SignupShell } from '../../components/nibras/signup/SignupShell.jsx'
import { SessionGate } from '../../components/nibras/signup/SessionGate.jsx'
import { BirthdayPicker } from '../../components/nibras/signup/BirthdayPicker.jsx'
import { useSignupGuard } from '../../components/nibras/signup/useSignupGuard.js'
import { focusField } from '../../components/nibras/signup/focus.js'
import { Button } from '@/components/ui/button'
import { signup } from '@/api/signup.js'
import { checkBirthDate } from '@/lib/signup/index.js'
import { signupErrorText, useSignupText } from '@/lib/signupStrings'
import { BLOCKED_ROUTE, ROUTES, clearSessionId, errorInfo, isoFromParts, nextRoute, prevRoute, ruleKey, todayUtc } from '@/lib/signupFlow'

const IDS = { day: 'signup-bday-day', month: 'signup-bday-month', year: 'signup-bday-year' }
const ERR_ID = 'signup-bday-err'

export function BirthdayPage() {
  const { t } = useSignupText()
  const navigate = useNavigate()
  const guard = useSignupGuard('birthday')
  const back = () => navigate(prevRoute('birthday') || ROUTES.name)
  if (guard.status !== 'ready') return <SessionGate step="birthday" title={t('birthTitle')} guard={guard} onBack={back}/>
  return <BirthdayForm key={guard.sessionId} sessionId={guard.sessionId} onBack={back}/>
}

function BirthdayForm({ sessionId, onBack }) {
  const { t } = useSignupText()
  const navigate = useNavigate()
  const [parts, setParts] = React.useState({ day: '', month: '', year: '' })
  const [message, setMessage] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const thisYear = React.useMemo(() => Number(todayUtc().slice(0, 4)), [])

  const stop = () => { clearSessionId(); navigate(BLOCKED_ROUTE, { replace: true }) }

  const submit = async (ev) => {
    ev.preventDefault()
    if (busy) return
    const iso = isoFromParts(parts.day, parts.month, parts.year)
    if (!iso) { setMessage(t('birth.missing')); focusField(!parts.day ? IDS.day : !parts.month ? IDS.month : IDS.year); return }
    const check = checkBirthDate(iso, todayUtc())
    if (!check.ok && check.code !== 'too_young') { setMessage(t(ruleKey('birth', check.code))); focusField(IDS.day); return }
    setBusy(true); setMessage('')
    try {
      const res = await signup.saveBirthday(sessionId, iso)
      if (res?.blocked || (!check.ok && check.code === 'too_young')) { stop(); return }
      navigate(nextRoute('birthday') || ROUTES.username)
    } catch (err) {
      const info = errorInfo(err)
      if (info.kind === 'blocked' || (!check.ok && check.code === 'too_young')) { stop(); return }
      if (info.kind === 'expired') { clearSessionId(); navigate(ROUTES.phone, { replace: true, state: { notice: 'expired' } }); return }
      setMessage(signupErrorText(info, t))
      focusField(IDS.day)
    } finally { setBusy(false) }
  }

  return (
    <SignupShell step="birthday" title={t('birthTitle')} lede={t('birthLede')} errors={message ? [{ field: IDS.day, message }] : []} onBack={onBack}>
      <form onSubmit={submit} noValidate className="grid gap-4">
        <BirthdayPicker ids={IDS} value={parts} onChange={(v) => { setParts(v); setMessage('') }} thisYear={thisYear} invalid={!!message} describedBy={message ? ERR_ID : undefined}/>
        {message ? <p id={ERR_ID} className="text-footnote text-danger">{message}</p> : null}
        <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>{busy ? t('working') : t('continue')}</Button>
      </form>
    </SignupShell>
  )
}
