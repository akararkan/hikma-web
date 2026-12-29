/* =========================================================
   Profile page — /profile (current user, live).
   ========================================================= */
import { QuestionCard } from '../components/qna/QuestionCard.jsx'
import React from 'react'
import { canEditContent } from '../lib/roles.js'
import { Button } from '@/components/ui/button'
import { Page, EmptyState, ListSkeleton } from '@/components/nibras/kit'
import { ProfileGrid, ProfileViewToggle, ProfileCover, ProfileStats, ProfileTabs, ResearchRows, FeedRows, ProfileSkeleton, PROFILE_COL, PROFILE_HEAD, PROFILE_PAD } from '../components/ProfilePosts.jsx'
import { useProfileView } from '../lib/profileView.js'
import { useNavigate } from 'react-router-dom'
import { Icon, Avatar, Badges, linkify, showToast } from '../components/ui.jsx'
import { ProfileDetails } from '../components/ProfileDetails.jsx'
import { uiConfirm, uiPrompt } from '../components/Dialog.jsx'
import { PostCard } from '../components/PostCard.jsx'
import { OwnMediaNotice } from '../components/MediaReviewNotice.jsx'
import { HighlightViewer } from '../components/HighlightViewer.jsx'
import { FollowListModal } from '../components/FollowListModal.jsx'
import { useImageViewer } from '../components/useImageViewer.jsx'
import { useImageRatio } from '../lib/useImageRatio.js'
import { useAuth } from '../context/AuthContext.jsx'
import { openComposeEdit } from '../lib/openCompose.js'
import { openCreateHub } from '../lib/create/openCreate.js'
import { ProfileGhosts } from '../components/create/jobUi.jsx'
import { isModerationError, moderationText } from '../lib/moderation.js'
import { describeUploadError } from '../api/uploadErrors.js'
import { api, assetUrl } from '../api/index.js'
import { validateFiles } from '../lib/fileMeta.js'
import { LimitedText } from '../components/textmod/LimitedText.jsx'

const TABS = [
  { key:'POSTS',     label:'Posts',     icon:'feed' },
  { key:'RESEARCH',  label:'Research',  icon:'research' },
  { key:'QUESTIONS', label:'Questions', icon:'qna' },
  { key:'REELS',     label:'Reels',     icon:'reels' },
  { key:'SAVED',     label:'Saved',     icon:'bookmark' },
]

