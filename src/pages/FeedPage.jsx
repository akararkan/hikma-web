/* =========================================================
   Feed page — the RANKED home screen.
   ---------------------------------------------------------
   One request renders the whole thing (HOME_FEED guide §1):

     GET /api/v1/posts/feed/home
       → { items, nextCursor, ranked }

   Three candidate sources land in `items`, already scored,
   safety-filtered and diversity-re-ranked server-side, each
   labelled with its provenance in `source`:

     FOLLOWING / SELF  the social graph (posts, research, Q&A)
     EXPLORE           trending reels from people you DON'T follow

   Three rules follow from that and are load-bearing here:

   1. RENDER IN ORDER. The server ranked and diversified the page;
      re-sorting it client-side would undo the diversity pass.
   2. PAGINATE ON `nextCursor`, never on item order — a ranked page
      is not chronological, so `items.at(-1).createdAt` would skip
      and loop. (The legacy bare-array `/feed` is the one place
      that derivation is still valid, which is why the server
      tail-pins its oldest row there. This page doesn't use it.)
   3. CURSOR PAGES CARRY ONLY ITEMS. The explore slice is a
      FIRST-PAGE injection, so a later page having none of it is normal.
   ========================================================= */
import React from 'react'
import { canEditContent } from '../lib/roles.js'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Pills, Seam, EmptyState } from '../components/nibras/kit.jsx'
import { Icon, Avatar, fmt, showToast } from '../components/ui.jsx'
import { uiConfirm } from '../components/Dialog.jsx'
import { PostCard } from '../components/PostCard.jsx'
import { FeedResearchCard, FeedQuestionCard } from '../components/FeedCards.jsx'
import { StoryViewer } from '../components/StoryViewer.jsx'
import { StoriesRail } from '../components/StoriesRail.jsx'
import { PymkCarousel, PymkRail, RailCard, RailSkeleton } from '../components/PeopleYouMayKnow.jsx'
import { authorOf } from '../lib/userView.js'
import { useStoryTray, invalidateTray } from '../lib/storyTray.js'
import { openCompose, openComposeEdit } from '../lib/openCompose.js'
import { useAuth } from '../context/AuthContext.jsx'
import { api, FEED_SURFACE } from '../api/index.js'
import { setPostLike } from '../lib/postLikes.js'
import { ReelsUnit } from '../components/feed/ReelsUnit.jsx'
import { SocialContextBar } from '../components/feed/SocialContextBar.jsx'
import { showFeedUndo } from '../components/feed/feedDialogBus.js'
import { setImpressionContext, flushImpressions, useImpressionRef } from '../lib/feedImpressions.js'
import { TrendingScopePicker } from '../components/feed/TrendingScopePicker.jsx'
import { SubPills } from '../components/feed/SubPills.jsx'

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

/* The composer row — the first row of the timeline, as in the app (ComposerRow): your own face, an invitation in a
   round well (the same door as "Post"), and the quick ways in. A square row like every other; only the well, the
   face and the icon buttons are round. On a phone two quick actions fit beside the well; the rest are one tap away
   in Create. */
function ComposerBar({ me }) {
  const nav = useNavigate()
  const first = String(me.full || '').trim().split(/\s+/)[0]
  const invite = first && me.id !== 'me' ? `What’s on your mind, ${first}?` : 'What’s on your mind?'
  const ICO = cn('size-11 flex-none cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground', FOCUS)
  return (
    <section className="flex items-center gap-2 bg-background px-4 py-3" aria-label="Create a post">
      <button type="button" aria-label="Your profile" onClick={() => nav('/profile')} className={cn('flex-none cursor-pointer rounded-full', FOCUS)}>
        <Avatar initials={me.initials} color={me.avc} size={40} src={me.profileImage}/>
      </button>
      <button type="button" onClick={() => openCompose('TEXT')}
        className={cn('ms-1 h-11 min-w-0 flex-1 cursor-pointer truncate rounded-pill bg-muted px-4 text-start text-callout text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground', FOCUS)}>
        <span dir="auto">{invite}</span>
      </button>
      <button type="button" className={cn(ICO, 'grid')} title="Photo" aria-label="Photo post" onClick={() => nav('/create/post/pick')}><Icon name="image"/></button>
      <button type="button" className={cn(ICO, 'grid')} title="Reel" aria-label="Reel" onClick={() => nav('/create/reel/record')}><Icon name="reels"/></button>
      <button type="button" className={cn(ICO, 'hidden sm:grid')} title="Voice" aria-label="Voice note" onClick={() => openCompose('VOICE_POST')}><Icon name="mic"/></button>
      <button type="button" className={cn(ICO, 'hidden sm:grid')} title="Ask" aria-label="Ask a question" onClick={() => openCompose('QUESTION')}><Icon name="qna"/></button>
    </section>
  )
}

