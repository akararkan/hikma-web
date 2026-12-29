/* Step 5 — username. Typed in any case, "@" optional. The shape is checked on the spot with the shared rules; once it is valid, a
   debounced (400 ms) call asks the server about the typed name plus a few suggestions in ONE request. Taken, reserved and held all
   read the same neutral "not available". Chips offer free names made from the person's name. Continue saves the name, which
   holds it for 10 minutes for this sign-up. */
import React from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { SignupShell } from '../../components/nibras/signup/SignupShell.jsx'
import { SessionGate } from '../../components/nibras/signup/SessionGate.jsx'
import { useSignupGuard } from '../../components/nibras/signup/useSignupGuard.js'
import { focusField } from '../../components/nibras/signup/focus.js'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { signup } from '@/api/signup.js'
import { normalizeUsername, seededRandom, usernameCandidates, validateUsername } from '@/lib/signup/index.js'
import { signupErrorText, useSignupText } from '@/lib/signupStrings'
import { BLOCKED_ROUTE, NOTICE_KEYS, ROUTES, clearSessionId, errorInfo, nextRoute, prevRoute, randomSeed, ruleKey } from '@/lib/signupFlow'
import { textmodText } from '../../lib/textmodStrings.js'

const ID = 'signup-username'
const DEBOUNCE_MS = 400

export function UsernamePage() {
  const { t } = useSignupText()
  const navigate = useNavigate()
  const guard = useSignupGuard('username')
  const back = () => navigate(prevRoute('username') || ROUTES.birthday)
  if (guard.status !== 'ready') return <SessionGate step="username" title={t('userTitle')} guard={guard} onBack={back}/>
  return <UsernameForm key={guard.sessionId} sessionId={guard.sessionId} session={guard.session} onBack={back}/>
}

