/* Step 6 — password. The last identity step: on success the account exists and the person is signed in exactly as after a
   sign-in (api.auth.adopt through useAuth().completeSignup), then goAfterSecure() decides where they go next.
   Only length and "easy to guess" rules (no forced symbols); paste is allowed; a hidden username field lets password managers
   save the pair. Terms / Guidelines / Privacy: the button is the acceptance, and the ledger rows are written once the account exists. */
import React from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { SignupShell } from '../../components/nibras/signup/SignupShell.jsx'
import { SessionGate } from '../../components/nibras/signup/SessionGate.jsx'
import { Field } from '../../components/nibras/signup/Field.jsx'
import { PasswordField } from '../../components/nibras/signup/PasswordField.jsx'
import { useSignupGuard } from '../../components/nibras/signup/useSignupGuard.js'
import { focusField } from '../../components/nibras/signup/focus.js'
import { Button } from '@/components/ui/button'
import { useAuth } from '../../context/AuthContext.jsx'
import { api } from '@/api/index.js'
import { validatePassword } from '@/lib/signup/index.js'
import { signupErrorText, useSignupText } from '@/lib/signupStrings'
import { uiLang } from '@/lib/uiLang'
import { BLOCKED_ROUTE, ROUTES, beginCompletion, clearSessionId, endCompletion, errorInfo, goAfterSecure, prevRoute, ruleKey } from '@/lib/signupFlow'

const ID = 'signup-password'
/* The documents the consent line covers (PolicyService's keys). */
const POLICIES = ['terms', 'guidelines', 'privacy']

export function PasswordPage() {
  const { t } = useSignupText()
  const navigate = useNavigate()
  const guard = useSignupGuard('secure')
  const back = () => navigate(prevRoute('secure') || ROUTES.username)
  if (guard.status !== 'ready') return <SessionGate step="secure" title={t('pwTitle')} guard={guard} onBack={back}/>
  return <PasswordForm key={guard.sessionId} sessionId={guard.sessionId} session={guard.session} onBack={back}/>
}

function Consent({ t }) {
  const link = (key, to) => (
    <Link key={key} to={to} target="_blank" rel="noopener noreferrer" aria-label={`${t(key)} (${t('opensNewTab')})`}
      className="rounded-sm font-medium text-link underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">{t(key)}</Link>
  )
  const parts = { '{terms}': link('terms', '/policies/terms'), '{guidelines}': link('guidelines', '/policies/guidelines'), '{privacy}': link('privacy', '/policies/privacy') }
  return (
    <p className="text-footnote leading-relaxed text-muted-foreground">
      {t('consentLine').split(/(\{\w+\})/u).map((piece, i) => parts[piece] ? <React.Fragment key={i}>{parts[piece]}</React.Fragment> : piece)}
    </p>
  )
}

function PasswordForm({ sessionId, session, onBack }) {
  const { t } = useSignupText()
  const navigate = useNavigate()
  const { completeSignup } = useAuth()
  const [pw, setPw] = React.useState('')
  const [touched, setTouched] = React.useState(false)
  const [serverErr, setServerErr] = React.useState('')
  const [phoneTaken, setPhoneTaken] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const working = React.useRef(false)

  const rule = pw ? validatePassword(pw, { username: session.username || '', names: [session.first || '', session.last || ''].filter(Boolean) }) : null
  const issue = rule && !rule.ok && (touched || rule.code !== 'too_short') ? t(ruleKey('pw', rule.code)) : ''
  const error = serverErr || issue
  const errors = serverErr || (touched && issue) ? [{ field: ID, message: error }] : []

  const submit = async (ev) => {
    ev.preventDefault()
    if (working.current) return                                  // a second tap on "Create account" is ignored
    setTouched(true); setServerErr(''); setPhoneTaken(false)
    if (!pw) { setServerErr(t('pw.empty')); focusField(ID); return }
    if (rule && !rule.ok) { focusField(ID); return }
    working.current = true; setBusy(true); beginCompletion()
    try {
      const res = await api.signup.complete(sessionId, { password: pw, locale: uiLang() })
      await completeSignup(res)
      /* Signed in now: record the documents the line above named, so the new account does not open on the re-consent banner.
         Fire-and-forget — a failed ledger write must never keep a new person out (Settings > About can record it later). */
      POLICIES.forEach(k => { api.settings.app.acceptPolicy(k).catch(() => {}) })
      goAfterSecure(navigate)
    } catch (err) {
      const info = errorInfo(err)
      if (info.kind === 'expired') { clearSessionId(); navigate(ROUTES.phone, { replace: true, state: { notice: 'expired' } }); return }
      if (info.kind === 'blocked') { clearSessionId(); navigate(BLOCKED_ROUTE, { replace: true }); return }
      if (info.kind === 'username_taken') { navigate(ROUTES.username, { replace: true, state: { notice: 'username_taken' } }); return }   // the session is kept (edge case E9)
      if (info.kind === 'step_order') { navigate(ROUTES.username, { replace: true }); return }
      setServerErr(signupErrorText(info, t))
      setPhoneTaken(info.kind === 'phone_taken')
      focusField(ID)
    } finally { endCompletion(); working.current = false; setBusy(false) }
  }

  return (
    <SignupShell step="secure" title={t('pwTitle')} lede={t('pwLede')} errors={errors} onBack={onBack}>
      <form onSubmit={submit} noValidate className="grid gap-4">
        {/* The username, for the browser's password manager only: it saves the pair. Not focusable, not announced. */}
        <input type="text" name="username" autoComplete="username" value={session.username || ''} readOnly tabIndex={-1} aria-hidden="true" className="sr-only"/>

        <Field id={ID} label={t('pwLabel')} error={error} hint={error ? '' : (pw && rule?.ok ? t('pwGood') : t('pwHint'))}>
          {(p) => <PasswordField {...p} value={pw} onChange={(v) => { setPw(v); setServerErr('') }} onBlur={() => pw && setTouched(true)}/>}
        </Field>

        {session.username ? <p className="text-footnote text-muted-foreground" dir="auto">{t('pwHold', { name: session.username })}</p> : null}

        <Consent t={t}/>

        <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>{busy ? t('pwCreating') : t('pwCreate')}</Button>
        {phoneTaken ? <Button asChild variant="secondary" size="lg" className="h-11 w-full"><Link to="/login">{t('signIn')}</Link></Button> : null}
      </form>
    </SignupShell>
  )
}
