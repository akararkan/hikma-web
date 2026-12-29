/* Step 7 — "What do you want to see?". 24 topics, pick 3 to 10, and an optional closed "less of" list. Continue saves them
   (PUT /me/interests) and moves on; Skip ("show me popular posts") saves nothing; "Skip all remaining steps" ends the whole
   personalise phase. Nobody is trapped: every way out works without the topics loading. */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { SignupShell } from '../../components/nibras/signup/SignupShell.jsx'
import { InterestsPicker, InterestsSkeleton } from '../../components/nibras/onboarding/InterestsPicker.jsx'
import { useInterestData } from '../../components/nibras/onboarding/useInterestData.js'
import { leaveAll, leaveStep } from '../../components/nibras/onboarding/leaveStep.js'
import { Button } from '@/components/ui/button'
import { api } from '@/api/index.js'
import { checkInterests, onboardErrorInfo } from '@/lib/onboardFlow'
import { onboardErrorText, useOnboardText, topicLabel } from '@/lib/onboardStrings'
import { guestStore } from '@/lib/guest/guestStore.js'
import { pickWatchedTopics } from '@/lib/guest/watchedTopics.js'
import { useGuestText } from '@/lib/guestStrings.js'

export function InterestsPage() {
  const { t } = useOnboardText()
  const navigate = useNavigate()
  const data = useInterestData()
  const { t: g } = useGuestText()
  const [value, setValue] = React.useState({ more: [], less: [] })
  const [touched, setTouched] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState('')
  const working = React.useRef(false)

  /* The saved choice (if the person comes back to this page) fills the picker once. */
  const [filled, setFilled] = React.useState(false)
  if (data.status === 'ready' && !filled) { setFilled(true); setValue(data.saved) }

  const go = async (after) => {
    if (working.current) return
    working.current = true; setBusy(true)
    try { navigate((await after()).to) } finally { working.current = false; setBusy(false) }
  }

  const ready = data.status === 'ready'
  /* A person who watched reels before signing up may start from those topics (up to 8). It only fills the picker; they still choose. */
  const watched = React.useMemo(() => (ready ? pickWatchedTopics(guestStore.topics(), data.topics, (id) => topicLabel(id, t)) : []), [ready, data.topics, t])
  const check = ready ? checkInterests(value, data.topics) : { ok: false }

  const save = async (ev) => {
    ev.preventDefault()
    if (working.current) return
    setTouched(true); setError('')
    if (!check.ok) { setError(onboardErrorText({ key: check.key }, t)); return }
    working.current = true; setBusy(true)
    try {
      await api.onboarding.saveInterests(check.value)
      navigate((await leaveStep('interests')).to)
    } catch (err) {
      setError(onboardErrorText(onboardErrorInfo(err), t))
    } finally { working.current = false; setBusy(false) }
  }

  const errors = error ? [{ message: error }] : (touched && ready && !check.ok ? [{ message: t(check.key) }] : [])

  return (
    <SignupShell step="interests" title={t('intTitle')} lede={t('intLede')} errors={errors}>
      <form onSubmit={save} noValidate className="grid gap-5">
        {data.status === 'loading' ? <InterestsSkeleton/> : null}
        {data.status === 'error' ? (
          <div className="grid gap-3">
            <p role="alert" className="text-sm text-danger">{t('intLoadFailed')}</p>
            <Button type="button" variant="outline" size="lg" className="h-11 w-full" onClick={data.retry}>{t('tryAgain')}</Button>
          </div>
        ) : null}
        {ready && watched.length > 0 ? (
          <div className="grid gap-1">
            <Button type="button" variant="secondary" size="lg" className="h-11 w-full" onClick={() => { setValue(v => ({ more: watched, less: v.less.filter(x => !watched.includes(x)) })); setError('') }}>{g('interests.useWatched')}</Button>
            <p className="text-center text-footnote text-muted-foreground">{g('interests.watchedHint')}</p>
          </div>
        ) : null}
        {ready ? <InterestsPicker topics={data.topics} value={value} onChange={(v) => { setValue(v); setError('') }} idPrefix="signup-interests"/> : null}

        <div className="grid gap-2">
          <Button type="submit" size="lg" className="h-11 w-full" disabled={busy || !ready || !check.ok} aria-describedby="signup-interests-count">{busy ? t('saving') : t('intContinue')}</Button>
          <Button type="button" variant="ghost" size="lg" className="h-11 w-full" disabled={busy} onClick={() => go(() => leaveStep('interests'))}>{t('intSkip')}</Button>
          <Button type="button" variant="link" className="h-11 w-full text-footnote text-muted-foreground" disabled={busy} aria-describedby="signup-interests-skipall"
            onClick={() => go(leaveAll)}>{t('intSkipAll')}</Button>
          <p id="signup-interests-skipall" className="text-center text-footnote text-muted-foreground">{t('intSkipAllHint')}</p>
        </div>
      </form>
    </SignupShell>
  )
}
