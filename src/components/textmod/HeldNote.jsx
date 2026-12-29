/* =========================================================
   HeldNote — "Under review" for the AUTHOR'S OWN held item (a 2xx with `held: true`). Reuses the existing chip (ModerationBadge, the
   blue "a person has it" state) and the contract sentence "We are checking this. It will appear if it follows our rules."
   Shown next to comments, replies, answers and bios that are visible to their author alone. Nobody else sees the item, so nobody else sees this.
   ========================================================= */
import { ModerationBadge } from '../Moderation.jsx'
import { useTextmodText } from '../../lib/textmodStrings.js'
import { cn } from '@/lib/utils'

export function HeldNote({ className = '' }) {
  const { t } = useTextmodText()
  return (
    <span role="status" data-held-note="" className={cn('mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground', className)}>
      <ModerationBadge state="review"/>
      <span>{t('mod.hold')}</span>
    </span>
  )
}

export default HeldNote
