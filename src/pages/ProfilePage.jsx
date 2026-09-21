/* =========================================================
   Profile page — /profile (current user, live).
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon, Avatar, Badges, fmt, linkify, showToast } from '../components/ui.jsx'
import { ProfileDetails } from '../components/ProfileDetails.jsx'
import { uiConfirm, uiPrompt } from '../components/Dialog.jsx'
import { PostCard } from '../components/PostCard.jsx'
import { HighlightViewer } from '../components/HighlightViewer.jsx'
import { FollowListModal } from '../components/FollowListModal.jsx'
import { useImageViewer } from '../components/ImageLightbox.jsx'
import { useImageRatio, coverStyle } from '../lib/useImageRatio.js'
import { Loader, EmptyState } from '../components/states.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { openComposeEdit } from '../lib/openCompose.js'
import { isModerationError, moderationText } from '../lib/moderation.js'
import { describeUploadError } from '../api/uploadErrors.js'
import { api, assetUrl } from '../api/index.js'
import { validateFiles } from '../lib/fileMeta.js'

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
  const [posts, setPosts] = React.useState([])
  const [research, setResearch] = React.useState([])
  const [questions, setQuestions] = React.useState([])
  const [reels, setReels] = React.useState([])      // reel-only list (§17.2 by-author)
  const [highlights, setHighlights] = React.useState([])
  const [stats, setStats] = React.useState(null)   // §9.14 live cross-store counts
  const [loading, setLoading] = React.useState(true)
  const { openable, viewer } = useImageViewer()   // cover + portrait open full-screen
  const coverAr = useImageRatio(me.coverImage)    // the plate takes the cover's own shape

  // Sliding tab-pill indicator: measured off the active button so it glides
  // to unequal-width labels instead of the old plain filled/unfilled toggle.
  const tabRefs = React.useRef({})
  const [indicator, setIndicator] = React.useState({ left:0, width:0 })
  React.useLayoutEffect(() => {
    const el = tabRefs.current[tab]
    if (el) setIndicator({ left: el.offsetLeft, width: el.offsetWidth })
  }, [tab, loading])
  React.useEffect(() => {
    const onResize = () => { const el = tabRefs.current[tab]; if (el) setIndicator({ left: el.offsetLeft, width: el.offsetWidth }) }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [tab])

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
    owner: !!me.id && p.author === me.id,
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
    return <div className="main center"><div className="col-main"><Loader label="Loading your profile…"/></div></div>
  }

  return (
    <div className="main center">
      <div className="col-main">
        {/* The photo and its shape ride on the PLATE (as custom properties), so
            the stylesheet owns how a cover is fitted — see warm/user.css. */}
        <div className={'prof-cover' + (me.coverImage ? ' has-img' : '')} style={coverStyle(me.coverImage, coverAr)}>
          <div {...openable(me.coverImage, { className:'prof-cover-grad', label:'View your cover photo' })}/>
          {!me.coverImage && <div className="prof-cover-pattern"/>}
          <input ref={coverRef} type="file" hidden accept="image/*" onChange={pickCover}/>
          <button className="prof-cover-edit" onClick={() => coverRef.current?.click()} title="Change cover photo">
            <Icon name="image" className="sm"/><span>{me.coverImage ? 'Change cover' : 'Add cover'}</span>
          </button>
          {me.coverImage && (
            <button className="prof-cover-edit is-remove" onClick={removeCover} title="Remove cover photo">
              <Icon name="close" className="sm"/><span>Remove</span>
            </button>
          )}
        </div>
        <div className="prof-head">
          <span {...openable(me.profileImage, { className:'t-ring', label:'View your profile photo' })}>
            <Avatar initials={me.initials} color={me.avc} size={132} className="prof-avatar" src={me.profileImage}/>
          </span>
          <div className="prof-actions">
            <button className="btn btn-secondary icon-only" onClick={() => navigate('/activity')} title="Activity" aria-label="Activity"><Icon name="list" className="sm"/></button>
            <button className="btn btn-secondary icon-only" onClick={() => navigate('/saved')} title="Saved" aria-label="Saved"><Icon name="bookmark" className="sm"/></button>
            <button className="btn btn-secondary icon-only" title="Share" aria-label="Share"><Icon name="share" className="sm"/></button>
            {/* Straight to the Public-profile card (index.data.js anchors it),
                not the settings overview — "Edit profile" means the profile. */}
            <button className="btn btn-primary" onClick={() => navigate('/settings/profile#profile')}><Icon name="settings" className="sm"/>Edit profile</button>
          </div>
        </div>
        <div className="prof-meta">
          <h1>{me.full} {me.badges?.length ? <Badges items={me.badges}/> : null}</h1>
          <div className="prof-handle">@{me.handle} · <span className="pill role">{(me.role||'member').toLowerCase()}</span>{me.isForHire && <span className="pill hire"><Icon name="award" className="xs"/>Available for hire</span>}{me.profileLocked && <span className="pill locked"><Icon name="lock" className="xs"/>Private</span>}</div>
          {me.selfDescriber && <p className="prof-tagline">{me.selfDescriber}</p>}
          {me.bio && <p className="prof-bio" dir="auto">{linkify(me.bio)}</p>}
          <div className="prof-counts">
            <button className={tab==='POSTS' ? 'active' : ''} onClick={() => setTab('POSTS')}><Icon name="feed"/><b>{fmt(stats?.posts ?? onlyPosts.length)}</b><small>Posts</small></button>
            <button className={tab==='REELS' ? 'active' : ''} onClick={() => setTab('REELS')}><Icon name="reels"/><b>{fmt(stats?.reels ?? reels.length)}</b><small>Reels</small></button>
            <button className={tab==='RESEARCH' ? 'active' : ''} onClick={() => setTab('RESEARCH')}><Icon name="research"/><b>{fmt(stats?.research ?? research.length)}</b><small>Research</small></button>
            <button className={tab==='QUESTIONS' ? 'active' : ''} onClick={() => setTab('QUESTIONS')}><Icon name="qna"/><b>{fmt(stats?.questions ?? questions.length)}</b><small>Questions</small></button>
            <button onClick={() => setFollowList({ mode:'followers' })}><Icon name="users"/><b>{fmt(stats?.followers ?? me.followers ?? 0)}</b><small>Followers</small></button>
            <button onClick={() => setFollowList({ mode:'following' })}><Icon name="users"/><b>{fmt(stats?.following ?? me.following ?? 0)}</b><small>Following</small></button>
          </div>

          <section className="stories" style={{ marginTop:18 }}>
            <button className="st is-add" onClick={addHighlight}>
              <span className="st-ring add"><Icon name="compose" className="sm"/></span>
              <b>New</b>
            </button>
            {highlights.map((h, i) => (
              <button
                key={hid(h)}
                className="st"
                draggable
                onDragStart={() => { dragIx.current = i }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => dropHighlight(i)}
                onClick={() => setHlOpen({ id: hid(h), title: h.title })}
                title={`${h.title} — tap to view, drag to reorder`}>
                <span className="st-ring unseen">
                  <span className="st-cover" style={h.coverUrl ? { backgroundImage:`url("${assetUrl(h.coverUrl)}")` } : { background:'linear-gradient(135deg,#b9d6f2,#1f4e7e)' }}/>
                </span>
                <b>{h.title}</b>
              </button>
            ))}
          </section>
        </div>

        <ProfileDetails u={me}/>

        <div className="tabs has-indicator">
          <div className="tab-indicator" style={{ transform:`translateX(${indicator.left}px)`, width:indicator.width }}/>
          {TABS.map(t => (
            <button key={t.key} ref={el => { tabRefs.current[t.key] = el }} className={'tab ' + (tab===t.key ? 'on' : '')} onClick={() => setTab(t.key)}>
              <Icon name={t.icon}/><span>{t.label}</span>
            </button>
          ))}
        </div>

        {loading ? <Loader/> : (
          <div key={tab} className="t-stagger">
            {tab==='POSTS' && (onlyPosts.length ? <div className="feed-list">{onlyPosts.map((p,i)=><PostCard key={p.id} post={p} index={i} onOpenComments={() => navigate(`/posts/${p.id}`)} {...cardOwnership(p)}/>)}</div> : <EmptyState icon="feed" title="No posts yet"/>)}
            {tab==='RESEARCH' && (research.length ? <div className="r-list">{research.map(r => (
              <article key={r.id} className="r-card" onClick={() => navigate(`/research/${r.id}`)}>
                <div className="r-cover" style={{ background:r.cover }}><span className="r-irc font-mono">{r.irc}</span></div>
                <div className="r-body"><h3>{r.title}</h3><p className="r-abs">{r.abstract}</p></div>
              </article>
            ))}</div> : <EmptyState icon="research" title="No research yet"/>)}
            {tab==='QUESTIONS' && (questions.length ? <div className="qna-list">{questions.map(q => (
              <article key={q.id} className="qna-card" onClick={() => navigate(`/qna/${q.id}`)}>
                <header><Avatar initials={me.initials} color={me.avc} size={36} src={me.profileImage}/><div><div className="qna-name"><b>{me.full}</b></div><div className="qna-sub">{q.time}</div></div>
                  {q.hasAcceptedAnswer ? <span className="status answered"><Icon name="check" className="xs"/>resolved</span> : <span className={'status ' + q.status.toLowerCase()}>{q.status.toLowerCase()}</span>}</header>
                <h3>{q.title}</h3><p className="qna-body">{q.body}</p>
              </article>
            ))}</div> : <EmptyState icon="qna" title="No questions yet" sub="Ask the community something."/>)}
            {tab==='REELS' && (reels.length
              ? <div className="feed-list">{reels.map((p,i)=><PostCard key={p.id} post={p} index={i} reelScope="author" onOpenComments={() => navigate(`/posts/${p.id}`)} {...cardOwnership(p)}/>)}</div>
              : <EmptyState icon="reels" title="No reels yet" sub="Share a 60-second reflection."/>)}
            {tab==='SAVED' && (posts.filter(p=>p.saved).length ? <div className="feed-list">{posts.filter(p=>p.saved).map((p,i)=><PostCard key={p.id} post={p} index={i} onOpenComments={() => navigate(`/posts/${p.id}`)} {...cardOwnership(p)}/>)}</div> : <EmptyState icon="bookmark" title="Nothing saved here" sub="Use the Saved button above to see all bookmarks."/>)}
          </div>
        )}
      </div>
      {hlOpen && <HighlightViewer highlight={hlOpen} author={me} owner onClose={() => setHlOpen(null)}/>}
      {followList && <FollowListModal userId={me.id} mode={followList.mode} onClose={() => setFollowList(null)}/>}
      {viewer}
    </div>
  )
}
