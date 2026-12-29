/* Step 9 — "Find people you know". The web cannot read a phone book (contactsAction answers 'manual_only' here), so this page
   explains plainly what happens and offers the manual path: look up ONE number at a time, and choose who can find you by your
   number. Nothing is uploaded in bulk; nothing from this page is stored. A minor is not offered the step at all. */
import React from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { SignupShell } from '../../components/nibras/signup/SignupShell.jsx'
import { ContactLookup } from '../../components/nibras/onboarding/ContactLookup.jsx'
import { DiscoverabilityChoice } from '../../components/nibras/onboarding/DiscoverabilityChoice.jsx'
import { useContactsStatus } from '../../components/nibras/onboarding/useContactsStatus.js'
import { leaveStep } from '../../components/nibras/onboarding/leaveStep.js'
import { Icon } from '../../components/ui.jsx'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { contactsAction } from '@/lib/signup/index.js'
import { PERSONALIZE_ROUTES } from '@/lib/signupFlow'
import { skipsContacts, stepBefore } from '@/lib/onboardFlow'
import { useOnboardText } from '@/lib/onboardStrings'

export function ContactsPage() {
  const { t } = useOnboardText()
  const navigate = useNavigate()
  const loc = useLocation()
  const view = useContactsStatus()
  const [busy, setBusy] = React.useState(false)
  /* The web never has an address book. Asking the shared rule keeps this page in step with the apps. */
  const mode = contactsAction({ platform: 'web', status: 'unknown', explainerAccepted: true })

  /* A minor has no contacts step: pass through in the direction the person was going. */
  const minor = view.status === 'ready' && skipsContacts(view.data.ageGroup)
  React.useEffect(() => {
    if (!minor) return
    if (loc.state?.dir === 'back') navigate(PERSONALIZE_ROUTES.avatar, { replace: true })
    else leaveStep('contacts').then(next => navigate(next.to, { replace: true }))
  }, [minor, loc.state, navigate])

  const next = async () => {
    if (busy) return
    setBusy(true)
    try { navigate((await leaveStep('contacts')).to, { state: { dir: 'fwd' } }) } finally { setBusy(false) }
  }

  if (minor) return <SignupShell step="contacts" title={t('conTitle')} lede={t('conMinor')}><p role="status" className="sr-only">{t('loading')}</p></SignupShell>

  return (
    <SignupShell step="contacts" title={t('conTitle')} lede={t('conLede')} onBack={() => navigate(stepBefore('contacts'), { state: { dir: 'back' } })}>
      <div className="grid gap-5">
        <ul className="grid gap-2 text-sm text-foreground [&_.ico]:mt-0.5 [&_.ico]:size-4 [&_.ico]:flex-none">
          {['conPoint1', 'conPoint2', 'conPoint3'].map(k => <li key={k} className="flex items-start gap-2"><Icon name="check"/><span>{t(k)}</span></li>)}
        </ul>

        {mode === 'manual_only' ? <ContactLookup idPrefix="signup-lookup"/> : null}

        <Separator/>
        <DiscoverabilityChoice view={view} idPrefix="signup-disc"/>

        <p className="text-footnote text-muted-foreground">
          <Link to="/settings/discovery#contacts-discoverability" target="_blank" rel="noopener noreferrer"
            className="rounded-sm font-medium text-link underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('conManage')}</Link>
        </p>

        <div className="grid gap-2">
          <Button type="button" size="lg" className="h-11 w-full" disabled={busy} onClick={next}>{t('continue')}</Button>
          <Button type="button" variant="ghost" size="lg" className="h-11 w-full" disabled={busy} onClick={next}>{t('notNow')}</Button>
        </div>
      </div>
    </SignupShell>
  )
}
