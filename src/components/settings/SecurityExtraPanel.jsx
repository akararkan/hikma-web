/* =========================================================
   Settings v2 — security extras: the security checkup score,
   TOTP two-factor enrolment (QR + one-time recovery codes),
   email verification, and phone binding. Step-up-guarded
   calls go through runStepUp; everything renders on the
   stx-* vocabulary.
   ========================================================= */
import React from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useNavigate } from 'react-router-dom'
import { loadQr } from '../../lib/qr.js'
import { Icon, showToast } from '../ui.jsx'
import { uiConfirm } from './dialogs.jsx'
import { Loader, ErrorState } from './shared.jsx'
import { api } from '../../api/index.js'
import { saveBlob } from '../../api/http.js'
import { errorText, cooldownSecondsFrom } from '../../api/errors.js'
import { COUNTRIES, dialOf, flagOf } from '../../lib/dialCodes.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { SetCard, ControlRow, runStepUp, copyText, humanEnum } from './shared.jsx'

/* Every OTP in this file travels by EMAIL — there is no SMS gateway — so both
   the email card and the phone card tell the user which inbox to check.
   "a.tahir@example.com" → "a***@example.com": enough to say where the code
   went without printing a whole address into a toast. */
const maskEmail = (email) => {
  const [local, domain] = String(email || '').split('@')
  if (!domain) return 'your account email'
  return `${local.slice(0, 1)}***@${domain}`
}

/* ---------- security checkup ---------- */

const LEVEL_COPY = {
  LOW: 'Your account is at risk — work through the items below.',
  MEDIUM: 'Some protections are missing — see the items below.',
  HIGH: 'Your account is well protected.',
  EXCELLENT: 'Everything checks out — nothing to do here.',
}

/* The ring prints the level, and LOW/HIGH read as a measurement rather than a
   verdict — the user is being told how they are doing, not shown an enum. */
const LEVEL_LABEL = { LOW: 'At risk', MEDIUM: 'Fair', HIGH: 'Strong', EXCELLENT: 'Excellent' }

/* SecurityScoreService emits stable per-check keys precisely so a client can
   route the user to the fix (SecurityScoreService.java: two_factor / recovery /
   email_verified / recent_review). `recovery` and `email_verified` both point
   at the verify-email card BY DESIGN — the backend scores one flag twice
   (email IS the recovery channel), so the two rows clear together the moment
   it flips and can never disagree. */
const SCORE_ACTION = {
  two_factor: { label: 'Set up 2FA', to: '/settings/security#two-factor' },
  recovery: { label: 'Verify email', to: '/settings/security#verify-email' },
  email_verified: { label: 'Verify email', to: '/settings/security#verify-email' },
  recent_review: { label: 'Review sessions', to: '/settings/sessions#sessions' },
}

