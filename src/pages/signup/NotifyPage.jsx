/* Step 11 — "Stay in the loop". Explains what notifications are for, and asks the BROWSER only when the person presses the
   button (a browser allows the question only after a click anyway). A "no" is remembered in localStorage and never asked again;
   "Not now" is not a no and asks nothing. This page asks for the browser's permission to show alerts while Nibras is open (the
   same permission the Settings > Notifications matrix uses). Registering this device for push while Nibras is closed is done in
   Settings > Notifications > Push devices, which needs a service worker; the page says so instead of doing it silently.
   Finish stores 'done' and goes home. */
import React from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { SignupShell } from '../../components/nibras/signup/SignupShell.jsx'
import { leaveStep } from '../../components/nibras/onboarding/leaveStep.js'
import { Icon } from '../../components/ui.jsx'
import { Button } from '@/components/ui/button'
import { ensurePermission, permissionState } from '@/lib/desktopNotify'
import { notifDenied, notifView, rememberNotifDenied, stepBefore } from '@/lib/onboardFlow'
import { useOnboardText } from '@/lib/onboardStrings'

export function NotifyPage() {
  const { t } = useOnboardText()
  const navigate = useNavigate()
  const [permission, setPermission] = React.useState(() => permissionState())
  const [asking, setAsking] = React.useState(false)
  const [dismissed, setDismissed] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [denied, setDenied] = React.useState(() => notifDenied())
  const view = notifView({ permission, denied })

  const ask = async () => {
    if (asking || view !== 'ask') return
    setAsking(true); setDismissed(false)
    try {
      const res = await ensurePermission()
      setPermission(res)
      if (res === 'denied') { rememberNotifDenied(); setDenied(true) }
      else if (res !== 'granted') setDismissed(true)     // the box was closed without an answer: not a "no", nothing is remembered
    } finally { setAsking(false) }
  }
  const finish = async () => {
    if (busy) return
    setBusy(true)
    try { navigate((await leaveStep('notifications')).to, { replace: true }) } finally { setBusy(false) }
  }

  return (
    <SignupShell step="notifications" title={t('notTitle')} lede={t('notLede')} onBack={() => navigate(stepBefore('notifications'), { state: { dir: 'back' } })}>
      <div className="grid gap-5">
        <ul className="grid gap-2 text-sm text-foreground [&_.ico]:mt-0.5 [&_.ico]:size-4 [&_.ico]:flex-none">
          {['notPoint1', 'notPoint2', 'notPoint3'].map(k => <li key={k} className="flex items-start gap-2"><Icon name="bell"/><span>{t(k)}</span></li>)}
        </ul>

        <div role="status" aria-live="polite" className="grid gap-2 text-sm text-muted-foreground">
          {view === 'granted' ? <><p className="text-foreground">{t('notOn')}</p><p>{t('notOnPush')} <Link to="/settings/notifications" target="_blank" rel="noopener noreferrer" className="rounded-sm font-medium text-link underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">{t('notSettings')}</Link></p></> : null}
          {view === 'denied' ? <p>{t('notDenied')}</p> : null}
          {view === 'unsupported' ? <p>{t('notUnsupported')}</p> : null}
          {view === 'ask' && dismissed ? <p>{t('notDismissed')}</p> : null}
        </div>

        <div className="grid gap-2">
          {view === 'ask' ? (
            <>
              <Button type="button" size="lg" className="h-11 w-full" disabled={asking || busy} autoFocus onClick={ask}>{asking ? t('notAsking') : t('notTurnOn')}</Button>
              <Button type="button" variant="ghost" size="lg" className="h-11 w-full" disabled={asking || busy} onClick={finish}>{t('notNotNow')}</Button>
            </>
          ) : (
            <Button type="button" size="lg" className="h-11 w-full" disabled={busy} autoFocus onClick={finish}>{t('notFinish')}</Button>
          )}
        </div>
      </div>
    </SignupShell>
  )
}
