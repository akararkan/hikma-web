/* "This content isn't available" — the ONE screen for hidden, private, removed, minor, flagged, opted-out and never-existed
   (docs/guest/BRIEF.md 4.1, 5.1, E1): the same words for every reason, so a stranger cannot learn why. A Watch reels button. Square. */
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Icon } from '../ui.jsx'
import { useGuestText } from '../../lib/guestStrings.js'

export function NotAvailable() {
  const navigate = useNavigate()
  const { t } = useGuestText()
  return (
    <div className="nb mx-auto grid min-h-[60dvh] w-full max-w-md place-items-center px-4 py-10">
      <div className="flex w-full flex-col items-center gap-3 rounded-card border border-border bg-card p-6 text-center" role="status">
        <span className="grid size-12 place-items-center rounded-full bg-muted text-foreground [&_.ico]:size-5" aria-hidden="true"><Icon name="lock"/></span>
        <h1 className="text-xl font-bold text-foreground">{t('unavailable.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('unavailable.body')}</p>
        <Button type="button" className="mt-2 h-11 cursor-pointer px-6 font-semibold" onClick={() => navigate('/reels')}>{t('unavailable.watch')}</Button>
      </div>
    </div>
  )
}
