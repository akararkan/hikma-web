/* The page a visitor gets at an account-only address (/chat, /profile, /activity, /notifications, /create, /settings, /saved, /cart …).
   docs/guest/BRIEF.md 4.2, 5.7, E20: a small page with the two buttons, status 200 in meaning (the address is NOT redirected to a login
   page, and a crawler gets the same thing), <meta name="robots" content="noindex">, and the way back is remembered: Create account and
   Log in write the address as the return path (canonical, checked by the rules) before they go. It sits in the page shell (the tab bar and the Watch reels button are one tap away). Square card; buttons keep the app's radius. */
import { Link, useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useGuestText } from '../../lib/guestStrings.js'
import { guestStore } from '../../lib/guest/guestStore.js'
import { returnToFor } from '../../lib/guest/paths.js'
import { useNoindex } from '../../lib/guest/useNoindex.js'

export function GatePage() {
  const { t } = useGuestText()
  const loc = useLocation()
  useNoindex()
  const remember = () => { guestStore.saveReturn(returnToFor(loc.pathname, loc.search)) }
  return (
    <>
      <div className="nb grid min-h-[70dvh] place-items-center px-4 py-10" data-guest-gate-page="">
        <section className="flex w-full max-w-sm flex-col gap-3 rounded-card border border-border bg-card p-6 text-center" aria-labelledby="gp-title">
          <h1 id="gp-title" className="text-xl font-bold text-foreground">{t('gatePage.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('gatePage.body')}</p>
          <div className="mt-2 flex flex-col gap-2">
            <Button asChild className="h-11 cursor-pointer font-semibold"><Link to="/signup" onClick={remember}>{t('gate.cta.signup')}</Link></Button>
            <Button asChild variant="secondary" className="h-11 cursor-pointer font-semibold"><Link to="/login" onClick={remember}>{t('gate.cta.login')}</Link></Button>
            <Button asChild variant="ghost" className="h-11 cursor-pointer font-medium"><Link to="/reels">{t('gatePage.watch')}</Link></Button>
          </div>
        </section>
      </div>
    </>
  )
}