export function SecurityScorePanel() {
  const navigate = useNavigate()
  const [data, setData] = React.useState(null)
  const [error, setError] = React.useState(false)
  const [tick, setTick] = React.useState(0)

  React.useEffect(() => {
    let alive = true
    setError(false)
    api.settings.safety.score()
      .then(d => { if (alive) setData(d || { score: 0, level: 'LOW', items: [] }) })
      .catch(() => { if (alive) setError(true) })
    return () => { alive = false }
  }, [tick])

  /* Verifying an email moves TWO checklist rows and the headline number at
     once — a stale 50/100 next to a freshly verified address is the most
     visible way to get this wrong. The verify-email card fires this event;
     re-running the same `tick` the retry button uses keeps one refresh path. */
  React.useEffect(() => {
    const bump = () => setTick(t => t + 1)
    window.addEventListener('ika:security-score-refresh', bump)
    return () => window.removeEventListener('ika:security-score-refresh', bump)
  }, [])

  /* Two-factor is a card on THIS tab, so a plain navigate() would leave the
     #hash unchanged and the page's anchor effect would never re-fire. Scroll
     whatever is already mounted; only navigate when the target is elsewhere. */
  const goFix = (to) => {
    const el = document.getElementById(to.split('#')[1] || '')
    if (!el) { navigate(to); return }
    el.scrollIntoView({ block: 'start', behavior: 'smooth' })
    el.focus({ preventScroll: true })
  }

  return (
    <SetCard id="security-score" icon="award" title="Security checkup"
      sub="A quick read on how well this account is protected, with what to fix next.">
      {error ? (
        <ErrorState message="Could not load your security checkup" onRetry={() => { setData(null); setTick(t => t + 1) }}/>
      ) : data === null ? (
        <Loader/>
      ) : (
        <>
          <div className="stx-score">
            <div className="stx-score-num" data-level={data.level} style={{ '--pct': data.score }}>
              <i><b>{data.score}</b><small>{LEVEL_LABEL[data.level] || humanEnum(data.level)}</small></i>
            </div>
            <div className="text-muted-foreground text-sm" style={{ flex: 1, minWidth: 200 }}>
              {LEVEL_COPY[data.level] || 'Review the items below.'}
            </div>
          </div>
          {(data.items || []).map(it => {
            const act = !it.passed ? SCORE_ACTION[it.key] : null
            return (
              <div key={it.key} className={'stx-check ' + (it.passed ? 'pass' : 'fail')}>
                <span className="stx-check-ic"><Icon name={it.passed ? 'check' : 'alert'}/></span>
                <div className="stx-check-body">
                  <b>{it.label}</b>
                  {it.recommendation && <small>{it.recommendation}</small>}
                </div>
                {act && (
                  <Button type="button" variant="outline" size="sm" onClick={() => goFix(act.to)}>
                    {act.label}
                  </Button>
                )}
              </div>
            )
          })}
        </>
      )}
    </SetCard>
  )
}

/* ---------- recovery codes (shown once) ---------- */

function CodesReveal({ codes, onDone }) {
  /* saveBlob keeps the object URL alive past the click — Safari processes it
     asynchronously, and a revoked blob means these one-time codes never save. */
  const download = () => saveBlob({
    blob: new Blob([codes.join('\n') + '\n'], { type: 'text/plain' }),
    filename: 'ika-recovery-codes.txt',
  }, 'ika-recovery-codes.txt')
  return (
    <div style={{ marginTop: 12 }}>
      <div className="stx-codes">
        {codes.map(c => <span key={c} className="stx-code">{c}</span>)}
      </div>
      <div className="stx-note warn">
        <Icon name="alert"/>
        {/* These are redeemable for real now: POST /auth/login/2fa takes a
            recovery code in the same field as the 6-digit code, so this copy
            can promise the way back in that it always implied. */}
        <span>
          These codes are shown only once. Save them somewhere safe — if you lose your authenticator app,
          each one signs you in once, in place of the 6-digit code.
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-separator py-3 first:border-t-0">
        <Button variant="outline" size="sm" onClick={() => copyText(codes.join('\n'), 'Recovery codes copied')}><Icon name="copy" className="xs"/>Copy all</Button>
        <Button variant="outline" size="sm" onClick={download}><Icon name="download" className="xs"/>Download .txt</Button>
        <Button variant="ghost" size="sm" onClick={onDone}>Done</Button>
      </div>
    </div>
  )
}

/* ---------- two-factor authentication ----------
   Wire truth the copy in here has to respect: 2FA is now a real LOGIN gate. A
   correct password on an enrolled account issues no session at all — /auth/login
   answers with a 5-minute mfaToken and the client must redeem it at
   /auth/login/2fa with a TOTP or recovery code (see pages/AuthPage.jsx). It is
   still the step-up factor as well.

   Two consequences for this panel:
   · turning 2FA ON is itself step-up-guarded (POST /2fa/setup calls
     requireRecentStepUp), so `begin` runs through runStepUp exactly like
     disable and regenerate do. The global StepUpHost would also catch the 403,
     but going through runStepUp keeps the prompt's copy specific to this card;
   · the recovery codes shown at enrolment are the ONLY way back in without the
     authenticator, so losing them and the phone means an admin reset. */