/* Skeleton feed — shown while page 1 loads. Mirrors the post row's real geometry (author line, two text lines, a
   rounded media plate, the action row) with the same seam between rows, so the swap to content moves nothing. */
function FeedSkeleton({ n = 3 }) {
  return (
    <div aria-busy="true" aria-label="Loading the feed">
      {Array.from({ length: n }).map((_, i) => (
        <React.Fragment key={i}>
          {i > 0 && <Seam/>}
          <div className="bg-background px-4 pt-3 pb-4" aria-hidden="true">
            <div className="flex items-center gap-3">
              <Skeleton className="size-10 flex-none rounded-full"/>
              <div className="flex flex-1 flex-col gap-2"><Skeleton className="h-3.5 w-2/5"/><Skeleton className="h-3 w-1/4"/></div>
            </div>
            <Skeleton className="mt-4 h-3.5 w-11/12"/>
            <Skeleton className="mt-2 h-3.5 w-8/12"/>
            <Skeleton className="mt-4 aspect-[16/10] w-full rounded-card"/>
            <div className="mt-4 flex gap-3"><Skeleton className="h-8 w-16 rounded-pill"/><Skeleton className="h-8 w-16 rounded-pill"/><Skeleton className="h-8 w-16 rounded-pill"/></div>
          </div>
        </React.Fragment>
      ))}
    </div>
  )
}

/* One row of a rail card: a real button, 44px tall or more, the whole row is the target. */
function RailRow({ onClick, className, children }) {
  return (
    <button type="button" onClick={onClick}
      className={cn('-mx-2 flex min-h-11 w-[calc(100%+1rem)] cursor-pointer flex-col justify-center rounded-md px-2 py-1.5 text-start transition-colors hover:bg-muted', FOCUS, className)}>
      {children}
    </button>
  )
}

/* Trending topics — pre-ranked tags (TAGS_API §1). Fetches the top 20 and
   rotates through them a page (5) at a time, so the card feels alive; refetches
   periodically since the server leaderboard rebuilds every ~10 min. */
const TREND_PAGE = 5
function TrendingCard({ navigate }) {
  const [tags, setTags] = React.useState([])
  const [loaded, setLoaded] = React.useState(false)
  const [page, setPage] = React.useState(0)
  React.useEffect(() => {
    let alive = true
    const load = () => api.tags.trending({ scope: 'ALL', limit: 20 })
      .then(rows => {
        if (!alive) return
        // Dedupe by tag: the endpoint can return the same tag twice (seen on
        // live data), and `key={t.tag}` below needs one row per tag.
        const seen = new Set()
        setTags((rows || []).filter(t => t.tag && !seen.has(t.tag) && seen.add(t.tag)))
      })
      .catch(() => {})
      .finally(() => { if (alive) setLoaded(true) })
    load()
    // PERF: a hidden tab does not refetch or animate (background timers cost battery and data on phones).
    const refetch = setInterval(() => { if (document.visibilityState === 'visible') load() }, 180000)   // 3 min
    return () => { alive = false; clearInterval(refetch) }
  }, [])
  const pages = Math.max(1, Math.ceil(tags.length / TREND_PAGE))
  React.useEffect(() => {
    setPage(0)
    if (tags.length <= TREND_PAGE) return
    const rot = setInterval(() => { if (document.visibilityState === 'visible') setPage(p => (p + 1) % pages) }, 5000)
    return () => clearInterval(rot)
  }, [tags.length, pages])
  /* UI-W-004: reserve the loaded card's height (title + 5 rows + dots) until the
     first answer — returning null and then a tall card shifted the whole rail. */
  if (!loaded) return <RailSkeleton title="Trending topics" minHeight={308} rows={TREND_PAGE}/>
  if (!tags.length) return null
  const start = page * TREND_PAGE
  let shown = tags.slice(start, start + TREND_PAGE)
  // Wrap the tail with rows from the head — but only when there are MORE tags
  // than one page, or the pad would re-list this page's own rows (duplicate
  // keys, doubled entries) whenever fewer than TREND_PAGE tags exist at all.
  if (shown.length < TREND_PAGE && tags.length > TREND_PAGE) {
    shown = [...shown, ...tags.slice(0, TREND_PAGE - shown.length)]
  }
  return (
    <RailCard title="Trending topics">
      <div key={page} className="flex animate-in flex-col fade-in-0 duration-300">
        {shown.map(t => (
          <RailRow key={t.tag} onClick={() => navigate(`/tags/${encodeURIComponent(t.tag)}`)} className="flex-row items-center justify-start gap-3">
            <span className="min-w-0 flex-1 truncate text-callout font-semibold text-foreground" dir="auto">#{t.tag}</span>
            <span className="flex-none text-footnote text-muted-foreground tabular-nums">{fmt(t.usageCount)} posts</span>
          </RailRow>
        ))}
      </div>
      {pages > 1 && (
        <div className="mt-2 flex justify-center gap-1.5" aria-hidden="true">
          {Array.from({ length: pages }).map((_, i) => <i key={i} className={cn('h-1.5 rounded-full transition-all', i === page ? 'w-4 bg-primary' : 'w-1.5 bg-border')}/>)}
        </div>
      )}
    </RailCard>
  )
}

