/* Settings → Your data: a card with the link to Recently deleted (posts removed in the last 30 days). Hidden when the server has no such list. */
import { SetCard } from '../settings/shared.jsx'
import { RecentlyDeletedLink, useRecentlyDeletedAvailable } from './RecentlyDeletedLink.jsx'
import { usePostActionText } from '../../lib/postActionStrings.js'

export function RecentlyDeletedCard() {
  const t = usePostActionText()
  const on = useRecentlyDeletedAvailable()
  if (!on) return null
  return (
    <SetCard id="recently-deleted" icon="trash" title={t('post.recentlyDeleted')} sub={t('post.recentlyDeletedIntro')}>
      <RecentlyDeletedLink rowClass="nbs-row flex min-h-14 items-center gap-3 py-3" tileClass="grid size-10 flex-none place-items-center rounded-lg bg-accent text-accent-foreground [&_.ico]:size-5"/>
    </SetCard>
  )
}