export function TwoFactorPanel() {
  /* Hand-rolled label association rather than <Field>: the label sits above a
     row that also holds a button, so Field's label+control div can't wrap it
     without moving the button. Same id/htmlFor contract Field emits. */
  const totpId = React.useId()
  const [status, setStatus] = React.useState(null)       // {enabled, recoveryCodesRemaining}
  const [error, setError] = React.useState(false)
  const [tick, setTick] = React.useState(0)
  const [enrol, setEnrol] = React.useState(null)         // {provisioningUri, secret}
  const [code, setCode] = React.useState('')
  const [codes, setCodes] = React.useState(null)         // freshly issued recovery codes
  const [busy, setBusy] = React.useState(false)
  const canvasRef = React.useRef(null)

  React.useEffect(() => {
    let alive = true
    setError(false)
    api.security.twofa.status()
      .then(s => { if (alive) setStatus(s || { enabled: false, recoveryCodesRemaining: 0 }) })
      .catch(() => { if (alive) setError(true) })
    return () => { alive = false }
  }, [tick])

  React.useEffect(() => {
    if (!enrol?.provisioningUri || !canvasRef.current) return
    const node = canvasRef.current
    loadQr().then(QRCode => QRCode.toCanvas(node, enrol.provisioningUri, {
      width: 296, margin: 1, color: { dark: '#002147', light: '#FFFFFF' },
    })).catch(() => showToast('Could not draw the QR code', 'err'))
  }, [enrol])

  const begin = async () => {
    setBusy(true)
    try {
      /* Step-up guarded: 2FA is off here, so the prompt can only offer the
         password route — a 6-digit "password" would be misrouted to the TOTP
         branch, and there is no authenticator to read a code from yet. */
      const res = await runStepUp(() => api.security.twofa.setup(), { twoFactor: false })
      if (!res) return
      setCode('')
      setEnrol(res)
    } catch (e) {
      if (e?.code === 'TWO_FA_ALREADY_ON') { showToast('Two-factor authentication is already on', 'warn'); setTick(t => t + 1) }
      else if (e?.status !== 429) showToast('Could not start setup', 'err')
    } finally { setBusy(false) }
  }

  const verify = async () => {
    if (busy) return   // Enter bypasses the disabled button; a double-press would submit twice
    const c = code.trim()
    if (!/^\d{6}$/.test(c)) { showToast('Enter the 6-digit code from your app', 'err'); return }
    setBusy(true)
    try {
      const res = await api.security.twofa.verify(c)
      const fresh = res?.codes || []
      setEnrol(null)
      setCode('')
      setStatus(s => ({ enabled: true, recoveryCodesRemaining: fresh.length || s?.recoveryCodesRemaining || 0 }))
      if (fresh.length) setCodes(fresh)
      showToast('Two-factor authentication is on')
    } catch (e) {
      if (e?.code === 'TWO_FA_INVALID') showToast('That code didn’t match — try again', 'err')
      else if (e?.code === 'TWO_FA_NOT_STARTED') { showToast('Setup expired — start again', 'warn'); setEnrol(null); setCode('') }
      else if (e?.status !== 429) showToast('Could not verify the code', 'err')
    } finally { setBusy(false) }
  }

  const regenerate = async () => {
    const yes = await uiConfirm({
      title: 'Regenerate recovery codes?',
      message: 'A new set of 10 codes will be issued. Your old codes stop working immediately.',
      confirmLabel: 'Regenerate',
      icon: 'refresh',
    })
    if (!yes) return
    try {
      /* The prompt only offers the "or a 6-digit code" route when 2FA is on —
         with it off, a six-digit password would be misrouted to the TOTP branch
         and rejected. */
      const res = await runStepUp(() => api.security.twofa.regenerateRecovery(), { twoFactor: !!status?.enabled })
      if (!res) return
      const fresh = res.codes || []
      setCodes(fresh)
      setStatus(s => ({ ...s, recoveryCodesRemaining: fresh.length }))
      showToast('New recovery codes issued')
    } catch { showToast('Could not regenerate the codes', 'err') }
  }

  const turnOff = async () => {
    const yes = await uiConfirm({
      title: 'Turn off two-factor authentication?',
      message: 'Signing in will need only your password, and your recovery codes stop working immediately.',
      confirmLabel: 'Turn off',
      danger: true,
      icon: 'lock',
    })
    if (!yes) return
    try {
      const ok = await runStepUp(async () => { await api.security.twofa.disable(); return true }, { twoFactor: true })
      if (!ok) return
      setStatus({ enabled: false, recoveryCodesRemaining: 0 })
      setCodes(null)
      showToast('Two-factor authentication is off')
    } catch { showToast('Could not turn off 2FA', 'err') }
  }

  return (
    <SetCard id="two-factor" icon="lock" title="Two-factor authentication"
      sub="A rotating 6-digit code from an authenticator app, asked for every time you sign in — and to confirm sensitive account changes.">
      {error ? (
        <ErrorState message="Could not load your 2FA status" onRetry={() => { setStatus(null); setTick(t => t + 1) }}/>
      ) : status === null ? (
        <Loader/>
      ) : enrol ? (
        <div className="stx-qr">
          <div className="stx-qr-box"><canvas ref={canvasRef}/></div>
          <div className="stx-qr-side">
            <p className="text-muted-foreground text-sm">Scan the code with your authenticator app (Google Authenticator, Aegis, 1Password), or type the secret in manually.</p>
            <div className="stx-plate">
              <code>{enrol.secret}</code>
              <Button variant="ghost" size="sm" onClick={() => copyText(enrol.secret, 'Secret copied')}><Icon name="copy" className="xs"/>Copy</Button>
            </div>
            <label className="field-label" htmlFor={totpId} style={{ marginTop: 12 }}>6-digit code</label>
            <Input id={totpId} inputMode="numeric" maxLength={6} autoComplete="one-time-code"
              placeholder="000000" value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
              onKeyDown={e => { if (e.key === 'Enter') verify() }}/>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-separator py-3 first:border-t-0">
              <Button size="sm" disabled={busy || code.trim().length !== 6} onClick={verify}><Icon name="check" className="xs"/>Verify</Button>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setEnrol(null); setCode('') }}>Cancel</Button>
            </div>
          </div>
        </div>
      ) : status.enabled ? (
        <>
          <ControlRow title="Status" desc="Signing in asks for your password and then a code from your authenticator app. The same code confirms sensitive actions, such as turning 2FA off.">
            <span className="stx-chip ok"><Icon name="check"/>On</span>
          </ControlRow>
          <ControlRow title="Recovery codes"
            desc={`${status.recoveryCodesRemaining ?? 0} unused ${(status.recoveryCodesRemaining ?? 0) === 1 ? 'code' : 'codes'} left. Each one signs you in once if your authenticator is unavailable — without them and the app, only an administrator can restore access.`}>
            <Button variant="outline" size="sm" onClick={regenerate}><Icon name="refresh" className="xs"/>Regenerate recovery codes</Button>
          </ControlRow>
          {codes && <CodesReveal codes={codes} onDone={() => setCodes(null)}/>}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-separator py-3 first:border-t-0">
            <Button variant="outline" size="sm" className="border-destructive/40 text-danger hover:bg-danger-soft hover:text-danger dark:border-destructive/50" onClick={turnOff}>Turn off</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-muted-foreground text-sm">
            Adds a second step to every sign-in: your password, then a 6-digit code from an
            authenticator app (Google Authenticator, Authy, 1Password, Aegis). You’ll also get ten
            single-use recovery codes for the day your phone isn’t to hand. Setup takes about a minute.
          </p>
          {codes && <CodesReveal codes={codes} onDone={() => setCodes(null)}/>}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-separator py-3 first:border-t-0">
            <Button size="sm" disabled={busy} onClick={begin}><Icon name="shield" className="xs"/>Turn on 2FA</Button>
          </div>
        </>
      )}
    </SetCard>
  )
}

