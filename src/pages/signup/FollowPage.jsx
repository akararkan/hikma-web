/* Step 10 — "Follow accounts to start". The server builds the list (GET /me/starter-follows: contacts first, then your topics,
   then popular accounts, never one you follow or block). Each row has its own Follow button; there is no "Follow all". The hint
   "follow 5" is only a hint: Continue and Skip are always there, even when the list cannot be loaded. */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { SignupShell } from '../../components/nibras/signup/SignupShell.jsx'
import { AccountRow } from '../../components/nibras/onboarding/AccountRow.jsx'
import { leaveStep } from '../../components/nibras/onboarding/leaveStep.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/api/index.js'
import { cleanStarter, personFromCard, starterReason, stepBefore, skipsContacts } from '@/lib/onboardFlow'
import { useOnboardText } from '@/lib/onboardStrings'

export function FollowPage() {
  const { t } = useOnboardText()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [state, setState] = React.useState({ status: 'loading' })
  const [tick, setTick] = React.useState(0)
  const [followed, setFollowed] = React.useState(() => new Set())
  const [busy, setBusy] = React.useState(false)
  const [minor, setMinor] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    setState({ status: 'loading' })
    api.onboarding.starterFollows().then(list => { if (alive) setState({ status: 'ready', items: cleanStarter(list) }) })
      .catch(() => { if (alive) setState({ status: 'error' }) })
    return () => { alive = false }
  }, [tick])
  /* Back goes to the contacts page, except for a minor who never had one (the status call is best effort). */
  React.useEffect(() => {
    let alive = true
    api.onboarding.contactsStatus().then(s => { if (alive) setMinor(skipsContacts(s?.ageGroup)) }).catch(() => {})
    return () => { alive = false }
  }, [])

  const onState = React.useCallback((id, on) => {
    setFollowed(prev => {
      if (prev.has(id) === !!on) return prev
      const next = new Set(prev); on ? next.add(id) : next.delete(id); return next
    })
  }, [])

  const next = async () => {
    if (busy) return
    setBusy(true)
    try { navigate((await leaveStep('follow')).to) } finally { setBusy(false) }
  }
  const back = () => navigate(minor ? stepBefore('contacts') : stepBefore('follow'), { state: { dir: 'back' } })
  const n = followed.size

  return (
    <SignupShell step="follow" title={t('folTitle')} lede={t('folLede')} onBack={back}>
      <div className="grid gap-4">
        <p role="status" aria-live="polite" className="text-footnote font-medium text-muted-foreground">{n > 0 ? t('folCount', { n }) : t('folCountNone')} · {t('folHint')}</p>

        {state.status === 'loading' ? (
          <div className="grid gap-3" role="status" aria-label={t('loading')}>
            {Array.from({ length: 5 }, (_, i) => <div key={i} className="flex items-center gap-3"><Skeleton className="size-11 rounded-full"/><div className="grid flex-1 gap-1.5"><Skeleton className="h-3.5 w-1/2"/><Skeleton className="h-3 w-1/3"/></div><Skeleton className="h-9 w-24 rounded-pill"/></div>)}
          </div>
        ) : null}
        {state.status === 'error' ? (
          <div className="grid gap-3">
            <p role="alert" className="text-sm text-danger">{t('folLoadFailed')}</p>
            <Button type="button" variant="outline" size="lg" className="h-11 w-full" onClick={() => setTick(x => x + 1)}>{t('tryAgain')}</Button>
          </div>
        ) : null}
        {state.status === 'ready' && state.items.length === 0 ? <p className="text-sm text-muted-foreground">{t('folEmpty')}</p> : null}
        {state.status === 'ready' && state.items.length > 0 ? (
          <ul aria-label={t('folList')} className="grid divide-y divide-separator">
            {state.items.map(item => {
              const r = starterReason(item, t)
              /* The list never holds an account you already follow, so the rows start as "Follow" without 30 status calls. */
              const seed = ['NONE', 'FOLLOWING', 'REQUESTED', 'FOLLOWS_YOU', 'MUTUAL'].includes(item.card?.followStatus) ? item.card.followStatus : 'NONE'
              return <AccountRow key={item.userId} person={personFromCard({ ...item.card, id: item.card?.id ?? item.userId })} reason={t(r.key, r.vars)} isPrivate={!!item.card?.isPrivate}
                privateLabel={t('folPrivate')} meId={user?.id} seed={seed} onState={onState}/>
            })}
          </ul>
        ) : null}

        <div className="grid gap-2">
          <Button type="button" size="lg" className="h-11 w-full" disabled={busy} onClick={next}>{t('folContinue')}</Button>
          <Button type="button" variant="ghost" size="lg" className="h-11 w-full" disabled={busy} onClick={next}>{t('folSkip')}</Button>
        </div>
      </div>
    </SignupShell>
  )
}
