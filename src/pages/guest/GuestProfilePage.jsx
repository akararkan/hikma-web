/* A public profile for a visitor (/u/:username): the nine public fields, the follower / following / post NUMBERS (the lists are for members),
   the grid of public posts. Follow, Message, Report, Block and Mute are shown and open the sign-up gate when used. Square header card;
   avatar round. A username that is hidden, private, a minor, flagged, opted out or unknown all end at the same "This content isn't available". */
import { useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Page, EmptyState } from '@/components/nibras/kit'
import { ProfileGrid, ProfileStats, PROFILE_COL, PROFILE_HEAD, PROFILE_PAD } from '../../components/ProfilePosts.jsx'
import { Icon, Avatar, Verify, linkify } from '../../components/ui.jsx'
import { FollowButton } from '../../components/FollowButton.jsx'
import { GuestState } from '../../components/guest/GuestState.jsx'
import { api } from '../../api/index.js'
import { usePublicList } from '../../lib/guest/usePublicList.js'
import { requireAccount } from '../../lib/guest/requireAccount.js'
import { useGuestText } from '../../lib/guestStrings.js'
import { UUID_RE } from '../../lib/guest/paths.js'
import { LimitedText } from '../../components/textmod/LimitedText.jsx'

export function GuestProfilePage() {
  const { t } = useGuestText()
  const navigate = useNavigate()
  const { id: handle } = useParams()
  /* The public API reads profiles by username. A user ID in the address (an older link) cannot be looked up without an account: the same not-available screen. */
  const usable = !UUID_RE.test(handle || '')
  const profile = usePublicList(async () => ({ items: [await api.guest.user(handle)], next: null }), [handle], { enabled: usable })
  const u = profile.items[0]
  const posts = usePublicList((cursor) => api.guest.userPosts(handle, { cursor, limit: 20 }), [handle], { enabled: usable && !!u })
  const ask = (action, e) => { requireAccount(action, { kind: 'profile', id: String(u.id) }, { opener: e?.currentTarget }) }
  if (!usable) return <Page><GuestState state="unavailable"/></Page>
  if (profile.state !== 'ready' || !u) return <Page><GuestState state={profile.state} error={profile.error} onRetry={profile.retry}/></Page>
  const item = 'cursor-pointer gap-2.5 [&_.ico]:size-4'
  const open = (p) => navigate(p.type === 'REEL' ? `/reels/${p.id}` : `/posts/${p.id}`)
  return (
    <Page width="full" className="max-w-[60rem]">
      <div className={PROFILE_HEAD}>
        <div className={PROFILE_PAD}>
          <div className="relative mt-4 flex items-end justify-between gap-3">
            <Avatar initials={u.initials} color={u.avc} size={96} src={u.profileImage}/>
            <div className="flex flex-wrap items-center justify-end gap-2 pb-1">
              <FollowButton userId={u.id} meId={null} size="md" className="h-10 px-5 font-semibold"/>
              <Button variant="secondary" className="h-10 cursor-pointer px-4 font-semibold [&_.ico]:size-4" onClick={(e) => ask('message', e)}><Icon name="chat"/>{t('profile.message')}</Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary" size="icon-lg" className="cursor-pointer [&_.ico]:size-[1.125rem]" aria-label={t('profile.more')} title={t('profile.more')}><Icon name="more"/></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-52">
                  <DropdownMenuItem className={item} onSelect={() => ask('mute')}><Icon name="mute"/>{t('profile.mute')}</DropdownMenuItem>
                  <DropdownMenuSeparator/>
                  <DropdownMenuItem variant="destructive" className={item} onSelect={() => ask('block')}><Icon name="block"/>{t('profile.block')}</DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" className={item} onSelect={() => ask('report')}><Icon name="flag"/>{t('profile.report')}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <h1 className="mt-3 flex flex-wrap items-center gap-x-2 text-2xl font-bold leading-tight text-foreground"><span dir="auto">{u.full}</span>{u.verified && <Verify/>}</h1>
          <p className="mt-0.5 text-callout text-muted-foreground"><bdi dir="ltr">@{u.handle}</bdi></p>
          {u.bio && <LimitedText limited={!!u.bioLimited} own={false} className="mt-3"><p className="mt-3 max-w-[65ch] whitespace-pre-line text-base leading-relaxed text-foreground" dir="auto">{linkify(u.bio)}</p></LimitedText>}
          {/* numbers only: the lists are for members */}
          <ProfileStats className="mt-4" items={[
            { key: 'posts', label: t('profile.posts'), value: u.postsCount, disabled: true },
            { key: 'followers', label: t('profile.followers'), value: u.followers, disabled: true },
            { key: 'following', label: t('profile.following'), value: u.following, disabled: true },
          ]}/>
        </div>
      </div>
      <div className={`${PROFILE_COL} pt-3`}>
        {posts.state !== 'ready' && <GuestState state={posts.state} error={posts.error} onRetry={posts.retry} rows={2}/>}
        {posts.state === 'ready' && !posts.items.length && <EmptyState icon="feed" title={t('profile.empty')}/>}
        {posts.state === 'ready' && posts.items.length > 0 && <ProfileGrid posts={posts.items} onOpen={open}/>}
        {posts.state === 'ready' && posts.next && (
          <div className="flex justify-center p-4"><Button type="button" variant="secondary" className="h-11 cursor-pointer px-6 font-semibold" disabled={posts.more} onClick={posts.loadMore}>{t('more.loadMore')}</Button></div>
        )}
      </div>
    </Page>
  )
}

export default GuestProfilePage
