/* =========================================================
   Sign-in page (live), at /login.
   Look: one centred card on the page colour, the brand panel beside it from 1200px (components/nibras/AuthFrame.jsx — the
   same frame the phone sign-up uses). Creating an account is the phone flow at /signup (pages/signup/*); this page only links to it.
   shadcn Input / InputOTP / Button; every rule about what is sent and when is unchanged.
   ========================================================= */
import React from 'react'
import { useNavigate, useLocation, Link } from 'react-router-dom'
import { REGEXP_ONLY_DIGITS } from 'input-otp'
import { Icon } from '../components/ui.jsx'
import { AuthFrame } from '../components/nibras/AuthFrame.jsx'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp'
import { signupText } from '@/lib/signupStrings'
import { NOTICE_KEYS } from '@/lib/signupFlow'
import { useAuth } from '../context/AuthContext.jsx'
import { destinationAfterAuth } from '../lib/guest/afterAuth.js'
import { returnFromState } from '../lib/guest/returnPath.js'
import { fieldErrorMap, isMfaCodeInvalid, isMfaChallengeDead } from '../api/errors.js'

/* Map the API's errorCode (§4) to a friendly message — never branch on message
   text (§18.1 #5). The codes below are the SERVER's verbatim: Spring's auth
   failures all come through GlobalExceptionHandler prefixed AUTH_*
   (AUTH_BAD_CREDENTIALS, not INVALID_CREDENTIALS), and bean validation answers
   VALIDATION_FAILED with a placeholder message ("Check 'fieldErrors' for
   details") — the per-field message is the useful one, and http.js already
   lifts fieldErrors onto the error. */
function authError(e) {
  switch (e?.code) {
    case 'AUTH_BAD_CREDENTIALS':  return 'Wrong email/username or password.'
    /* isEnabled only ever goes false when the account is closed (softDelete) —
       there is no email-verification step to point anyone at. */
    case 'AUTH_ACCOUNT_DISABLED': return 'This account is closed. Contact support if that isn’t right.'
    case 'AUTH_ACCOUNT_LOCKED':   return 'This account is locked. Please contact support.'
    case 'AUTH_ACCOUNT_EXPIRED':  return 'This account has expired. Please contact support.'
    case 'AUTH_CREDENTIALS_EXPIRED': return 'Your credentials have expired. Please reset your password.'
    case 'VALIDATION_FAILED':     return e.fieldErrors?.[0]?.message || 'Please check your details and try again.'
    default: return e?.message || 'Sign-in failed. Please try again.'
  }
}

/* Per-field server rejections → OUR input keys (error guide §2.4/§2.6): VALIDATION_FAILED carries fieldErrors[] named after the
   login DTO; its `username` field is the identifier input. */
function serverFieldErrs(e) {
  return fieldErrorMap(e, { username: 'identifier' })
}

// Client-side hints only — the server stays the authority (its errors are mapped above).
function validate(f) {
  const e = {}
  if (!f.identifier.trim()) e.identifier = 'Enter your email or username.'
  if (!f.password) e.password = 'Enter your password.'
  return e
}

const FIELD_INPUT = 'h-11 rounded-lg ps-10'
const TEXT_LINK = 'rounded-sm font-medium text-link underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'

