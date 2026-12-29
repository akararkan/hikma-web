/* Home for a visitor (docs/guest/BRIEF.md 4.2): popular public posts in the normal post-card design, no Following tab. Every account action on a
   card opens the sign-up gate (components/PostCard.jsx → lib/guest/requireAccount.js); nothing is sent to the server except the public read. */
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Page, EmptyState } from '@/components/nibras/kit'
import { PostCard } from '../../components/PostCard.jsx'
import { FeedRows } from '../../components/ProfilePosts.jsx'
import { GuestState } from '../../components/guest/GuestState.jsx'
import { api } from '../../api/index.js'
import { usePublicList } from '../../lib/guest/usePublicList.js'
import { useGuestText } from '../../lib/guestStrings.js'
import { uiLang } from '../../lib/uiLang.js'

export function GuestHomePage() {
  const { t } = useGuestText()
  const navigate = useNavigate()
  const list = usePublicList((cursor) => api.guest.posts({ lang: uiLang(), cursor, limit: 10 }), [])
  return (
    <Page width="content">
      <h1 className="px-4 pt-4 text-xl font-bold text-foreground sm:px-0">{t('home.popular')}</h1>
      {list.state !== 'ready' && <GuestState state={list.state} error={list.error} onRetry={list.retry}/>}
      {list.state === 'ready' && !list.items.length && <EmptyState icon="feed" title={t('home.empty')}/>}
      {list.state === 'ready' && list.items.length > 0 && (
        <FeedRows>
          {list.items.map((p, i) => <PostCard key={p.id} post={p} index={i} observeView={false} onOpenComments={() => navigate(`/posts/${p.id}`)}/>)}
        </FeedRows>
      )}
      {list.state === 'ready' && list.next && (
        <div className="flex justify-center p-4">
          <Button type="button" variant="secondary" className="h-11 cursor-pointer px-6 font-semibold" disabled={list.more} onClick={list.loadMore}>{t('more.loadMore')}</Button>
        </div>
      )}
    </Page>
  )
}

export default GuestHomePage