function FeedRail({ navigate }) {
  const [questions, setQuestions] = React.useState(null)   // null = loading (UI-W-004)
  React.useEffect(() => {
    let alive = true
    api.qna.feed({ limit: 4 })
      .then(r => { if (alive) setQuestions((r.items || []).filter(q => q.status === 'OPEN').slice(0, 3)) })
      .catch(() => { if (alive) setQuestions([]) })
    return () => { alive = false }
  }, [])
  return (
    <aside aria-label="More on Nibras" className="sticky top-0 hidden max-h-dvh min-w-0 flex-col gap-4 overflow-y-auto py-4 [scrollbar-width:none] lg:flex">
      <TrendingCard navigate={navigate}/>

      {/* The friend-suggestion engine, not a "who to follow" list: every row
          carries the WHY the engine computed it (mutual follows, contacts,
          shared groups, institution…), which is the difference between a
          recommendation and a random user. */}
      <PymkRail limit={5}/>

      {questions === null ? <RailSkeleton title="Open questions" minHeight={300} rows={3}/> : (
        <RailCard title="Open questions">
          {questions.length ? (
            <div className="flex flex-col">
              {questions.map(q => (
                <RailRow key={q.id} onClick={() => navigate(`/qna/${q.id}`)} className="gap-0.5 py-2">
                  <span className="line-clamp-2 text-callout font-semibold leading-snug text-foreground" dir="auto">{q.title}</span>
                  <span className="truncate text-footnote text-muted-foreground">{fmt(q.answers)} {q.answers === 1 ? 'answer' : 'answers'} · {authorOf(q).full} · {fmt(q.views)} views</span>
                </RailRow>
              ))}
            </div>
          ) : <p className="py-2 text-sm text-muted-foreground">No open questions right now.</p>}
          <Button type="button" variant="secondary" className="mt-2 w-full" onClick={() => navigate('/qna')}>Browse all questions</Button>
        </RailCard>
      )}

      <RailCard title="Discover">
        <div className="flex flex-col">
          {[
            ['/reels', 'Watch reels', 'Short reflections & lessons'],
            ['/reels/watched', 'Your watch history', 'Reels you’ve watched'],
            ['/research', 'Browse research', 'Peer publications with Nibras codes'],
            ['/explore', 'Explore sounds & topics', 'Find creators and audio'],
          ].map(([to, title, sub]) => (
            <RailRow key={to} onClick={() => navigate(to)} className="gap-0.5">
              <span className="text-callout font-semibold text-foreground">{title}</span>
              <span className="text-footnote text-muted-foreground">{sub}</span>
            </RailRow>
          ))}
        </div>
      </RailCard>
    </aside>
  )
}


/* The three tabs, and what each one actually ASKS FOR:

     FOR_YOU   the ranked pipeline (`ranked` defaults to true) — engagement ×
               affinity × freshness, plus the explore injections.
     LATEST    `ranked=false`: the exact pre-ranking chronological read of the
               social graph. Same response shape, no injections, newest first.
               It is labelled by its ORDER rather than by its source because
               that is the only thing a reader can tell apart from "For you".
     (There is no per-account-type tab: everyone can publish everything.) */
const TABS = [
  ['FOR_YOU',   'For you',    'Ranked for you — people you follow, friend activity, your interests and a few discoveries'],
  ['FOLLOWING', 'Following',  'Only the people you follow'],
  ['FRIENDS',   'Friends',    'What people you follow are reading, discussing and sharing'],
  ['TRENDING',  'Trending',   'Popular right now'],
  ['RESEARCH',  'Research',   'Publications and papers'],
  ['QUESTIONS', 'Questions',  'Open questions from the community'],
]
/* Tab → the v2 feed mode it reads. */
const MODE_OF_TAB = { FOR_YOU: 'for-you', FOLLOWING: 'latest', FRIENDS: 'friends', TRENDING: 'trending', RESEARCH: 'research', QUESTIONS: 'questions' }
const isFeedTab = (t) => t in MODE_OF_TAB
const TAB_ITEMS = TABS.map(([value, label]) => ({ value, label }))
const ORDERS = [{ value: 'latest', label: 'Latest' }, { value: 'top', label: 'Top' }]
const EMPTY = {
  FOR_YOU: ['Your feed is quiet', 'Follow creators, or create the first post.'],
  FOLLOWING: ['Nothing from people you follow yet', 'Follow creators to fill this tab.'],
  FRIENDS: ['No friend activity yet', 'When people you follow like, comment on or share posts, they appear here.'],
  TRENDING: ['Nothing trending yet', 'Check back soon.'],
  RESEARCH: ['No research yet', 'New publications will appear here.'],
  QUESTIONS: ['No open questions right now', 'Ask one — the community is listening.'],
}
const unavailable = (e) => [404, 405, 501].includes(e?.status)