// Defined outside AuthPage so React keeps the same component identity across
// renders — inline definition would remount inputs and drop focus per keystroke.
function Field({ id, label, icon, error, hint, children }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative [&>.ico]:pointer-events-none [&>.ico]:absolute [&>.ico]:start-3 [&>.ico]:top-1/2 [&>.ico]:size-4 [&>.ico]:-translate-y-1/2 [&>.ico]:text-muted-foreground">
        {icon && <Icon name={icon}/>}
        {children}
      </div>
      {error
        ? <p className="text-footnote text-danger" role="alert">{error}</p>
        : hint ? <p className="text-footnote text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

function FormAlert({ children }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-card bg-danger-soft px-3 py-2.5 text-sm text-danger [&_.ico]:mt-0.5 [&_.ico]:size-4 [&_.ico]:flex-none">
      <Icon name="alert"/><span className="min-w-0">{children}</span>
    </div>
  )
}

function Spinner() {
  return <span aria-hidden="true" className="size-4 flex-none animate-spin rounded-full border-2 border-primary-foreground/40 border-t-primary-foreground"/>
}

function PaneHead({ title, lede }) {
  return (
    <div className="grid gap-1">
      <h2 className="text-2xl font-bold leading-tight text-foreground">{title}</h2>
      <p className="text-sm text-muted-foreground">{lede}</p>
    </div>
  )
}


/* ---------- second factor (two-factor-authentication.md §3) ----------
   Shown when /auth/login answers `mfaRequired` instead of a session. Three
   properties of the challenge drive everything in here:

   · it is a CREDENTIAL — held in this component's state, never in
     localStorage/sessionStorage, and dropped the moment the leg finishes;
   · it EXPIRES (the response's own expiresIn, 5 min by default), so the screen
     runs the countdown itself rather than letting the user type into a token
     that died two minutes ago;
   · it BURNS after 5 wrong codes, and a burned/expired challenge can only be
     replaced by re-entering the password — so those errors return to the
     password step instead of leaving a dead input on screen.

   One field takes both factors. The server tries TOTP and then a recovery
   code, so the toggle below only changes the input's shape and copy — it never
   changes what is sent, and a pasted recovery code works even in TOTP mode. */
function TwoFactorStep({ challenge, onCancel, onDone }) {
  const codeId = React.useId()
  const [code, setCode] = React.useState('')
  const [recovery, setRecovery] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const [left, setLeft] = React.useState(() => Math.max(0, Math.round((challenge.deadline - Date.now()) / 1000)))
  const inputRef = React.useRef(null)

  React.useEffect(() => { inputRef.current?.focus() }, [recovery])

  // Tick the challenge's own TTL. At zero the token is worthless server-side,
  // so the screen closes itself rather than inviting a doomed submit.
  React.useEffect(() => {
    const id = setInterval(() => {
      const secs = Math.max(0, Math.round((challenge.deadline - Date.now()) / 1000))
      setLeft(secs)
      if (secs === 0) onCancel('This sign-in request expired. Please enter your password again.')
    }, 1000)
    return () => clearInterval(id)
  }, [challenge.deadline, onCancel])

  const ready = recovery ? code.trim().length >= 6 : /^\d{6}$/.test(code.trim())

  const submit = async ev => {
    ev.preventDefault()
    if (busy || !ready) return
    setBusy(true); setError('')
    try {
      await onDone(code.trim())
    } catch (err) {
      if (isMfaChallengeDead(err)) { onCancel(err?.message || 'This sign-in request expired. Please enter your password again.'); return }
      setCode('')
      inputRef.current?.focus()
      /* Probed against the server: a TOTP code is single-use (the accepted step
         index is stored), so the code visible in the app right after enrolment —
         or after a step-up — is rejected until the 30-second window rolls. That
         reads as "the app is broken" unless we say it, and it is by far the most
         common rejection after plain clock drift. */
      setError(isMfaCodeInvalid(err)
        ? (recovery
          ? 'That recovery code is not valid, or it has already been used.'
          : (err?.message || 'That code is not valid.') + ' Each code works only once — if you just used this one, wait for the next.')
        : err?.message || 'Could not verify that code. Please try again.')
    } finally { setBusy(false) }
  }

  const mm = String(Math.floor(left / 60))
  const ss = String(left % 60).padStart(2, '0')

  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <PaneHead title="Two-step verification"
        lede={recovery
          ? 'Enter one of the recovery codes you saved when you turned on two-factor authentication.'
          : 'Enter the 6-digit code from your authenticator app to finish signing in.'}/>

      <Field id={codeId} label={recovery ? 'Recovery code' : 'Authentication code'} icon={recovery ? 'lock' : undefined}
        hint={left > 0 ? `This request expires in ${mm}:${ss}.` : undefined}>
        {recovery ? (
          /* A recovery code is alphanumeric: no numeric keypad, no OS one-time-code
             autofill — both would mangle it. */
          <Input ref={inputRef} id={codeId} className={cn(FIELD_INPUT, 'font-mono')}
            inputMode="text" autoComplete="off" maxLength={32}
            autoCapitalize="none" spellCheck={false} placeholder="xxxx-xxxx"
            value={code} onChange={e => setCode(e.target.value.trim())}/>
        ) : (
          /* Six boxes over ONE real input, so the numeric keypad, paste and the
             OS one-time-code autofill all still work. */
          <InputOTP ref={inputRef} id={codeId} maxLength={6} pattern={REGEXP_ONLY_DIGITS}
            inputMode="numeric" autoComplete="one-time-code"
            value={code} onChange={v => setCode(String(v).replace(/\D/g, ''))}
            containerClassName="justify-center">
            <InputOTPGroup dir="ltr">
              {[0, 1, 2, 3, 4, 5].map(i => <InputOTPSlot key={i} index={i} className="h-12 w-11 text-xl font-semibold tabular-nums"/>)}
            </InputOTPGroup>
          </InputOTP>
        )}
      </Field>

      {error && <FormAlert>{error}</FormAlert>}

      <Button type="submit" size="lg" className="h-11 w-full" disabled={busy || !ready}>
        {busy && <Spinner/>}
        {busy ? 'Verifying…' : 'Verify and sign in'}
      </Button>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
        <button type="button" className={TEXT_LINK} onClick={() => { setRecovery(r => !r); setCode(''); setError('') }}>
          {recovery ? 'Use your authenticator app instead' : 'Use a recovery code instead'}
        </button>
        <button type="button" className={TEXT_LINK} onClick={() => onCancel('')}>Back to sign in</button>
      </div>
    </form>
  )
}