/* ---------- email verification ----------
   Worth building carefully: this one action is 50 of the 100 security-checkup
   points — it clears both "Account recovery configured" (30) and "Email
   address verified" (20), because both read the same emailVerifiedAt flag.
   Unlike the phone card the state IS readable back (/users/me carries
   isEmailVerified → me.emailVerified), so this card survives a reload. */

export function EmailVerifyPanel() {
  const uid = React.useId()                          // label/control pairs — see the note in TwoFactorPanel
  const { user, refreshUser } = useAuth()
  const [sent, setSent] = React.useState(false)
  const [code, setCode] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [cooldown, setCooldown] = React.useState(0)  // seconds until Send/Resend re-enables
  /* Local truth until the /users/me refetch lands — ALSO set on a 409
     EMAIL_ALREADY_VERIFIED, so a stale card flips green even if that refetch
     fails (otherwise Send would keep answering 409 into an unverified UI). */
  const [verifiedNow, setVerifiedNow] = React.useState(false)
  const [celebrate, setCelebrate] = React.useState(false)              // verified THIS session → green note
  const [noEmail, setNoEmail] = React.useState(false)                  // 400 EMAIL_MISSING — the phone-primary seam

  const verified = verifiedNow || !!user?.emailVerified
  const email = user?.email || ''

  /* Sends are scarce (3 per account/hour, 10 per IP/hour) — same cooldown
     discipline as the phone card: sit out 30s after every send, and stretch
     the timer to the server's own retryAfterSeconds on a 429. Four taps of
     Resend would otherwise lock the account out for the rest of the hour. */
  const coolingDown = cooldown > 0
  React.useEffect(() => {
    if (!coolingDown) return
    const t = setInterval(() => setCooldown(s => (s > 1 ? s - 1 : 0)), 1000)
    return () => clearInterval(t)
  }, [coolingDown])

  /* Two checkup rows and the headline score all read this one flag, so both
     refreshes go out together: refetch /users/me AND bump the score panel
     (it re-runs on its own `tick` — the event reuses that mechanism). */
  const settle = (fresh) => {
    setVerifiedNow(true)
    if (fresh) setCelebrate(true)
    setSent(false)
    setCode('')
    setCooldown(0)
    refreshUser()
    window.dispatchEvent(new CustomEvent('ika:security-score-refresh'))
  }

  const send = async () => {
    if (busy || cooldown > 0) return   // Enter bypasses the disabled button; resends are rate-limited
    setBusy(true)
    try {
      await api.security.email.request()
      setSent(true)
      setCode('')
      setCooldown(30)
      /* 202 means the code was GENERATED — delivery is async. And the first
         mail from a new sender is exactly the one spam filters eat, so say so
         up front rather than after the "it never arrived" complaint. */
      showToast(`We emailed a code to ${maskEmail(email)} — check spam if it doesn't arrive`)
    } catch (e) {
      /* Already verified = the UI was stale, not a failure to report: flip to
         the green state and refetch. */
      if (e?.code === 'EMAIL_ALREADY_VERIFIED') settle(false)
      else if (e?.code === 'EMAIL_MISSING') setNoEmail(true)
      else if (e?.status === 429) setCooldown(cooldownSecondsFrom(e))   // http.js already toasted the "slow down" copy
      else showToast('Could not send the code', 'err')
    } finally { setBusy(false) }
  }

  const verify = async () => {
    if (busy) return   // Enter bypasses the disabled button; each submit burns one of only 5 attempts
    const c = code.trim()
    if (!/^\d{6}$/.test(c)) { showToast('Enter the 6-digit code from the email', 'err'); return }
    setBusy(true)
    try {
      await api.security.email.verify(c)
      settle(true)
      showToast('Email address verified')
    } catch (e) {
      /* One code covers wrong, expired AND already-used — only the server's
         message says which, so surface it instead of a fixed guess. */
      if (e?.code === 'OTP_INVALID') showToast(errorText(e, 'That code is wrong or has expired'), 'err')
      else if (e?.code === 'EMAIL_ALREADY_VERIFIED') settle(false)
      /* The ATTEMPT budget 429s too, not just sends — honor the server's
         retryAfterSeconds here as well, or the buttons re-enable the moment
         http.js's toast fades and every tap burns more of the hourly budget. */
      else if (e?.status === 429) setCooldown(cooldownSecondsFrom(e))
      else showToast('Could not verify the code', 'err')
    } finally { setBusy(false) }
  }

  return (
    <SetCard id="verify-email" icon="mail" title="Verify your email"
      sub="Confirm the address on your account. It's how the account is recovered, and it clears two security-checkup items at once.">
      {verified ? (
        <ControlRow title={email || 'Your email address'}
          desc="Verified email on this account — it receives sign-in alerts and is your way back in if you lose access.">
          <span className="stx-chip ok"><Icon name="check"/>Verified</span>
        </ControlRow>
      ) : noEmail ? (
        <p className="text-muted-foreground text-sm">There is no email address on this account to verify.</p>
      ) : (
        <>
          <ControlRow title={email || 'Your email address'}
            desc="Not verified yet. We'll email a 6-digit code to this address — there's nothing to type in first, because the code can only go to the address already on the account.">
            <Button variant="outline" size="sm" disabled={busy || cooldown > 0} onClick={send}>
              <Icon name="send" className="xs"/>
              {cooldown > 0 ? `Resend in ${cooldown}s` : sent ? 'Resend code' : 'Send code'}
            </Button>
          </ControlRow>
          {sent && (
            <>
              <label className="field-label" htmlFor={`${uid}-code`} style={{ marginTop: 12 }}>Verification code</label>
              <div className="flex gap-2">
                <Input id={`${uid}-code`} style={{ flex: 1 }} inputMode="numeric" maxLength={6} autoComplete="one-time-code"
                  placeholder="000000" value={code}
                  onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
                  onKeyDown={e => { if (e.key === 'Enter') verify() }}/>
                <Button size="sm" disabled={busy || code.trim().length !== 6} onClick={verify}>
                  <Icon name="check" className="xs"/>Verify
                </Button>
              </div>
              {/* 15 minutes — NOT the phone card's 5. New accounts are sent a
                  code at registration, so a fresh signup may already have one
                  waiting before this card is ever opened. */}
              <p className="text-muted-foreground text-xs" style={{ marginTop: 6 }}>
                The code expires in 15 minutes and allows 5 attempts. Nothing arriving? Check your spam
                folder — and a new account may already have a code waiting from sign-up.
              </p>
            </>
          )}
        </>
      )}
      {celebrate && (
        <div className="stx-note ok">
          <Icon name="check"/>
          <span>Your email is verified. Account recovery is configured, and your security checkup just cleared two items at once.</span>
        </div>
      )}
    </SetCard>
  )
}

