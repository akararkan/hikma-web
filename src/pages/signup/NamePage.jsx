/* Step 3 — name. First name (required), last name (optional), two boxes; the full name as others will see it is shown live.
   The shared rules (src/lib/signup validateNames) give the code; signupStrings gives the sentence. Back = "use a different
   number": the verified number belongs to this session, so leaving it deletes the session (edge case E4). */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { SignupShell } from '../../components/nibras/signup/SignupShell.jsx'
import { SessionGate } from '../../components/nibras/signup/SessionGate.jsx'
import { Field } from '../../components/nibras/signup/Field.jsx'
import { useSignupGuard } from '../../components/nibras/signup/useSignupGuard.js'
import { focusField } from '../../components/nibras/signup/focus.js'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { signup } from '@/api/signup.js'
import { validateNames } from '@/lib/signup/index.js'
import { signupErrorText, useSignupText } from '@/lib/signupStrings'
import { BLOCKED_ROUTE, ROUTES, clearSessionId, errorInfo, getSessionId, nextRoute, ruleKey } from '@/lib/signupFlow'

const FIRST = 'signup-first'
const LAST = 'signup-last'

export function NamePage() {
  const { t } = useSignupText()
  const navigate = useNavigate()
  const guard = useSignupGuard('name')

  const changeNumber = React.useCallback(() => {
    const id = guard.sessionId || getSessionId()
    clearSessionId()
    if (id) signup.discard(id).catch(() => {})
    navigate(ROUTES.phone)
  }, [guard.sessionId, navigate])

  if (guard.status !== 'ready') return <SessionGate step="name" title={t('nameTitle')} guard={guard} onBack={changeNumber}/>
  return <NameForm key={guard.sessionId} sessionId={guard.sessionId} session={guard.session} onChangeNumber={changeNumber}/>
}

function NameForm({ sessionId, session, onChangeNumber }) {
  const { t } = useSignupText()
  const navigate = useNavigate()
  const [first, setFirst] = React.useState(session.first || '')
  const [last, setLast] = React.useState(session.last || '')
  const [touched, setTouched] = React.useState({ first: false, last: false })
  const [serverErr, setServerErr] = React.useState(null)    // { field: 'first'|'last'|null, message }
  const [busy, setBusy] = React.useState(false)

  const check = validateNames(first, last)
  const ruleErr = !check.ok ? { field: check.code.startsWith('last') ? 'last' : 'first', message: t(ruleKey('name', check.code)) } : null
  const shown = (field) => (serverErr?.field === field ? serverErr.message : (ruleErr?.field === field && touched[field] ? ruleErr.message : ''))
  const errors = [
    ...(serverErr ? [{ field: serverErr.field === 'last' ? LAST : serverErr.field === 'first' ? FIRST : undefined, message: serverErr.message }] : []),
    ...(!serverErr && ruleErr && touched[ruleErr.field] ? [{ field: ruleErr.field === 'last' ? LAST : FIRST, message: ruleErr.message }] : []),
  ]

  const submit = async (ev) => {
    ev.preventDefault()
    if (busy) return
    setTouched({ first: true, last: true })
    if (!check.ok) { setServerErr(null); focusField(ruleErr.field === 'last' ? LAST : FIRST); return }
    setBusy(true); setServerErr(null)
    try {
      await signup.saveName(sessionId, { first: check.value.first, last: check.value.last })
      navigate(nextRoute('name') || ROUTES.birthday)
    } catch (err) {
      const info = errorInfo(err)
      if (info.kind === 'expired') { clearSessionId(); navigate(ROUTES.phone, { replace: true, state: { notice: 'expired' } }); return }
      if (info.kind === 'blocked') { clearSessionId(); navigate(BLOCKED_ROUTE, { replace: true }); return }
      setServerErr({ field: info.kind === 'field' ? info.field : null, message: signupErrorText(info, t) })
      focusField(info.field === 'last' ? LAST : FIRST)
    } finally { setBusy(false) }
  }

  return (
    <SignupShell step="name" title={t('nameTitle')} lede={t('nameLede')} errors={errors} onBack={onChangeNumber} backLabel={t('nameWrongNumber')}>
      <form onSubmit={submit} noValidate className="grid gap-4">
        <Field id={FIRST} label={t('nameFirst')} error={shown('first')}>
          {(p) => <Input {...p} className="h-11 rounded-lg" autoComplete="given-name" autoCapitalize="words" autoFocus spellCheck={false} maxLength={120} placeholder={t('nameFirstPlaceholder')}
            value={first} onChange={e => { setFirst(e.target.value); setServerErr(null) }} onBlur={() => setTouched(x => ({ ...x, first: true }))}/>}
        </Field>
        <Field id={LAST} label={t('nameLast')} optional optionalText={t('optional')} error={shown('last')}>
          {(p) => <Input {...p} className="h-11 rounded-lg" autoComplete="family-name" autoCapitalize="words" spellCheck={false} maxLength={120} placeholder={t('nameLastPlaceholder')}
            value={last} onChange={e => { setLast(e.target.value); setServerErr(null) }} onBlur={() => setTouched(x => ({ ...x, last: true }))}/>}
        </Field>

        <p className="min-h-6 text-sm text-muted-foreground" dir="auto">
          {check.ok ? <>{t('namePreview')}: <span className="font-semibold text-foreground">{check.value.full}</span></> : ''}
        </p>

        <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>{busy ? t('working') : t('continue')}</Button>
        <button type="button" onClick={onChangeNumber}
          className="min-h-11 justify-self-center rounded-sm px-2 text-sm font-medium text-link underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {t('codeWrongNumber')}
        </button>
      </form>
    </SignupShell>
  )
}
