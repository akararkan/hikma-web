/* =========================================================
   Public user profile — /u/:id
   Live profile + follow / block via the social-graph API.
   ========================================================= */
import React from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Page, EmptyState } from '@/components/nibras/kit'
import { ProfileGrid, ProfileViewToggle, ProfileCover, ProfileStats, ProfileTabs, ResearchRows, FeedRows, ProfileSkeleton, PROFILE_COL, PROFILE_HEAD, PROFILE_PAD } from '../components/ProfilePosts.jsx'
import { useProfileView } from '../lib/profileView.js'
import { useParams, useNavigate } from 'react-router-dom'
import { Icon, Avatar, Verify, Badges, linkify, showToast } from '../components/ui.jsx'
import { ProfileDetails } from '../components/ProfileDetails.jsx'
import { PostCard } from '../components/PostCard.jsx'
import { FollowListModal } from '../components/FollowListModal.jsx'
import { openReport } from '../components/ReportDialog.jsx'
import { FocusOnce } from '../components/guest/FocusOnce.jsx'
import { useImageViewer } from '../components/useImageViewer.jsx'
import { useImageRatio } from '../lib/useImageRatio.js'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/index.js'
import { uiConfirm } from '../components/Dialog.jsx'
import { stateFromStatus, stateAfterAction, followButton, profileLocked } from '../lib/followState.js'
import { usePrivacyText } from '../lib/privacyStrings.js'
import { LimitedText } from '../components/textmod/LimitedText.jsx'
import { useListSync } from '../lib/postActions/useListSync.js'

const TABS = [
  { key:'POSTS',    label:'Posts',    icon:'feed' },
  { key:'REELS',    label:'Reels',    icon:'reels' },
  { key:'RESEARCH', label:'Research', icon:'research' },
]