/* ---------- phone binding ---------- */

export function PhonePanel() {
  const uid = React.useId()                              // label/control pairs — see the note in TwoFactorPanel
  const { user } = useAuth()                             // the code is EMAILED to the account address — show which inbox
  const [cc, setCc] = React.useState('IQ')           // picker country (iso2 — dials like +1 are shared)
  const [phone, setPhone] = React.useState('')
  const [code, setCode] = React.useState('')
  const [sent, setSent] = React.useState(false)
  const [bound, setBound] = React.useState(null)     // E.164 confirmed this session
  const [busy, setBusy] = React.useState(false)
  const [cooldown, setCooldown] = React.useState(0)  // seconds until Send/Resend re-enables
  /* The exact string the code was REQUESTED for. Verify must send the same
     string (the guide's rule), and the challenge belongs to that number even
     if the inputs are edited while the code screen is open. */
  const requestedRef = React.useRef('')

  /* Picker code + local part, OR the raw number when the user typed a full one
     (+… / 00…) — never both glued together: prefixing +964 onto an input that
     still carries its own prefix is exactly how the double-0 bug was made. The
     trunk 0 is stripped from the local part; the server is the authority on
     everything else. */
  const assembled = () => {
    const raw = phone.trim()
    if (/^(\+|00)/.test(raw)) return raw
    const local = raw.replace(/\D/g, '').replace(/^0/, '')
    return local ? `+${dialOf(cc)}${local}` : ''
  }
  /* Session-scoped ON PURPOSE. PhoneService writes phoneE164/phoneVerifiedAt on
     the User, but no response DTO exposes them (UserResponse has no phone key)
     and there is no GET on /security/phone — so a bound number is unreadable
     after a reload, and stashing a synthetic key on the cached /users/me
     payload would be wiped by the next me() refresh. */
  const current = bound

  /* Sends are scarce (3 per number/hour, 10 per IP/hour), so the button sits
     out a short cooldown after every send — a user hammering Resend would
     otherwise burn the whole hourly budget from one screen. A 429 stretches
     the same timer to the server's own retryAfterSeconds. */
  const coolingDown = cooldown > 0
  React.useEffect(() => {
    if (!coolingDown) return
    const t = setInterval(() => setCooldown(s => (s > 1 ? s - 1 : 0)), 1000)
    return () => clearInterval(t)
  }, [coolingDown])

  const send = async () => {
    if (busy || cooldown > 0) return   // Enter bypasses the disabled button; resends are rate-limited
    const p = assembled()
    if (!p) return
    /* Light check only — the server is the authority on validity. */
    if (p.replace(/\D/g, '').length < 8) { showToast('That doesn’t look like a valid phone number', 'err'); return }
    setBusy(true)
    try {
      await api.security.phone.request(p)
      requestedRef.current = p
      setSent(true)
      setCode('')
      setCooldown(30)
      /* 202 means the code was GENERATED — delivery is async. And it goes by
         EMAIL: there is no SMS gateway (OtpDeliveryService defaults to the
         account address), so name the inbox — showing the phone number here
         leaves the user staring at it for an SMS that never comes. */
      showToast(`We emailed a code to ${maskEmail(user?.email)} — it expires in 5 minutes`)
    } catch (e) {
      if (e?.code === 'PHONE_INVALID' || e?.code === 'PHONE_REQUIRED') showToast(errorText(e, 'That doesn’t look like a valid phone number'), 'err')
      else if (e?.status === 429) setCooldown(cooldownSecondsFrom(e))   // http.js already toasted the "slow down" copy
      else showToast('Could not send the code', 'err')
    } finally { setBusy(false) }
  }

  const verify = async () => {
    if (busy) return   // Enter bypasses the disabled button; each submit burns one of 5 OTP attempts
    const c = code.trim()
    if (!/^\d{6}$/.test(c)) { showToast('Enter the 6-digit code from the email', 'err'); return }
    setBusy(true)
    try {
      /* Show the CANONICAL number from the response, never what was typed —
         res.phone is the E.164 form the server actually saved. */
      const res = await api.security.phone.verify(requestedRef.current, c)
      setBound(res?.phone || requestedRef.current)
      setSent(false)
      setPhone('')
      setCode('')
      setCooldown(0)
      showToast('Phone number verified')
    } catch (e) {
      /* One code covers wrong, expired AND already-used — only the server's
         message says which, so surface it instead of a fixed guess. */
      if (e?.code === 'OTP_INVALID') showToast(errorText(e, 'That code is wrong or has expired'), 'err')
      /* One number, one account. Without this rule a single contact hash would
         resolve to several accounts and every synced address book would surface
         strangers — so the refusal is a feature, and it deserves its own copy
         rather than the generic "could not verify". */
      else if (e?.code === 'PHONE_ALREADY_BOUND') showToast('That number is already verified on another account', 'err')
      /* Attempt-budget 429: hold Resend for the server's own interval instead
         of re-enabling it the moment the global toast fades. */
      else if (e?.status === 429) setCooldown(cooldownSecondsFrom(e))
      else showToast('Could not verify the code', 'err')
    } finally { setBusy(false) }
  }

  /* Verifying a number now does something concrete: it writes the unkeyed
     IDENTITY_PHONE hash that contact matching joins on, so people who have this
     number saved can find the account (subject to the "Who can find me by my phone number"
     switch in Search & discovery). Signing in BY phone is still not a thing —
     OtpAuthController verifies a LOGIN code but mints no session — so the copy
     promises exactly one of the two. */
  return (
    <SetCard id="phone" icon="phone" title="Phone number"
      sub="Verify a number so people who already have it can find you. Signing in with your phone number isn’t available yet.">
      {current ? (
        <ControlRow title={current} desc="Verified phone on this account.">
          <span className="stx-chip ok"><Icon name="check"/>Verified</span>
        </ControlRow>
      ) : (
        <p className="text-muted-foreground text-sm">We can’t show a previously verified number here — verifying again simply replaces whatever is on file.</p>
      )}
      <label className="field-label" htmlFor={`${uid}-phone`} style={{ marginTop: 12 }}>{current ? 'New phone number' : 'Phone number'}</label>
      <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
        <select className="nbs-select" aria-label="Country code" value={cc} style={{ flex: '0 1 auto', width: 'auto', maxWidth: 180 }}
          onChange={e => setCc(e.target.value)}>
          {COUNTRIES.map(c => (
            <option key={c.iso2} value={c.iso2}>{flagOf(c.iso2)} {c.name} (+{c.dial})</option>
          ))}
        </select>
        <Input id={`${uid}-phone`} style={{ flex: 1, minWidth: 140 }} type="tel" inputMode="tel" autoComplete="tel"
          placeholder="750 123 4567" value={phone}
          onChange={e => setPhone(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') send() }}/>
        <Button variant="outline" size="sm" disabled={busy || cooldown > 0 || !phone.trim()} onClick={send}>
          <Icon name="send" className="xs"/>
          {cooldown > 0 ? `Resend in ${cooldown}s` : sent ? 'Resend code' : 'Send code'}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs" style={{ marginTop: 6 }}>
        Typed a full number starting with + or 00? It’s sent exactly as you wrote it — the country picker is ignored.
      </p>
      {sent && (
        <>
          <label className="field-label" htmlFor={`${uid}-otp`} style={{ marginTop: 12 }}>Verification code</label>
          <div className="flex gap-2">
            <Input id={`${uid}-otp`} style={{ flex: 1 }} inputMode="numeric" maxLength={6} autoComplete="one-time-code"
              placeholder="000000" value={code}
              onChange={e => setCode(e.target.value.replace(/\D/g, ''))}
              onKeyDown={e => { if (e.key === 'Enter') verify() }}/>
            <Button size="sm" disabled={busy || code.trim().length !== 6} onClick={verify}>
              <Icon name="check" className="xs"/>Verify
            </Button>
          </div>
          <p className="text-muted-foreground text-xs" style={{ marginTop: 6 }}>
            The code was emailed to {maskEmail(user?.email)} — not texted. It expires in 5 minutes and
            allows 5 attempts; check your spam folder if it hasn’t arrived.
          </p>
        </>
      )}
      {bound && (
        <div className="stx-note ok">
          <Icon name="check"/>
          <span>{bound} is now linked to your account, and people with it in their contacts can find you — unless you choose “Nobody” under Contacts and discoverability in Discovery.</span>
        </div>
      )}
    </SetCard>
  )
}
