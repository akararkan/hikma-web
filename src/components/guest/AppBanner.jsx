/* A small, dismissible "open the app" banner for visitors (docs/guest/BRIEF.md 4.7: never a full-page interstitial, never covering content).
   It sits in the normal flow above the page (not fixed over it), says one line and has two controls. Shown only to a visitor on a
   mobile-width browser; the dismissal is remembered in localStorage (lib/guest/appBanner.js). The link is the Universal Link of the item
   that is open, so a phone with the app installed opens the app on the same item and any other browser keeps the web page. */
import React from 'react'
import { useLocation } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useIsMobile } from '@/hooks/use-mobile'
import { Icon } from '../ui.jsx'
import { useGuestText } from '../../lib/guestStrings.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { showBanner, readDismissed, rememberDismissed, universalLinkFor } from '../../lib/guest/appBanner.js'

const store = () => { try { return localStorage } catch { return null } }

export function AppBanner() {
  const { t } = useGuestText()
  const { signedIn } = useAuth()
  const loc = useLocation()
  const narrow = useIsMobile()
  const [dismissedAt, setDismissedAt] = React.useState(() => readDismissed(store()))
  const [now] = React.useState(() => Date.now())     // read once: the banner is decided when the page opens
  if (!showBanner({ signedIn, narrow, dismissedAt, now })) return null
  const href = universalLinkFor(typeof window !== 'undefined' ? window.location.origin : '', loc.pathname)
  const dismiss = () => { const now = Date.now(); rememberDismissed(store(), now); setDismissedAt(now) }
  return (
    <aside className="nb flex items-center gap-3 border-b border-border bg-muted px-3 py-2 text-sm text-foreground" aria-label={t('banner.text')} data-app-banner="">
      <span className="min-w-0 flex-1 truncate">{t('banner.text')}</span>
      {href && <Button asChild size="sm" variant="secondary" className="h-9 cursor-pointer font-semibold"><a href={href}>{t('banner.open')}</a></Button>}
      <button type="button" onClick={dismiss} aria-label={t('banner.dismiss')}
        className="grid size-11 flex-none cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-4">
        <Icon name="close"/>
      </button>
    </aside>
  )
}
