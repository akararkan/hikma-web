/* In place of every composer for a visitor (comment box, reply box): one row, "Sign up to join the conversation", that opens the gate
   for the comment (or reply) action. Read-only comments stay readable above it. Square; the button keeps the app's radius. */
import { Button } from '@/components/ui/button'
import { requireAccount } from '../../lib/guest/requireAccount.js'
import { useGuestText } from '../../lib/guestStrings.js'

export function JoinRow({ target, action = 'comment', className = '' }) {
  const { t } = useGuestText()
  return (
    <div className={`nb flex items-center gap-3 border-t border-border bg-background px-4 py-3 ${className}`} data-guest-join="">
      <p className="min-w-0 flex-1 text-sm text-muted-foreground">{t('composer.join')}</p>
      <Button type="button" className="h-11 flex-none cursor-pointer px-5 font-semibold"
        onClick={(e) => { requireAccount(action, target, { opener: e.currentTarget }) }}>{t('composer.joinCta')}</Button>
    </div>
  )
}