function UsernameForm({ sessionId, session, onBack }) {
  const { t } = useSignupText()
  const navigate = useNavigate()
  const loc = useLocation()
  const [raw, setRaw] = React.useState(session.username || '')
  const [touched, setTouched] = React.useState(false)
  const [live, setLive] = React.useState({ state: 'idle' })       // idle | checking | available | unavailable | paused
  const [chips, setChips] = React.useState([])
  const [serverErr, setServerErr] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const seq = React.useRef(0)
  const notice = NOTICE_KEYS[loc.state?.notice]

  /* Six name-based candidates, made once. The seed is random per visit; the server returns only the FREE ones as suggestions. */
  const [seed] = React.useState(randomSeed)
  const candidates = React.useMemo(() => usernameCandidates(session.first || '', session.last || '', seededRandom(seed), 6), [session.first, session.last, seed])
  const rule = raw.trim() ? validateUsername(raw) : null
  const typed = rule?.ok ? rule.value : ''

  React.useEffect(() => {
    const mine = ++seq.current
    const ctrl = new AbortController()
    const run = async () => {
      if (typed) setLive({ state: 'checking' })
      try {
        const list = [typed, ...candidates.filter(c => c !== typed)].filter(Boolean).slice(0, 7)
        const res = await signup.checkUsername(sessionId, list, { signal: ctrl.signal })
        if (mine !== seq.current) return
        const bad = new Map((res?.unavailable || []).map(u => [u.username, u.why]))
        const free = Array.isArray(res?.suggestions) && res.suggestions.length ? res.suggestions : candidates.filter(c => !bad.has(c)).slice(0, 6)
        setChips(free.filter(c => c !== typed).slice(0, 6))
        if (typed) setLive(bad.has(typed) ? { state: 'unavailable', why: bad.get(typed) } : { state: 'available' })
      } catch (err) {
        if (mine !== seq.current || err?.name === 'AbortError') return
        const info = errorInfo(err)
        if (info.kind === 'expired') { clearSessionId(); navigate(ROUTES.phone, { replace: true, state: { notice: 'expired' } }); return }
        if (typed) setLive({ state: 'paused' })
      }
    }
    if (!typed) { setLive({ state: 'idle' }) }
    const id = setTimeout(run, typed ? DEBOUNCE_MS : 0)
    return () => { clearTimeout(id); ctrl.abort() }
  }, [typed, sessionId, candidates, navigate])

  const showRule = rule && !rule.ok && (touched || rule.code !== 'too_short')
  const ruleText = showRule ? t(ruleKey('user', rule.code)) : ''
  /* `why: 'not_allowed'` is the moderation rule on a name (text moderation v2): "This name can't be used", not "taken". Nothing else is said. */
  const unavailableText = live.state === 'unavailable' ? (live.why === 'not_allowed' ? textmodText('mod.blockName') : t('check.taken')) : ''
  const error = serverErr || ruleText || unavailableText
  const errors = (serverErr || (touched && (ruleText || unavailableText))) ? [{ field: ID, message: error }] : []
  const status = !error && live.state === 'checking' ? t('userChecking')
    : !error && live.state === 'available' ? t('userAvailable', { name: typed })
    : !error && live.state === 'paused' ? t('userPaused') : ''

  const submit = async (ev) => {
    ev.preventDefault()
    if (busy) return
    setTouched(true); setServerErr('')
    const r = validateUsername(raw)
    if (!raw.trim()) { setServerErr(t('user.empty')); focusField(ID); return }
    if (!r.ok) { focusField(ID); return }
    if (live.state === 'unavailable') { focusField(ID); return }
    setBusy(true)
    try {
      await signup.saveUsername(sessionId, r.value)
      navigate(nextRoute('username') || ROUTES.secure)
    } catch (err) {
      const info = errorInfo(err)
      if (info.kind === 'expired') { clearSessionId(); navigate(ROUTES.phone, { replace: true, state: { notice: 'expired' } }); return }
      if (info.kind === 'blocked') { clearSessionId(); navigate(BLOCKED_ROUTE, { replace: true }); return }
      setServerErr(signupErrorText(info, t))
      if (info.kind === 'username_taken') setLive({ state: 'unavailable', why: 'taken' })
      focusField(ID)
    } finally { setBusy(false) }
  }

  const pick = (name) => { setRaw(name); setServerErr(''); setTouched(false); document.getElementById(ID)?.focus() }

  return (
    <SignupShell step="username" title={t('userTitle')} lede={t('userLede')} notice={notice ? t(notice) : ''} errors={errors} onBack={onBack}>
      <form onSubmit={submit} noValidate className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor={ID} className="text-sm font-medium">{t('userLabel')}</Label>
          <div className="relative" dir="ltr">
            <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 start-3 grid place-items-center text-muted-foreground">@</span>
            <Input id={ID} className="h-11 rounded-lg ps-8" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="text" maxLength={40} autoFocus
              placeholder={t('userPlaceholder')} value={raw} aria-invalid={error ? true : undefined} aria-describedby={`${ID}-status`}
              onChange={e => { setRaw(e.target.value); setServerErr('') }} onBlur={() => raw.trim() && setTouched(true)}/>
          </div>
          <p id={`${ID}-status`} className={`min-h-5 text-footnote ${error ? 'text-danger' : live.state === 'available' ? 'text-success' : 'text-muted-foreground'}`} aria-live="polite">
            {error || status}
          </p>
        </div>

        {chips.length > 0 && (
          <div className="grid gap-2" role="group" aria-label={t('userSuggestions')}>
            <p className="text-footnote font-medium text-muted-foreground">{t('userSuggestions')}</p>
            <div className="flex flex-wrap gap-2" dir="ltr">
              {chips.map(c => (
                <Button key={c} type="button" variant="outline" size="sm" className="h-11 px-4" onClick={() => pick(normalizeUsername(c))} aria-label={t('userUseSuggestion', { name: c })}>@{c}</Button>
              ))}
            </div>
          </div>
        )}

        <Button type="submit" size="lg" className="h-11 w-full" disabled={busy}>{busy ? t('working') : t('continue')}</Button>
      </form>
    </SignupShell>
  )
}
