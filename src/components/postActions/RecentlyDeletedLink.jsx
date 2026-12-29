/* The link to Recently deleted, from Your activity and from Settings → Your data. Hidden when the server has no such feature. */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../ui.jsx'
import { cn } from '@/lib/utils'
import { api } from '../../api/index.js'
import { probeDeleted, deletedKnown, subscribeDeletedKnown } from '../../lib/postActions/deletedSupport.js'
import { usePostActionText } from '../../lib/postActionStrings.js'

export const RECENTLY_DELETED_PATH = '/activity/deleted'

export function useRecentlyDeletedAvailable() {
  const known = React.useSyncExternalStore(subscribeDeletedKnown, deletedKnown, deletedKnown)
  React.useEffect(() => { if (known === null) probeDeleted((o) => api.posts.deletedList(o)) }, [known])
  return known !== false
}

export function RecentlyDeletedLink({ className, rowClass, tileClass }) {
  const t = usePostActionText()
  const navigate = useNavigate()
  const on = useRecentlyDeletedAvailable()
  if (!on) return null
  return (
    <button type="button" onClick={() => navigate(RECENTLY_DELETED_PATH)} data-recently-deleted-link
      className={cn(rowClass, 'w-full cursor-pointer text-start hover:bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}>
      <span className={tileClass}><Icon name="trash"/></span>
      <span className="flex min-w-0 flex-1 flex-col"><b className="text-callout font-semibold text-foreground">{t('post.settingsLink')}</b><span className="truncate text-sm text-muted-foreground">{t('post.settingsLinkHint')}</span></span>
      <span className="text-muted-foreground [&_.ico]:size-4 rtl:[&_.ico]:-scale-x-100"><Icon name="chevright"/></span>
    </button>
  )
}