export function UserProfilePage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user: me } = useAuth()
  const [u, setU] = React.useState(null)
  const [status, setStatus] = React.useState(null)
  const [posts, setPosts] = React.useState([])
  const [tab, setTab] = React.useState('POSTS')
  const [postsView, setPostsView] = useProfileView()
  const [research, setResearch] = React.useState([])
  const [reels, setReels] = React.useState([])      // reel-only list (§17.2 by-author)
  const [stats, setStats] = React.useState(null)   // §9.14
  const [muted, setMuted] = React.useState(null)   // null = list not read yet
  const [followList, setFollowList] = React.useState(null)   // {mode} → followers/following list modal
  const [loading, setLoading] = React.useState(true)
  const { openable, viewer } = useImageViewer()   // cover + portrait open full-screen
  const coverAr = useImageRatio(u?.coverImage)    // the plate takes the cover's own shape

  const isMe = me?.id === id
  useListSync(setPosts)       // a post of this person that is deleted (by them, on another tab) leaves the grid and list at once
  useListSync(setReels)
  const { t: pt } = usePrivacyText()

  React.useEffect(() => {
    let alive = true
    setLoading(true)
    api.users.profile(id).then(x => { if (alive) setU(x) }).catch(() => { if (alive) setU(false) }).finally(() => { if (alive) setLoading(false) })
    if (!isMe) api.users.socialStatus(id).then(s => { if (alive) setStatus(s) }).catch(() => {})
    /* SocialStatusResponse carries follow/block/restrict but NOT mute, so the
       muted state comes from the privacy list — bare UUID strings, hence the
       String() compare. A failed read leaves it null: the button then offers
       "Mute", and mute is idempotent server-side, so guessing costs nothing. */
    if (!isMe) api.settings.privacy.muted.ids()
      .then(ids => { if (alive) setMuted((ids || []).some(x => String(x) === String(id))) })
      .catch(() => {})
    api.users.stats(id).then(s => { if (alive) setStats(s) }).catch(() => {})
    api.posts.byAuthor(id).then(p => { if (alive) setPosts(p || []) }).catch(() => {})
    api.research.byResearcher(id).then(r => { if (alive) setResearch(r || []) }).catch(() => {})
    api.reels.byAuthor(id).then(rl => { if (alive) setReels(rl || []) }).catch(() => {})
    return () => { alive = false }
  }, [id, isMe])

  if (isMe) { navigate('/profile', { replace: true }); return null }
  if (loading) return <Page width="full" className="max-w-[60rem]"><div className={PROFILE_COL}><ProfileSkeleton/></div></Page>
  if (!u) return <Page><EmptyState icon="user" title="User not found" action={<Button variant="secondary" className="cursor-pointer" onClick={() => navigate(-1)}>Back</Button>}/></Page>

  /* Open (or reuse) the DM with this person. `createDirect` is get-or-create on
     the backend — a deterministic direct_key means tapping Message twice can
     never fork the thread — so we just route to whatever id comes back. */
  const message = async () => {
    try {
      const convo = await api.chat.conversations.createDirect(id)
      if (convo?.id) navigate(`/chat/${convo.id}`)
    } catch (e) {
      showToast(e?.code === 'BLOCKED' ? 'You can’t message this account.' : (e?.message || 'Could not open the chat'))
    }
  }

  /* Follow — private accounts turn a follow into a pending REQUEST (docs/privacy/PRIVATE_ACCOUNTS.md): the button reads
     "Requested", clicking it asks before cancelling, and the follower count only moves for a real follow. */
  const fstate = stateFromStatus(status) || 'NONE'
  const fview = followButton(fstate)
  const isPrivate = !!(u?.accountPrivate || status?.accountPrivate)
  const locked = profileLocked({ accountPrivate: isPrivate, canViewContent: status?.canViewContent, isSelf: isMe })
  const toggleFollow = async () => {
    const action = fview.action
    if (!action) return
    if (action === 'cancel' && !await uiConfirm({ title: pt('cancelRequestTitle'), message: pt('cancelRequestMsg', { handle: '@' + u.handle }), confirmLabel: pt('cancelRequest') })) return
    const prev = status
    const direct = action === 'follow' && !isPrivate
    // optimistic: a direct follow/unfollow flips and nudges the count; a request only changes the label
    setStatus(s => ({
      ...s,
      followState: action === 'follow' ? (isPrivate ? 'REQUESTED' : (fstate === 'FOLLOWS_YOU' ? 'MUTUAL' : 'FOLLOWING')) : (fstate === 'MUTUAL' ? 'FOLLOWS_YOU' : 'NONE'),
      isFollowing: direct ? true : action === 'unfollow' ? false : s?.isFollowing,
      isRequested: action === 'follow' && isPrivate,
      followerCount: Math.max(0, (s?.followerCount ?? stats?.followers ?? 0) + (direct ? 1 : action === 'unfollow' ? -1 : 0)),
    }))
    const req = action === 'follow' ? api.users.follow(id)
      : action === 'cancel' ? api.users.cancelFollowRequest(id).catch(e => { if (e?.status === 404 || e?.status === 405) return api.users.unfollow(id); throw e })
      : api.users.unfollow(id)
    req
      .then(res => {
        const next = stateAfterAction(res, fstate, action)
        showToast(next === 'REQUESTED' ? pt('requestSent') : action === 'cancel' ? pt('requestCancelled') : action === 'unfollow' ? pt('unfollowed') : pt('followingNow'))
        const us = res?.updatedStatus                                   // §18.5 — bind authoritative flags + counts, don't recount
        setStatus(s => ({ ...s, ...(us || {}), followState: next }))
        if (us) setStats(st => st ? { ...st, followers: us.followerCount ?? st.followers } : st)
      })
      .catch(e => {
        if (e?.code === 'ALREADY_FOLLOWING') { setStatus(s => ({ ...s, isFollowing: true, followState: fstate === 'FOLLOWS_YOU' ? 'MUTUAL' : 'FOLLOWING' })); return }   // §18.9 — reconcile
        if (e?.code === 'NOT_FOLLOWING')     { setStatus(s => ({ ...s, isFollowing: false, followState: 'NONE' })); return }
        setStatus(prev)   // roll back
        showToast(e?.code === 'FOLLOW_REQUEST_RATE_LIMITED' ? pt('rateLimited') : pt('updateFailed'))
      })
  }
  const block = () => { api.users.block(id).then(() => { showToast('User blocked'); navigate(-1) }).catch(() => {}) }
  /* Mute is the quiet cousin of Block: one-directional and never notified.
     HONESTY: MuteService is only ever called by its own controller — nothing
     in feed assembly reads mutedIds/isMuted today — so the truthful promise is
     the LIST, not a feed that visibly changes. Say that, and no more; the copy
     can grow once the server filters. */
  const toggleMute = () => {
    const was = !!muted
    setMuted(!was)
    ;(was ? api.settings.privacy.muted.unmute(id) : api.settings.privacy.muted.mute(id))
      .then(() => showToast(was ? `Unmuted @${u.handle}` : `Muted @${u.handle} — they are never told`))
      .catch(() => { setMuted(was); showToast('Could not update mute', 'err') })
  }
  const report = () => openReport({ targetType:'USER', targetId:id, targetLabel:'@' + u.handle })
  const restricting = status?.isRestricting
  const toggleRestrict = () => {
    setStatus(s => ({ ...s, isRestricting: !restricting }))
    ;(restricting ? api.users.unrestrict(id) : api.users.restrict(id)).then(() => showToast(restricting ? 'Restriction removed' : 'User restricted')).catch(() => setStatus(s => ({ ...s, isRestricting: restricting })))
  }
  const blockedByThem = status?.isBlockedByThem
  const onlyPosts = posts.filter(p => p.type !== 'REEL')   // reels come from the dedicated §17.2 list

  const openPost = (p) => navigate(`/posts/${p.id}`)
  const openList = (mode) => (locked ? showToast(pt('listsLocked')) : setFollowList({ mode }))
  const stat = (key, label, value, extra) => ({ key, label, value, ...extra })
  const tabStat = (key, label, value) => stat(key, label, value, { active: tab === key, onClick: () => setTab(key) })
  const item = 'cursor-pointer gap-2.5 [&_.ico]:size-4'

  return (
    <Page width="full" className="max-w-[60rem]">
      <FocusOnce handlers={{ message, report }}/>
      <div className={PROFILE_HEAD}>
        <ProfileCover src={u.coverImage} ratio={coverAr} tint={u.coverPlaceholder?.dominantColor}
          openProps={u.coverImage ? openable(u.coverImage, { label:`Cover photo of ${u.full || u.handle}` }) : null}>
          <button type="button" onClick={() => navigate(-1)} aria-label="Back" title="Back"
            className="absolute start-3 top-3 grid size-10 cursor-pointer place-items-center rounded-full bg-background/85 text-foreground backdrop-blur outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-5 rtl:[&_.ico]:-scale-x-100">
            <Icon name="chevleft"/>
          </button>
        </ProfileCover>

        <div className={PROFILE_PAD}>
          <div className="relative -mt-14 flex items-end justify-between gap-3">
            <span {...openable(u.profileImage, { className:'block flex-none rounded-full bg-card ring-4 ring-card outline-none focus-visible:ring-ring', label:`Profile photo of ${u.full || u.handle}` })}>
              <Avatar initials={u.initials} color={u.avc} size={112} src={u.profileImage}/>
            </span>
            <div className="flex flex-wrap items-center justify-end gap-2 pb-1">
              {blockedByThem ? (
                <span className="inline-flex h-10 items-center gap-2 rounded-pill bg-muted px-4 text-sm font-medium text-muted-foreground [&_.ico]:size-4"><Icon name="block"/>Unavailable</span>
              ) : (
                <Button variant={fview.tone === 'secondary' ? 'secondary' : 'default'} className="h-10 cursor-pointer px-5 font-semibold [&_.ico]:size-4" onClick={toggleFollow}
                  aria-pressed={fview.action !== 'follow'} title={fview.action === 'cancel' ? pt('cancelRequest') : fview.action === 'unfollow' ? pt('unfollow') : pt('follow')}>
                  <Icon name={fview.action === 'unfollow' ? 'followed' : fview.action === 'cancel' ? 'clock' : 'follow'}/>{pt(fview.label || 'follow')}
                </Button>
              )}
              {!blockedByThem && (
                <Button variant="secondary" className="size-10 cursor-pointer px-0 font-semibold sm:w-auto sm:px-4 [&_.ico]:size-4" onClick={message} title="Send a direct message" aria-label="Message">
                  <Icon name="chat"/><span className="hidden sm:inline">Message</span>
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="secondary" size="icon-lg" className="cursor-pointer [&_.ico]:size-[1.125rem]" aria-label="More options" title="More options"><Icon name="more"/></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-60">
                  <DropdownMenuItem className={item} onSelect={toggleRestrict} title={restricting ? 'Restricted — tap to remove' : 'Restrict — their comments show only to them'}>
                    <Icon name={restricting ? 'eye' : 'eyeoff'}/>{restricting ? 'Remove restriction' : 'Restrict'}
                  </DropdownMenuItem>
                  <DropdownMenuItem className={item} onSelect={toggleMute}
                    title={muted ? 'Muted — on your muted list (Settings → Muted).' : 'Mute — adds them to your muted list. Silent and one-way: they are never told, and unlike Block nothing is severed.'}>
                    <Icon name="mute"/>{muted ? 'Unmute' : 'Mute'}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator/>
                  <DropdownMenuItem variant="destructive" className={item} onSelect={block} title="Block — they can no longer follow, message or see you">
                    <Icon name="block"/>Block
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" className={item} onSelect={report}>
                    <Icon name="flag"/>Report
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <h1 className="mt-3 flex flex-wrap items-center gap-x-2 text-2xl font-bold leading-tight text-foreground"><span dir="auto">{u.full}</span>{u.badges?.length ? <Badges items={u.badges}/> : (u.verified && <Verify/>)}</h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-callout text-muted-foreground">
            <bdi dir="ltr">@{u.handle}</bdi>
            {(u.profileLocked || isPrivate) && <span className="inline-flex items-center gap-1 rounded-pill bg-muted px-2.5 py-0.5 text-footnote font-medium text-foreground [&_.ico]:size-3"><Icon name="lock"/>{pt('privatePill')}</span>}
            {restricting && <span className="inline-flex items-center rounded-pill bg-muted px-2.5 py-0.5 text-footnote font-medium text-foreground">Restricted</span>}
            {muted && <span className="inline-flex items-center rounded-pill bg-muted px-2.5 py-0.5 text-footnote font-medium text-foreground">Muted</span>}
          </p>
          {u.bio && <LimitedText limited={!!u.bioLimited} own={false} className="mt-3"><p className="mt-3 max-w-[65ch] whitespace-pre-line text-base leading-relaxed text-foreground" dir="auto">{linkify(u.bio)}</p></LimitedText>}

          <ProfileStats className="mt-4" items={[
            tabStat('POSTS', 'Posts', stats?.posts ?? onlyPosts.length),
            tabStat('REELS', 'Reels', stats?.reels ?? reels.length),
            tabStat('RESEARCH', 'Research', stats?.research ?? research.length),
            /* Count only — there is no public questions-by-author read to open
               (api.qna has `mine` for the owner, nothing for visitors), so the
               tile says so instead of posing as a button that does nothing. */
            stat('questions', 'Questions', stats?.questions ?? 0, { disabled: true, title: 'Questions asked — no public list yet' }),
            stat('followers', 'Followers', status?.followerCount ?? stats?.followers ?? u.followers, { onClick: () => openList('followers'), locked }),
            stat('following', 'Following', stats?.following ?? u.following, { onClick: () => openList('following'), locked }),
          ]}/>

          <ProfileDetails u={u} className="mt-4"/>
        </div>
      </div>

      <ProfileTabs tabs={TABS} value={tab} onChange={setTab} wide={!locked && tab === 'POSTS' && postsView === 'GRID' && onlyPosts.length > 0}>
        {locked && tab !== 'RESEARCH' && (
          <div className="flex flex-col items-center gap-2 px-6 py-14 text-center" role="status">
            <span className="mb-2 grid size-14 place-items-center rounded-full border-2 border-foreground text-foreground [&_.ico]:size-6"><Icon name="lock"/></span>
            <b className="text-lg font-semibold text-foreground">{pt('lockedTitle')}</b>
            <p className="max-w-sm text-sm text-muted-foreground">{fstate === 'REQUESTED' ? pt('lockedPending') : pt('lockedFollow')}</p>
          </div>
        )}
        {!locked && tab==='POSTS' && (onlyPosts.length ? (
          <>
            <div className={PROFILE_COL}><ProfileViewToggle view={postsView} onChange={setPostsView}/></div>
            {postsView === 'GRID'
              ? <ProfileGrid posts={onlyPosts} onOpen={openPost}/>
              : <FeedRows>{onlyPosts.map((p,i)=><PostCard key={p.id} post={p} index={i} onOpenComments={() => openPost(p)}/>)}</FeedRows>}
          </>
        ) : <EmptyState icon="feed" title="No posts yet"/>)}
        {!locked && tab==='REELS' && (reels.length
          ? <FeedRows>{reels.map((p,i)=><PostCard key={p.id} post={p} index={i} reelScope="author" onOpenComments={() => openPost(p)}/>)}</FeedRows>
          : <EmptyState icon="reels" title="No reels yet"/>)}
        {tab==='RESEARCH' && (research.length
          ? <ResearchRows items={research} onOpen={r => navigate(`/research/${r.id}`)}/>
          : <EmptyState icon="research" title="No research yet"/>)}
      </ProfileTabs>
      {followList && <FollowListModal userId={id} mode={followList.mode} onClose={() => setFollowList(null)}/>}
      {viewer}
    </Page>
  )
}