/* Tracks an impression for rows PostCard does not own (research / question cards). */
function Tracked({ id, index, children }) {
  const ref = useImpressionRef(id, index, true)
  return <div ref={ref}>{children}</div>
}

/* Where the "People you may know" strip sits in the timeline (0-based). Third
   card: past the fold's first read, before the reader has committed to a
   scroll. A short page simply never reaches it — which is correct, a two-post
   feed should not be mostly suggestions.

   Further slots repeat every PYMK_EVERY cards for long scrolls. They do NOT
   bypass the cooldown: each mount freezes its own pymkDue() decision, so when
   the slot-3 strip showed (and burned the clock), the deeper mounts render
   null and cost nothing — a later slot only materialises when the window has
   reopened by the time its page of the feed loads. */
const PYMK_SLOT = 3
const PYMK_EVERY = 21

export function FeedPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const me = user || { id:'me', full:'You', handle:'you', initials:'Y', avc:'linear-gradient(135deg,#1f4e7e,#00172f)' }
  const [posts, setPosts] = React.useState([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState(false)
  const [myStories, setMyStories] = React.useState([])
  const [storyOpen, setStoryOpen] = React.useState(null)
  const [more, setMore] = React.useState(false)
  const [end, setEnd] = React.useState(false)
  const [cursor, setCursor] = React.useState(null)    // server's nextCursor — the ONLY cursor
  const [fresh, setFresh] = React.useState(0)         // FEED_NEW_POST hints since the last load
  const [feedTab, setFeedTab] = React.useState('FOR_YOU')
  const [order, setOrder] = React.useState('latest')            // Following: 'latest' (chronological) | 'top' (ranked)
  const [flags, setFlags] = React.useState({ allCaughtUp: false, degraded: false })
  const sessionRef = React.useRef(null)                         // the server's feedSessionId for THIS scroll
  const legacyRef = React.useRef(false)                         // v2 unavailable → the old /posts/feed/home
  const loadedIso = React.useRef(new Date().toISOString())      // `since` for the New posts pill
  const dropped = React.useRef(new Map())                       // postId → { rows, index } — what Undo puts back
  /* Followed accounts with a live story. Assembled client-side because the
     backend exposes no tray LIST endpoint — see lib/storyTray.js. */
  const tray = useStoryTray(me.id)

  /* The mode is derived from the tab. */
  const [feedMode, setFeedMode] = React.useState('for-you')
  const mode = feedMode === 'latest' && order === 'top' ? 'top' : feedMode
  /* Trending scope (§18): everywhere · the viewer's language community · one topic subtree. */
  const [trendScope, setTrendScope] = React.useState({ scope: 'global', scopeId: null })
  const scopeKey = mode === 'trending' ? `${trendScope.scope}:${trendScope.scopeId ?? ''}` : ''
  const pickTab = (k) => {
    setFeedTab(k)
    if (MODE_OF_TAB[k]) setFeedMode(MODE_OF_TAB[k])
  }

  /* One page of the chosen feed. Feed v2 is the default; a backend without it
     (404/405/501 on the FIRST page of for-you / following) falls back to the
     legacy ranked home so the web never goes blank. Responses are rendered IN
     ORDER and paginated on the server's cursor only. */
  const read = React.useCallback(async (cursor) => {
    if (legacyRef.current) {
      const res = await api.posts.home({ pageSize: 20, cursor, ranked: mode === 'latest' ? false : undefined })
      return { items: res.items || [], nextCursor: res.nextCursor || null, sessionId: null, allCaughtUp: false, degraded: false }
    }
    const scope = mode === 'trending' ? { scope: trendScope.scope, scopeId: trendScope.scopeId ?? undefined } : null
    return api.feed.load(mode, { cursor, limit: 20, sessionId: cursor ? sessionRef.current : null, ...scope })
    // `scopeKey` stands for trendScope (a new object per pick); it re-keys the read only for Trending.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, scopeKey])

  const apply = (res, first) => {
    sessionRef.current = res.sessionId || sessionRef.current
    setImpressionContext(FEED_SURFACE[mode] || 'FOR_YOU', sessionRef.current)
    setPosts(ps => {
      if (first) return res.items
      const seen = new Set(ps.map(p => (p.kind || 'POST') + ':' + p.id))      // never a duplicate row, never a re-sort
      return [...ps, ...res.items.filter(p => !seen.has((p.kind || 'POST') + ':' + p.id))]
    })
    setCursor(res.nextCursor || null)
    setFlags({ allCaughtUp: !!res.allCaughtUp, degraded: !!res.degraded })
  }

  // A refresh starts a NEW server session: omit the old id so the slot budgets reset.
  const load = React.useCallback(() => {
    setLoading(true); setError(false); setEnd(false); setFresh(0)
    sessionRef.current = null; dropped.current.clear()
    loadedIso.current = new Date().toISOString()
    legacyRef.current = false
    const go = () => read(null).then(res => { apply(res, true); if (!res.nextCursor) setEnd(true) })
    go()
      .catch(e => {
        if (unavailable(e) && (mode === 'for-you' || mode === 'latest' || mode === 'top')) {
          legacyRef.current = true
          return read(null).then(res => { apply(res, true); if (!res.nextCursor) setEnd(true) })
        }
        throw e
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read, mode])

  /* Pagination is the server's cursor verbatim. Two independent end
     conditions, because either can come first: a null `nextCursor` (the
     window ran out) and an empty page (everything in it was dropped by the
     eligibility gate). */
  const loadMore = () => {
    if (more || end || !cursor) return
    setMore(true)
    read(cursor)
      .then(res => { apply(res, false); if (!res.nextCursor || !(res.items || []).length) setEnd(true) })
      .catch(() => {}).finally(() => setMore(false))
  }

  React.useEffect(() => { load() }, [load])
  // What was SEEN before the feed changed is reported before the new one starts counting.
  React.useEffect(() => () => { void flushImpressions(true) }, [mode])

  /* Revalidate on return. The route remounts on navigation (fresh fetch), but
     a tab left open in the background can sit on hours-old rows. When the tab
     becomes visible again — or the window regains focus — refetch page 1 if
     the last load is older than STALE_MS. */
  const loadedAt = React.useRef(0)
  React.useEffect(() => { if (!loading) loadedAt.current = Date.now() }, [loading])
  React.useEffect(() => {
    const STALE_MS = 120_000
    const revalidate = () => {
      if (document.visibilityState !== 'visible') return
      if (!loadedAt.current) return                      // first load still in flight
      if (Date.now() - loadedAt.current < STALE_MS) return
      load()
    }
    document.addEventListener('visibilitychange', revalidate)
    window.addEventListener('focus', revalidate)
    return () => {
      document.removeEventListener('visibilitychange', revalidate)
      window.removeEventListener('focus', revalidate)
    }
  }, [load])

  /* "New posts" pill (guide §3). The notification stream's FEED_NEW_POST is a
     HINT, not content: a ranked feed cannot blindly prepend a row — its slot
     is decided by the score and the diversity pass — so the arrival is
     counted, shown as a pill, and only a tap refetches page 1. Hints that
     arrive while the Latest tab is open are just as valid (a new post is a new
     post), so the pill is shared by both feed modes. */
  React.useEffect(() => api.notifications.subscribe({
    onFeedNewPost: () => setFresh(n => n + 1),
  }), [])
  /* …and the server's own count, asked lazily while the tab is visible: how many
     followed posts are newer than this page's load time. The larger of the two
     numbers wins, so neither source can make the pill under-count. */
  React.useEffect(() => {
    if (legacyRef.current || !['for-you', 'latest', 'top'].includes(mode)) return undefined
    const poll = () => {
      if (document.visibilityState !== 'visible') return
      api.feed.newCount(loadedIso.current)
        .then(r => { const n = Math.max(0, Number(r?.count) || 0); if (n) setFresh(f => Math.max(f, n)) })
        .catch(() => {})
    }
    const t = setInterval(poll, 90_000)
    return () => clearInterval(t)
  }, [mode])

  const showFresh = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
    load()
  }
  const loadStories = React.useCallback(() => {
    if (me.id) api.stories.byAuthor(me.id).then(s => setMyStories(s || [])).catch(() => {})
  }, [me.id])
  React.useEffect(() => { loadStories() }, [loadStories])
  // A freshly-added story shows up immediately (no reload). The shared tray
  // cache is dropped too — my own post doesn't change other people's rows, but
  // deleting my last frame does change whether MY tile belongs in the rail.
  React.useEffect(() => {
    const refresh = () => { invalidateTray(); loadStories() }
    window.addEventListener('ika:story-created', refresh)
    window.addEventListener('ika:story-deleted', refresh)
    return () => { window.removeEventListener('ika:story-created', refresh); window.removeEventListener('ika:story-deleted', refresh) }
  }, [loadStories])
  React.useEffect(() => {
    const onCreated = (e) => { if (e.detail) setPosts(ps => [e.detail, ...ps]) }
    const onUpdated = (e) => { if (e.detail) setPosts(ps => ps.map(p => p.id === e.detail.id ? e.detail : p)) }
    window.addEventListener('ika:post-created', onCreated)
    window.addEventListener('ika:post-updated', onUpdated)
    return () => { window.removeEventListener('ika:post-created', onCreated); window.removeEventListener('ika:post-updated', onUpdated) }
  }, [])

  /* Prefetch the next page ~2 viewports before the reader reaches the end, so
     scrolling never hits a wall. Callback ref (not effect) because the
     sentinel mounts/unmounts with the Load-more block; loadMore's own guards
     (more/end/cursor) make repeat fires free. The button stays as the
     keyboard/failure fallback. */
  const loadMoreRef = React.useRef(loadMore)
  React.useEffect(() => { loadMoreRef.current = loadMore })   // after every render, per the ref rules
  const ioRef = React.useRef(null)
  const sentinelRef = React.useCallback(node => {
    ioRef.current?.disconnect()
    ioRef.current = null
    if (!node) return
    const io = new IntersectionObserver(
      entries => { if (entries.some(e => e.isIntersecting)) loadMoreRef.current() },
      { rootMargin: '1200px 0px' })
    io.observe(node)
    ioRef.current = io
  }, [])

  const patch = (id, fn) => setPosts(ps => ps.map(p => p.id === id ? fn(p) : p))
  /* Reactions. On a v2 row both endpoints are IDEMPOTENT (set, not flip): a
     retried request can never undo the first, and the answer's `reacted` is the
     truth. A legacy row keeps the old toggle. */
  const setReaction = (id, liked, type) => patch(id, p => ({
    ...p, liked, myReaction: liked ? (type || p.myReaction || 'LIKE') : null,
    likes: Math.max(0, p.likes + (!!p.liked === liked ? 0 : liked ? 1 : -1)),
  }))
  const like = (id) => {
    const row = posts.find(p => p.id === id)
    if (!row) return
    const was = !!row.liked, prevType = row.myReaction
    setReaction(id, !was)
    const call = row._story
      ? (was ? api.feed.unlike(id) : api.feed.like(id)).then(r => { if (r && typeof r.reacted === 'boolean' && r.reacted !== !was) setReaction(id, r.reacted) })
      : setPostLike(id, !was).then(t => { if (t !== !was) setReaction(id, t) })
    call.catch(() => { setReaction(id, was, prevType) })   // roll back
  }
  const react = (id, type) => {
    const row = posts.find(p => p.id === id)
    if (!row) return
    if (row.liked && row.myReaction === type) { like(id); return }     // picking what you already have takes it back
    const was = !!row.liked, prevType = row.myReaction
    setReaction(id, true, type)
    api.feed.react(id, type).catch(() => { setReaction(id, was, prevType) })
  }

  /* Feedback: the row leaves at once; Undo puts it back where it was. */
  const dropPost = (id) => {
    setPosts(ps => {
      const idx = ps.findIndex(p => p.id === id)
      if (idx >= 0) dropped.current.set(id, { rows: ps.filter(p => p.id === id), index: idx })
      return ps.filter(p => p.id !== id)
    })
  }
  const restorePost = (id) => {
    const d = dropped.current.get(id)
    if (!d) return
    dropped.current.delete(id)
    setPosts(ps => {
      if (ps.some(p => p.id === id)) return ps
      const next = ps.slice(); next.splice(Math.min(d.index, next.length), 0, ...d.rows); return next
    })
  }
  const surface = FEED_SURFACE[mode] || 'FOR_YOU'
  /* Research and question rows: the feed-feedback API resolves POST rows only, so hiding one is local to this page
     (with Undo) — the card says so in its menu tooltip. */
  const hideLight = (row) => {
    dropPost(row.id)
    showFeedUndo(row.kind === 'RESEARCH' ? 'Publication hidden from this feed' : 'Question hidden from this feed', () => restorePost(row.id))
  }
  const feedCtx = {
    impressions: true,
    surface,
    onFeedback: (kind, postId) => { if (kind !== 'MUTE_FRIEND_ACTIVITY') dropPost(postId) },
    onUndone: restorePost,
    showFewer: async (post) => {
      try {
        const res = await api.feed.feedback({ postId: post.id, kind: 'SHOW_FEWER', scope: 'POST', surface })
        dropPost(post.id)
        showFeedUndo('Got it — fewer posts like this', async () => { if (res?.feedbackId) await api.feed.undoFeedback(res.feedbackId); restorePost(post.id) })
      } catch { showToast('Could not save that', 'err') }
    },
    moreLikeThis: async (post) => {
      try {
        await api.feed.feedback({ postId: post.id, kind: 'MORE_LIKE_THIS', scope: 'POST', surface })
        showToast('Got it — more like this')
      } catch { showToast('Could not save that', 'err') }
    },
    hide: async (post) => {
      try {
        const res = await api.feed.feedback({ postId: post.id, kind: 'HIDE', scope: 'POST', surface })
        dropPost(post.id)
        showFeedUndo('Post hidden', async () => { if (res?.feedbackId) await api.feed.undoFeedback(res.feedbackId); restorePost(post.id) })
      } catch { showToast('Could not hide the post', 'err') }
    },
    muteFriend: async (actor) => {
      try {
        await api.feed.muteFriendActivity(actor.id)
        // their activity no longer headlines anything on this page
        setPosts(ps => ps.map(p => (p._story?.social?.actors || []).some(a => a.id === actor.id)
          ? { ...p, _story: { ...p._story, social: null, featured: (p._story.featured || []).filter(f => f.author.id !== actor.id) } } : p))
        showFeedUndo(`${actor.name.split(' ')[0]}’s activity muted`, () => api.feed.unmuteFriendActivity(actor.id))
      } catch { showToast('Could not mute', 'err') }
    },
  }
  const save = (id) => {
    const was = posts.find(p=>p.id===id)?.saved
    patch(id, p => ({ ...p, saved:!p.saved, saves:p.saves + (p.saved?-1:1) }))
    showToast(was?'Removed from saved':'Saved to collection')
    api.posts.toggleSave(id)
      .then(r => { if (r && typeof r.saved === 'boolean') patch(id, p => ({ ...p, saved:r.saved })) })   // trust server
      .catch(() => { patch(id, p => ({ ...p, saved:was, saves:p.saves + (was?1:-1) })); showToast('Could not update saved') })   // roll back
  }
  const share = (id) => { patch(id, p => ({ ...p, shares:p.shares + 1 })); showToast('Share link copied'); api.posts.share(id).catch(() => {}) }
  // DELETE /api/v1/posts/{id} (§6.5, author-only) — optimistic remove, reload on failure
  const del = async (id) => {
    const ok = await uiConfirm({ title:'Delete this post?', message:'This cannot be undone. The post will be removed for everyone.', confirmLabel:'Delete', danger:true, icon:'close' })
    if (!ok) return
    setPosts(ps => ps.filter(p => p.id !== id))
    api.posts.remove(id).then(() => showToast('Post deleted')).catch(() => { showToast('Could not delete post'); load() })
  }

  // Every tab reads one mode of the v2 feed, so what is shown is simply what was loaded.
  const shown = posts
  const feedOn = !loading && !error && isFeedTab(feedTab)

  return (
    <div className="nb mx-auto grid w-full min-w-0 grid-cols-1 justify-center pb-24 sm:px-6 lg:grid-cols-[minmax(0,40rem)_20rem] lg:gap-8">
      {/* The feed column: 40rem and never wider. Rows are square and edge to edge; the seam bar separates them. */}
      <div className="mx-auto w-full max-w-[40rem] min-w-0">
        {/* Feed tabs: round pills in a header that stays put. Arrow keys move between them (kit Pills). */}
        <header className="sticky top-14 z-20 bg-background/95 pt-3 backdrop-blur sm:top-0">
          <Pills label="Feed" items={TAB_ITEMS} value={feedTab} onChange={pickTab} className="sm:px-4"/>
          {feedTab === 'TRENDING' && <TrendingScopePicker value={trendScope} onChange={setTrendScope}/>}
          {feedTab === 'FOLLOWING' && <SubPills label="Order" items={ORDERS} value={order} onChange={setOrder}/>}
        </header>
        <p className="sr-only" role="status">{(TABS.find(t => t[0] === feedTab) || TABS[0])[2]}</p>

        <StoriesRail
          me={me}
          myStories={myStories}
          tray={tray}
          onCreate={() => navigate('/create/story/camera')}
          onOpen={(authorId, author, plan) => setStoryOpen({ authorId, author, ...(plan || {}) })}
          openFor={storyOpen?.authorId || null}
        />
        <Seam/>
        <ComposerBar me={me}/>
        <Seam/>

        {/* A ranked feed can't prepend — see the effect that counts these. It floats over the first row. */}
        {fresh > 0 && isFeedTab(feedTab) && !loading && (
          <div className="sticky top-28 z-10 flex h-0 justify-center sm:top-16">
            <Button type="button" size="sm" className="mt-2 h-11 shadow-md sm:h-9" onClick={showFresh}>
              <Icon name="chevup" className="xs"/>
              {fresh === 1 ? 'New post' : `${fmt(fresh)} new posts`}
            </Button>
          </div>
        )}

        {loading ? <FeedSkeleton/>
          : error ? (
            <EmptyState icon="feed" title="Couldn’t load the feed" text="Check your connection and try again."
              action={<Button type="button" variant="secondary" onClick={load}>Try again</Button>}/>
          )
          : !shown.length ? <EmptyState icon="feed" title={(EMPTY[feedTab] || EMPTY.FOR_YOU)[0]} text={(EMPTY[feedTab] || EMPTY.FOR_YOU)[1]}/>
          : (
            <div className="nb-feed-list nb-plain">
              {shown.map((p, i) => {
                const key = (p.kind || 'POST') + ':' + p.id
                /* People you may know, injected a few cards down — far enough
                   in that the reader has met real content first, near enough
                   that they reach it without scrolling for it. Only on the
                   feed tabs, and only once: the component renders nothing
                   while loading or when the engine returned no one (and then
                   leaves no seam behind either — the seam is its `after`). */
                const pymkHere = i === PYMK_SLOT || (i > PYMK_SLOT && (i - PYMK_SLOT) % PYMK_EVERY === 0)
                const pymk = pymkHere && isFeedTab(feedTab) ? <PymkCarousel limit={12} after={<Seam/>}/> : null
                // Mixed feed: dispatch on entityType (carried as `kind`) FIRST.
                let card
                if (p.kind === 'REELS_UNIT') {
                  if (!p.reels?.length) return null
                  card = <ReelsUnit reels={p.reels} onOpen={(r) => navigate(`/reels/${r.id}`)} onSeeAll={() => navigate('/reels')}/>
                } else if (p.kind === 'RESEARCH') {
                  card = (
                    <Tracked id={p.id} index={i}>
                      <FeedResearchCard item={p} navigate={navigate} owner={canEditContent(me, p)} onHide={() => hideLight(p)}/>
                      {p._story?.social && <SocialContextBar social={p._story.social} placement="FOOTER"/>}
                    </Tracked>
                  )
                } else if (p.kind === 'QUESTION') {
                  card = (
                    <Tracked id={p.id} index={i}>
                      <FeedQuestionCard item={p} navigate={navigate} owner={canEditContent(me, p)} onHide={() => hideLight(p)}/>
                      {p._story?.social && <SocialContextBar social={p._story.social} placement="FOOTER"/>}
                    </Tracked>
                  )
                } else {
                  card = (
                    <PostCard post={p} index={i} priority={i === 0} onLike={like} onReact={p._story ? react : undefined} feedCtx={p._story ? feedCtx : undefined} onSave={save} onShare={share}
                      onOpenComments={() => navigate(`/posts/${p.id}`)}
                      owner={p.source === 'SELF' || canEditContent(me, p)}
                      /* Push the cleared status back into the row. Without this
                         the list keeps its stale 'PENDING_REVIEW' forever, and
                         because the card resets its local state on the PARENT's
                         status, a SECOND hold — an edit that lands borderline —
                         would find that state unchanged and render no badge at
                         all. Syncing here is what makes the reset key work. */
                      onModerationCleared={fresh => patch(p.id, x => ({ ...x, status: fresh.status }))}
                      onEdit={() => openComposeEdit(p)} onDelete={del}/>
                  )
                }
                return (
                  <React.Fragment key={key}>
                    {i > 0 && <Seam/>}
                    {pymk}
                    {card}
                  </React.Fragment>
                )
              })}
            </div>
          )}

        {/* `end` is the server's answer (null nextCursor / empty page), never a
            guess from how many rows came back. */}
        {feedOn && flags.degraded && (
          <p className="px-4 pt-6 text-center text-sm text-muted-foreground" role="status">Showing a simpler feed right now — personalised ranking is catching up.</p>
        )}
        {feedOn && posts.length > 0 && (end || flags.allCaughtUp) && (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground" role="status">You’re all caught up.</p>
        )}
        {feedOn && posts.length > 0 && !end && (
          <>
            <div ref={sentinelRef} aria-hidden="true"/>
            <div className="px-4 py-4">
              <Button type="button" variant="secondary" className="h-11 w-full" disabled={more} onClick={loadMore}>
                {more ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          </>
        )}
      </div>

      <FeedRail navigate={navigate}/>

      {storyOpen && <StoryViewer authorId={storyOpen.authorId} author={storyOpen.author} queue={storyOpen.queue} start={storyOpen.start} onClose={() => setStoryOpen(null)}/>}
    </div>
  )
}