export function AuthPage() {
  const { login, completeTwoFactor } = useAuth()
  const navigate = useNavigate()
  const loc = useLocation()
  /* where a login lands when nothing was held: the page that sent the person here, WITH its query string (a ?focus= must survive) */
  const afterLogin = returnFromState(loc.state?.from)   // checked by the rules' parseRoute (lib/guest/returnPath.js): hostile or unknown → /reels
  // identifier = the sign-in login id (username OR email)
  const [fields, setFields] = React.useState({ identifier:'', password:'' })
  const [errs, setErrs] = React.useState({})
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [showPw, setShowPw] = React.useState(false)
  const [caps, setCaps] = React.useState(false)
  /* The pending 2FA challenge, in memory only: {token, deadline}. Never
     persisted — it is a credential, and one that survives a reload would
     outlive the password entry that earned it. */
  const [challenge, setChallenge] = React.useState(null)
  /* Why you are here, when the sign-up sent you: a number that already has an account ("sign in with your password"). */
  const notice = NOTICE_KEYS[loc.state?.notice]

  /* Why you're here: http.js parks the reason when it force-ends a session
     (expired refresh; refresh-token REUSE gets its own "signed out of all
     devices for security" copy — error guide §2.1). Shown once, then cleared. */
  React.useEffect(() => {
    let msg = null
    try {
      msg = sessionStorage.getItem('ika:signed-out')
      if (msg) sessionStorage.removeItem('ika:signed-out')
    } catch { /* private mode */ }
    if (msg) setError(msg)
  }, [])

  const set = k => e => {
    const v = e.target.value
    setFields(f => ({ ...f, [k]: v }))
    setErrs(x => (x[k] ? { ...x, [k]: undefined } : x))
  }

  // Validate only the field being left — don't flag untouched fields early.
  const blur = k => () => {
    const e = validate(fields)
    if (e[k]) setErrs(x => ({ ...x, [k]: e[k] }))
  }

  const pwKeys = e => setCaps(e.getModifierState?.('CapsLock') ?? false)

  const submit = async ev => {
    ev.preventDefault()
    if (busy) return
    const e = validate(fields)
    setErrs(e); setError('')
    if (Object.keys(e).length) return
    setBusy(true)
    try {
      const res = await login(fields)
      if (res?.mfaRequired) {
        /* Password accepted, no session issued. Drop it from state before
           rendering the code screen — the first factor is spent, and there is
           no path from here that resubmits it. */
        setFields(f => ({ ...f, password: '' }))
        setChallenge({ token: res.mfaToken, deadline: Date.now() + (Number(res.expiresIn) || 300) * 1000 })
        return
      }
      navigate(await destinationAfterAuth(afterLogin), { replace: true })
    } catch (err) {
      /* Field-addressable rejections render inline next to their inputs;
         everything else stays the form-level banner. */
      const fe = serverFieldErrs(err)
      if (Object.keys(fe).length) setErrs(x => ({ ...x, ...fe }))
      else setError(authError(err))
    } finally {
      setBusy(false)
    }
  }

  /* Leg 2. Errors are thrown back to TwoFactorStep, which owns the retry /
     restart decision — this only handles the success side. */
  const finishTwoFactor = async (code) => {
    await completeTwoFactor({ mfaToken: challenge.token, code })
    setChallenge(null)
    navigate(await destinationAfterAuth(afterLogin), { replace: true })
  }

  // Challenge burned, expired, or abandoned → back to the password step. The
  // token is dropped here, so nothing can retry with it.
  const abandonTwoFactor = React.useCallback((why) => {
    setChallenge(null)
    setError(why || '')
    setErrs({})
  }, [])

  return (
    <AuthFrame>
      {/* Mid-sign-in the "create account" link is gone on purpose: both legs belong to one attempt, and offering it here
          would silently abandon a challenge the user cannot get back. */}
      {challenge ? (
        <TwoFactorStep challenge={challenge} onCancel={abandonTwoFactor} onDone={finishTwoFactor}/>
      ) : (
        <>
          <form onSubmit={submit} noValidate className="grid gap-4">
            <PaneHead title="Welcome back" lede="Sign in to pick up where you left off."/>

            {notice && <p role="status" className="rounded-card bg-info-soft px-3 py-2.5 text-sm text-info">{signupText(notice)}</p>}

            <Field id="f-id" label="Email or username" icon="user" error={errs.identifier}>
              <Input id="f-id" className={FIELD_INPUT} placeholder="you@university.edu  ·  or  your.handle" value={fields.identifier}
                onChange={set('identifier')} onBlur={blur('identifier')} autoComplete="username" autoFocus={!!notice}
                autoCapitalize="none" aria-invalid={!!errs.identifier}/>
            </Field>

            <Field id="f-pw" label="Password" icon="lock" error={errs.password}>
              <Input id="f-pw" className={cn(FIELD_INPUT, 'pe-12')} type={showPw ? 'text' : 'password'}
                placeholder="••••••••" value={fields.password}
                onChange={set('password')} onBlur={() => { setCaps(false); blur('password')() }}
                onKeyDown={pwKeys} onKeyUp={pwKeys}
                autoComplete="current-password" aria-invalid={!!errs.password}/>
              <Button type="button" variant="ghost" size="icon" className="absolute end-1 top-1/2 -translate-y-1/2 text-muted-foreground [&_.ico]:size-4"
                onClick={() => setShowPw(s => !s)}
                aria-label={showPw ? 'Hide password' : 'Show password'} title={showPw ? 'Hide password' : 'Show password'}>
                <Icon name={showPw ? 'eyeoff' : 'eye'}/>
              </Button>
            </Field>

            {caps && <p className="-mt-2 text-footnote font-medium text-foreground" role="status">⇪ Caps Lock is on</p>}

            {/* No forgot-password flow by design (§8.6): a password is only rotated
                from an active session via change-password. Sessions persist in
                localStorage regardless — say so instead of a dead "Remember me". */}
            <p className="flex items-start gap-2 text-footnote text-muted-foreground [&_.ico]:mt-0.5 [&_.ico]:size-4 [&_.ico]:flex-none">
              <Icon name="shield"/><span>You’ll stay signed in on this device until you log out.</span>
            </p>

            {error && <FormAlert>{error}</FormAlert>}

            <Button type="submit" size="lg" className="mt-1 h-11 w-full" disabled={busy}>
              {busy && <Spinner/>}
              {busy ? 'Please wait…' : 'Sign in'}
            </Button>
          </form>

          {/* No social/SSO buttons until a real OAuth/SAML flow exists on the
              backend — dead demo buttons on the front door erode trust. */}
          <div className="mt-6 grid gap-3">
            <div className="flex items-center gap-3 text-footnote text-muted-foreground">
              <span className="h-px flex-1 bg-border"/>{signupText('newHere')}<span className="h-px flex-1 bg-border"/>
            </div>
            <Button asChild variant="secondary" size="lg" className="h-11 w-full">
              <Link to="/signup">{signupText('createAccount')}</Link>
            </Button>
          </div>
        </>
      )}
    </AuthFrame>
  )
}
