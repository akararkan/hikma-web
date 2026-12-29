/* Read-only comments for a visitor (GET /public/posts/{id}/comments, top level only) with the join row under them. */
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Avatar, Verify, linkify } from '../ui.jsx'
import { authorOf } from '../../lib/userView.js'
import { GuestState } from './GuestState.jsx'
import { JoinRow } from './JoinRow.jsx'
import { api } from '../../api/index.js'
import { usePublicList } from '../../lib/guest/usePublicList.js'
import { useGuestText } from '../../lib/guestStrings.js'

export function GuestComments({ postId, kind = 'post' }) {
  const { t } = useGuestText()
  const list = usePublicList((cursor) => api.guest.comments(postId, { cursor, limit: 20 }), [postId])
  return (
    <section aria-label={t('comments.readOnly')} className="nb bg-background">
      {list.state === 'ready' && !list.items.length && <p className="px-4 py-4 text-sm text-muted-foreground">{t('comments.none')}</p>}
      {list.state !== 'ready' && <GuestState state={list.state === 'unavailable' ? 'error' : list.state} error={list.error} onRetry={list.retry} rows={1}/>}
      {list.items.length > 0 && (
        <ul className="flex flex-col">
          {list.items.map(c => {
            const a = authorOf(c)
            return (
              <li key={c.id} className="flex gap-3 px-4 py-3">
                <Link to={`/u/${encodeURIComponent(a.handle)}`} className="flex-none outline-none focus-visible:ring-2 focus-visible:ring-ring"><Avatar initials={a.initials} color={a.avc} size={36} src={a.profileImage}/></Link>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-sm"><b className="truncate font-semibold text-foreground" dir="auto">{a.full}</b>{a.verified && <Verify/>}<span className="text-xs text-muted-foreground">{c.time}</span></p>
                  <p className="text-base text-foreground [overflow-wrap:anywhere]" dir="auto">{linkify(c.body)}</p>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {list.state === 'ready' && list.next && (
        <div className="flex justify-center p-3"><Button type="button" variant="secondary" className="h-11 cursor-pointer px-6 font-semibold" disabled={list.more} onClick={list.loadMore}>{t('more.loadMore')}</Button></div>
      )}
      <JoinRow target={{ kind, id: String(postId) }}/>
    </section>
  )
}