export function ProfilePage() {
  const navigate = useNavigate()
  const { user, refreshUser } = useAuth()
  // Hook-phase placeholder only — the render below is guarded on `user`,
  // so this object can never surface in the UI as an invented identity.
  const me = user || { id:'', initials:'', avc:'', followers:0, following:0, posts:0, contributions:0 }
  /* Share = the public address of this profile: the system share sheet where there is one, the clipboard otherwise. */
  const shareProfile = async () => {
    const url = `${window.location.origin}/u/${me.id}`
    try {
      if (navigator.share) { await navigator.share({ title: me.full, url }); return }
      await navigator.clipboard.writeText(url); showToast('Profile link copied')
    } catch (e) { if (e?.name !== 'AbortError') showToast('Could not share the profile', 'err') }
  }
  const coverRef = React.useRef(null)
  const pickCover = (e) => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    // Fail fast (image-only, 10MB) before the upload; server re-checks.
    const { ok, errors } = validateFiles([f], 'cover')
    if (!ok.length) { errors.forEach(({ reason }) => showToast(`${f.name}: ${reason}`)); return }
    /* The NSFW gate's refusal/retry sentences are user-safe — show them. */
    api.users.uploadCover(f).then(() => { showToast('Cover updated'); refreshUser?.() }).catch(err => showToast(describeUploadError(err)?.message || 'Could not upload cover', 'err'))
  }   // §10.6
  /* DELETE §10.6's other half — the endpoint existed in api/users.js but no UI
     ever called it, so a cover could be set and never taken down. */
  const removeCover = async () => {
    const ok = await uiConfirm({ title:'Remove your cover photo?', message:'The plate returns to the default gradient.', confirmLabel:'Remove', danger:true, icon:'close' })
    if (!ok) return
    api.users.removeCover().then(() => { showToast('Cover removed'); refreshUser?.() }).catch(() => showToast('Could not remove cover'))
  }
  const [hlOpen, setHlOpen] = React.useState(null)   // open highlight archive viewer
  const [followList, setFollowList] = React.useState(null)   // {mode} → followers/following list modal
  const [tab, setTab] = React.useState('POSTS')
  const [postsView, setPostsView] = useProfileView()
  const [posts, setPosts] = React.useState([])
  const [research, setResearch] = React.useState([])
  const [questions, setQuestions] = React.useState([])
  const [reels, setReels] = React.useState([])      // reel-only list (§17.2 by-author)
  const [highlights, setHighlights] = React.useState([])
  const [stats, setStats] = React.useState(null)   // §9.14 live cross-store counts
  const [loading, setLoading] = React.useState(true)
  const { openable, viewer } = useImageViewer()   // cover + portrait open full-screen
  const coverAr = useImageRatio(me.coverImage)    // the plate takes the cover's own shape

  React.useEffect(() => {
    if (!me.id) return
    let alive = true
    Promise.allSettled([
      api.posts.byAuthor(me.id),
      api.research.byResearcher(me.id),
      api.highlights.byAuthor(me.id),
      api.users.stats(me.id),
      api.qna.mine({ size: 30 }),
      api.reels.byAuthor(me.id),
    ]).then(([p, r, h, s, q, rl]) => {
      if (!alive) return
      if (p.status === 'fulfilled') setPosts(p.value || [])
      if (r.status === 'fulfilled') setResearch(r.value || [])
      if (h.status === 'fulfilled') setHighlights(h.value || [])
      if (s.status === 'fulfilled') setStats(s.value)
      if (q.status === 'fulfilled') setQuestions(q.value || [])
      if (rl.status === 'fulfilled') setReels(rl.value || [])
    }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [me.id])

  // keep an edited post fresh in place (PATCH §6.4 broadcasts ika:post-updated)
  React.useEffect(() => {
    const onUpdated = (e) => { if (e.detail) setPosts(ps => ps.map(p => p.id === e.detail.id ? e.detail : p)) }
    window.addEventListener('ika:post-updated', onUpdated)
    return () => window.removeEventListener('ika:post-updated', onUpdated)
  }, [])

  // DELETE /api/v1/posts/{id} (§6.5, author-only)
  const del = async (id) => {
    const ok = await uiConfirm({ title:'Delete this post?', message:'This cannot be undone.', confirmLabel:'Delete', danger:true, icon:'close' })
    if (!ok) return
    setPosts(ps => ps.filter(p => p.id !== id))
    api.posts.remove(id).then(() => showToast('Post deleted')).catch(() => showToast('Could not delete post'))
  }
  /* `onModerationCleared` writes the fresh status back into the row a card was
     rendered from. It is not cosmetic: PostCard resets its own held state on the
     PARENT's status, so a list that never updates leaves that state stale and a
     second hold (an edit that lands borderline) would show no badge at all. */
  const cardOwnership = (p) => ({
    owner: canEditContent(me, p),
    onEdit: () => openComposeEdit(p),
    onDelete: del,
    onModerationCleared: (fresh) => setPosts(ps => ps.map(x => (x.id === p.id ? { ...x, status: fresh.status } : x))),
  })

  // Highlights: create + drag-to-reorder (persisted via PATCH /highlights/order)
  const hid = (h) => h.highlightId || h.id
  const dragIx = React.useRef(null)
  /* A highlight TITLE is scored text. The backend runs it through
     submitOrRefuse, which refuses on any verdict that is not APPROVED — merely
     borderline wording, or the classifier being unreachable, both land as a
     plain 400 with no held state to fall back on. There is also no rename
     endpoint, so the only way to fix a name is to type it again.
     A toast would therefore have thrown away the one thing worth keeping. So
     the prompt re-opens PRE-FILLED with what was typed, carrying the server's
     own sentence above the field — verbatim, never decorated with a reason,
     because the vagueness is the anti-probing measure. Editing is the way out;
     there is no retry button, and pressing OK on an unchanged title just
     fails identically. */
  const addHighlight = async () => {
    let draft = ''
    let notice = null
    for (;;) {
      const typed = await uiPrompt({ title:'New highlight', label:'Name', initial: draft, message: notice })
      if (typed == null) return                 // dismissed — nothing to keep
      draft = typed
      const title = typed.trim()
      if (!title) return
      try {
        const h = await api.highlights.create({ authorId: me.id, title })   // §17 authorId is read from the body
        setHighlights(hs => [...hs, h]); showToast('Highlight created')
        return
      } catch (e) {
        if (!isModerationError(e)) { showToast('Could not create highlight'); return }
        notice = moderationText(e)
      }
    }
  }
  const dropHighlight = (toIx) => {
    const from = dragIx.current; dragIx.current = null
    if (from == null || from === toIx) return
    setHighlights(hs => {
      const next = [...hs]; const [moved] = next.splice(from, 1); next.splice(toIx, 0, moved)
      api.highlights.reorder(next.map(hid)).catch(() => showToast('Could not save order'))   // foreign/missing ids skipped server-side
      return next
    })
  }
  // POSTS tab excludes reels (reels come from the dedicated §17.2 list); counts from stats
  const onlyPosts = posts.filter(p => p.type !== 'REEL')

  // No invented "@you" identity: behind RequireAuth `user` is effectively
  // always set; on the corrupt-cache race we show a loader, never a fake
  // profile. (Guard sits AFTER every hook so the hook order never changes.)
  if (!user) {
    return <Page width="full" className="max-w-[60rem]"><div className={PROFILE_COL}><ProfileSkeleton/></div></Page>
  }

  const saved = posts.filter(p => p.saved)
  const openPost = (p) => navigate(`/posts/${p.id}`)
  const coverBtn = 'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-pill bg-background/85 px-3 text-footnote font-semibold text-foreground backdrop-blur outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-4'
  const quick = 'inline-flex h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-foreground outline-none hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-4'
  const stat = (key, label, value, extra) => ({ key, label, value, ...extra })
  const tabStat = (key, label, value) => stat(key, label, value, { active: tab === key, onClick: () => setTab(key) })

  return (
    <Page width="full" className="max-w-[60rem]">
      <div className={`${PROFILE_HEAD} prof-head`}>{/* prof-head: a bare hook (no CSS) that tests/perf/measure.mjs waits for */}
        <ProfileCover src={me.coverImage} ratio={coverAr} tint={me.coverPlaceholder?.dominantColor}
          openProps={me.coverImage ? openable(me.coverImage, { label:'View your cover photo' }) : null}>
          <input ref={coverRef} type="file" hidden accept="image/*" onChange={pickCover}/>
          <div className="absolute end-3 top-3 flex gap-2">
            {me.coverImage && (
              <button type="button" className={coverBtn} onClick={removeCover} title="Remove cover photo">
                <Icon name="close"/><span>Remove</span>
              </button>
            )}
            <button type="button" className={coverBtn} onClick={() => coverRef.current?.click()} title="Change cover photo">
              <Icon name="image"/><span>{me.coverImage ? 'Change cover' : 'Add cover'}</span>
            </button>
          </div>
        </ProfileCover>
        <OwnMediaNotice url={me.coverImage} className="mrn-profile"/>
        <OwnMediaNotice url={me.profileImage} className="mrn-profile"/>

        <div className={PROFILE_PAD}>
          <div className="relative -mt-14 flex items-end justify-between gap-3">
            <span {...openable(me.profileImage, { className:'block flex-none rounded-full bg-card ring-4 ring-card outline-none focus-visible:ring-ring', label:'View your profile photo' })}>
              <Avatar initials={me.initials} color={me.avc} size={112} src={me.profileImage}/>
            </span>
            <div className="flex flex-wrap items-center justify-end gap-2 pb-1">
              {/* Straight to the Public-profile card (index.data.js anchors it),
                  not the settings overview — "Edit profile" means the profile. */}
              <Button variant="secondary" className="h-10 cursor-pointer px-5 font-semibold" onClick={() => navigate('/settings/profile#profile')}>Edit profile</Button>
              <Button variant="secondary" size="icon-lg" className="cursor-pointer [&_.ico]:size-[1.125rem]" onClick={shareProfile} title="Share profile" aria-label="Share profile"><Icon name="share"/></Button>
              <Button size="icon-lg" className="cursor-pointer [&_.ico]:size-[1.125rem]" onClick={openCreateHub} title="Create" aria-label="Create"><Icon name="compose"/></Button>
            </div>
          </div>

          <h1 className="mt-3 flex flex-wrap items-center gap-x-2 text-2xl font-bold leading-tight text-foreground"><span dir="auto">{me.full}</span>{me.badges?.length ? <Badges items={me.badges}/> : null}</h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-callout text-muted-foreground">
            <bdi dir="ltr">@{me.handle}</bdi>
            {me.profileLocked && <span className="inline-flex items-center gap-1 rounded-pill bg-muted px-2.5 py-0.5 text-footnote font-medium text-foreground [&_.ico]:size-3"><Icon name="lock"/>Private</span>}
          </p>
          {me.bio && <LimitedText limited={!!me.bioLimited} own={true} className="mt-3"><p className="mt-3 max-w-[65ch] whitespace-pre-line text-base leading-relaxed text-foreground" dir="auto">{linkify(me.bio)}</p></LimitedText>}

          <ProfileStats className="mt-4" items={[
            tabStat('POSTS', 'Posts', stats?.posts ?? onlyPosts.length),
            tabStat('REELS', 'Reels', stats?.reels ?? reels.length),
            tabStat('RESEARCH', 'Research', stats?.research ?? research.length),
            tabStat('QUESTIONS', 'Questions', stats?.questions ?? questions.length),
            stat('followers', 'Followers', stats?.followers ?? me.followers ?? 0, { onClick: () => setFollowList({ mode:'followers' }) }),
            stat('following', 'Following', stats?.following ?? me.following ?? 0, { onClick: () => setFollowList({ mode:'following' }) }),
          ]}/>

          {/* The owner's private pages have no tab of their own (mobile: OwnerQuickLinks). */}
          <div className="mt-3 flex gap-2">
            <button type="button" className={quick} onClick={() => navigate('/activity')}><Icon name="list"/>Activity</button>
            <button type="button" className={quick} onClick={() => navigate('/saved')}><Icon name="bookmark"/>Saved</button>
          </div>

          <section className="-mx-4 mt-4 flex gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:-mx-6 sm:px-6" aria-label="Highlights">
            <button type="button" className="group flex w-[4.5rem] flex-none cursor-pointer flex-col items-center gap-1.5 outline-none" onClick={addHighlight}>
              <span className="grid size-16 place-items-center rounded-full border border-dashed border-input text-muted-foreground group-hover:bg-muted group-focus-visible:ring-2 group-focus-visible:ring-ring [&_.ico]:size-5"><Icon name="compose"/></span>
              <b className="w-full truncate text-center text-footnote font-medium text-foreground">New</b>
            </button>
            {highlights.map((h, i) => (
              <button
                key={hid(h)}
                type="button"
                className="group flex w-[4.5rem] flex-none cursor-pointer flex-col items-center gap-1.5 outline-none"
                draggable
                onDragStart={() => { dragIx.current = i }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => dropHighlight(i)}
                onClick={() => setHlOpen({ id: hid(h), title: h.title })}
                title={`${h.title} — tap to view, drag to reorder`}>
                <span className="grid size-16 place-items-center rounded-full bg-story-ring p-0.5 group-focus-visible:ring-2 group-focus-visible:ring-ring">
                  <span className="block size-full rounded-full border-2 border-background bg-accent bg-cover bg-center" style={h.coverUrl ? { backgroundImage:`url("${assetUrl(h.coverUrl)}")` } : undefined}/>
                </span>
                <b className="w-full truncate text-center text-footnote font-medium text-foreground" dir="auto">{h.title}</b>
              </button>
            ))}
          </section>

          <ProfileDetails u={me} className="mt-4"/>
        </div>
      </div>

      <ProfileTabs tabs={TABS} value={tab} onChange={setTab} wide={tab === 'POSTS' && postsView === 'GRID' && onlyPosts.length > 0}>
        {loading ? <ListSkeleton rows={3}/> : (
          <>
            {tab==='POSTS' && <ProfileGhosts kinds={['POST']}/>}
            {tab==='POSTS' && (onlyPosts.length ? (
              <>
                <div className={PROFILE_COL}><ProfileViewToggle view={postsView} onChange={setPostsView}/></div>
                {postsView === 'GRID'
                  ? <ProfileGrid posts={onlyPosts} onOpen={openPost}/>
                  : <FeedRows>{onlyPosts.map((p,i)=><PostCard key={p.id} post={p} index={i} onOpenComments={() => openPost(p)} {...cardOwnership(p)}/>)}</FeedRows>}
              </>
            ) : <EmptyState icon="feed" title="No posts yet" action={<Button className="cursor-pointer" onClick={() => navigate('/create/post/pick')}><Icon name="compose"/>Create a post</Button>}/>)}
            {tab==='RESEARCH' && (research.length
              ? <ResearchRows items={research} onOpen={r => navigate(`/research/${r.id}`)}/>
              : <EmptyState icon="research" title="No research yet"/>)}
            {tab==='QUESTIONS' && (questions.length ? <div className="qna-v2-list pt-3" data-view="feed">{questions.map(q => (
              <QuestionCard key={q.id} q={q} asker={me}/>
            ))}</div> : <EmptyState icon="qna" title="No questions yet" text="Ask the community something."/>)}
            {tab==='REELS' && <ProfileGhosts kinds={['REEL']}/>}
            {tab==='REELS' && (reels.length
              ? <FeedRows>{reels.map((p,i)=><PostCard key={p.id} post={p} index={i} reelScope="author" onOpenComments={() => openPost(p)} {...cardOwnership(p)}/>)}</FeedRows>
              : <EmptyState icon="reels" title="No reels yet" text="Share a 60-second reflection." action={<Button className="cursor-pointer" onClick={() => navigate('/create/reel/record')}><Icon name="reels"/>Create a reel</Button>}/>)}
            {tab==='SAVED' && (saved.length
              ? <FeedRows>{saved.map((p,i)=><PostCard key={p.id} post={p} index={i} onOpenComments={() => openPost(p)} {...cardOwnership(p)}/>)}</FeedRows>
              : <EmptyState icon="bookmark" title="Nothing saved here" text="Your bookmarks live on the Saved page." action={<Button variant="secondary" className="cursor-pointer" onClick={() => navigate('/saved')}>Open Saved</Button>}/>)}
          </>
        )}
      </ProfileTabs>
      {hlOpen && <HighlightViewer highlight={hlOpen} author={me} owner onClose={() => setHlOpen(null)}/>}
      {followList && <FollowListModal userId={me.id} mode={followList.mode} onClose={() => setFollowList(null)}/>}
      {viewer}
    </Page>
  )
}
