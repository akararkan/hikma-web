/* =========================================================
   Activity log — /activity/log (the older history: watched reels, searches, mentions; it moved here when /activity became the
   manage page, docs/activity-manage). The caller's own activity, live.
   Backed by /api/v1/users/me/activity (history + SSE). Rows render
   the server's `label` / `subtitle` / `timeAgo`, group by date, deep-link
   to the referenced content, and support per-row + bulk delete.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Page, PageHeader, Pills, EmptyState, ListSkeleton } from '@/components/nibras/kit'
import { Icon, Avatar, showToast, pressKey } from '../components/ui.jsx'
import { uiConfirm } from '../components/Dialog.jsx'
import { api } from '../api/index.js'
import { RecentlyDeletedLink } from '../components/postActions/RecentlyDeletedLink.jsx'
import { BackButton } from './FollowRequestsPage.jsx'

// Per-activity-type glyph for the row tile (the title text comes from the server's `label`, so this is purely the icon).
// One quiet tint for every tile, like the mobile "Your activity" rows.
const META = {
  POST_CREATED:'compose', POST_REACTION:'heart', POST_COMMENT:'comment',
  POST_COMMENT_REACTION:'heart', POST_SHARE:'share', POST_SAVED:'bookmark',
  REEL_WATCH:'reels',
  GLOBAL_SEARCH:'search', HASHTAG_SEARCH:'hash', MENTION_LOOKUP:'at',
  USER_MENTIONED:'at', PROFILE_VIEW:'eye', FOLLOWED_USER:'follow',
  QNA_QUESTION_CREATED:'qna', QNA_QUESTION_SAVED:'bookmark', QNA_ANSWER_CREATED:'reply',
  QNA_REANSWER_CREATED:'reply', QNA_ANSWER_REACTION:'heart',
  RESEARCH_PUBLISHED:'research', RESEARCH_SAVED:'bookmark', RESEARCH_REACTION:'heart',
  RESEARCH_COMMENT:'comment', RESEARCH_COMMENT_REACTION:'heart',
  STORY_VIEWED:'eye', STORY_REACTED:'heart', STORY_REPLIED:'reply', STORY_POLL_VOTED:'qna',
  SOUND_USED:'music',
}

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'
const TILE = 'grid size-11 flex-none place-items-center rounded-lg bg-accent text-accent-foreground [&_.ico]:size-5'
const ROW = 'flex min-h-16 items-center gap-3 px-4 py-2.5 sm:-mx-3 sm:px-3'

// Tabs → the activity `types` they request from the server. MENTIONS is the
// odd one out: it renders the unified mentions-OF-me feed (GET /mentions/me —
// every surface, actor-hydrated, keyset-paged), not activity rows.
const FILTERS = [
  ['ALL', 'All', null],
  ['POSTS', 'Posts', ['POST_CREATED','POST_REACTION','POST_COMMENT','POST_COMMENT_REACTION','POST_SHARE','POST_SAVED','REEL_WATCH']],
  ['QNA', 'Q&A', ['QNA_QUESTION_CREATED','QNA_QUESTION_SAVED','QNA_ANSWER_CREATED','QNA_REANSWER_CREATED','QNA_ANSWER_REACTION']],
  ['RESEARCH', 'Research', ['RESEARCH_PUBLISHED','RESEARCH_SAVED','RESEARCH_REACTION','RESEARCH_COMMENT','RESEARCH_COMMENT_REACTION']],
  ['SOCIAL', 'Social', ['FOLLOWED_USER','PROFILE_VIEW','USER_MENTIONED','MENTION_LOOKUP']],
  ['MENTIONS', 'Mentions', null],
  ['SEARCH', 'Searches', ['GLOBAL_SEARCH','HASHTAG_SEARCH']],
]
const TYPES_OF = Object.fromEntries(FILTERS.map(([k, , t]) => [k, t]))

// Where the mention happened — suffix for "…mentioned you in a post".
const MENTION_SOURCE = {
  POST: 'in a post', POST_COMMENT: 'in a comment',
  RESEARCH: 'in a research publication', RESEARCH_COMMENT: 'in a research comment',
  QUESTION: 'in a question', QUESTION_ANSWER: 'in an answer',
}
const MENTIONS_PAGE = 20

function bucketOf(createdAt) {
  if (!createdAt) return 'Earlier'
  const d = new Date(createdAt).getTime()
  const now = new Date()
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (d >= startToday) return 'Today'
  if (d >= startToday - 6 * 86400000) return 'This week'
  return 'Earlier'
}

export function ActivityPage() {
  const navigate = useNavigate()
  const [filter, setFilter] = React.useState('ALL')
  const [items, setItems] = React.useState([])
  const [loading, setLoading] = React.useState(true)
  const isMentions = filter === 'MENTIONS'
  // Mentions-of-me is keyset-paged: the cursor is the last row's mentionedAt.
  const [mMore, setMMore] = React.useState(false)
  const [mLoadingMore, setMLoadingMore] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    setLoading(true)
    const load = filter === 'MENTIONS'
      ? api.mentions.me({ limit: MENTIONS_PAGE }).then(rows => {
          if (!alive) return
          setItems(rows || [])
          setMMore((rows || []).length >= MENTIONS_PAGE)
        })
      : api.activity.list({ types: TYPES_OF[filter] || undefined })
          .then(rows => { if (alive) setItems(rows || []) })
    load.catch(() => { if (alive) { setItems([]); setMMore(false) } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [filter])

  const loadMoreMentions = () => {
    const last = items[items.length - 1]
    if (!last?.mentionedAt || mLoadingMore) return
    setMLoadingMore(true)
    api.mentions.me({ limit: MENTIONS_PAGE, cursor: last.mentionedAt })
      .then(rows => {
        setMMore((rows || []).length >= MENTIONS_PAGE)
        setItems(arr => {
          const have = new Set(arr.map(x => x.key))
          return [...arr, ...(rows || []).filter(x => !have.has(x.key))]
        })
      })
      .catch(() => setMMore(false))
      .finally(() => setMLoadingMore(false))
  }

  // Live: prepend new activity rows that fit the active filter (dedupe by id).
  const filterRef = React.useRef(filter); React.useEffect(() => { filterRef.current = filter }, [filter])
  React.useEffect(() => api.activity.stream({
    onActivity: (a) => {
      // The MENTIONS tab holds /mentions/me rows, not activity rows — a live
      // activity frame prepended there would corrupt the list.
      if (filterRef.current === 'MENTIONS') return
      const types = TYPES_OF[filterRef.current]
      if (types && !types.includes(a.type)) return
      setItems(arr => arr.some(x => x.id === a.id) ? arr : [a, ...arr])
    },
  }), [])

  const open = (a) => { if (a.deepLink) navigate(a.deepLink) }
  const del = (id) => { setItems(arr => arr.filter(x => x.id !== id)); api.activity.remove(id).catch(() => {}) }
  const clearAll = async () => {
    const ok = await uiConfirm({ title:'Clear all activity?', message:'This permanently deletes your entire activity history. This cannot be undone.', confirmLabel:'Clear all', danger:true, icon:'trash' })
    if (!ok) return
    setItems([]); api.activity.clear().then(() => showToast('Activity cleared')).catch(() => showToast('Could not clear activity'))
  }

  // Precompute date-group headers (Today / This week / Earlier) before render.
  const grouped = []
  let prevBucket = null
  for (const a of items) { const b = bucketOf(a.createdAt); grouped.push({ a, head: b !== prevBucket ? b : null }); prevBucket = b }

  return (
    <Page>
      <PageHeader back={<BackButton onClick={() => navigate('/activity')}/>} title="Activity log" subtitle="Everything you’ve posted, liked, saved, shared, watched, asked, and searched."
        /* Clear-all erases ACTIVITY history — the mentions feed is not
           activity rows and is not deletable, so don't offer it there. */
        actions={items.length > 0 && !isMentions && (
          <Button type="button" variant="ghost" size="sm" className="h-9 cursor-pointer text-danger hover:bg-danger-soft hover:text-danger [&_.ico]:size-4" onClick={clearAll}><Icon name="trash"/>Clear all</Button>
        )}>
        <Pills label="Activity type" value={filter} onChange={setFilter} items={FILTERS.map(([value, label]) => ({ value, label }))}/>
      </PageHeader>

      <button type="button" onClick={() => navigate('/reels/watched')} className={cn(ROW, 'w-full cursor-pointer text-start hover:bg-muted/60', FOCUS)}>
        <span className={TILE}><Icon name="reels"/></span>
        <span className="flex min-w-0 flex-1 flex-col"><b className="text-callout font-semibold text-foreground">Watched reels</b><span className="truncate text-sm text-muted-foreground">Your reel watch history</span></span>
        <span className="text-muted-foreground [&_.ico]:size-4 rtl:[&_.ico]:-scale-x-100"><Icon name="chevright"/></span>
      </button>

      {/* Posts deleted in the last 30 days (docs/post-actions); the row hides itself on a server that has no such list. */}
      <RecentlyDeletedLink rowClass={ROW} tileClass={TILE}/>

      {loading ? <div role="status" aria-label={isMentions ? 'Loading your mentions…' : 'Loading activity…'}><ListSkeleton rows={6}/></div>
        : !items.length ? (isMentions
          ? <EmptyState icon="at" title="No mentions yet" text="When someone @mentions you in a post, comment, research, or Q&A, it will appear here."/>
          : <EmptyState icon="list" title="No activity yet" text="Your actions across Nibras will appear here."/>)
        : (
          <div>
            {grouped.map(({ a, head }) => {
              const heading = head && <h2 className="px-4 pb-1.5 pt-5 text-callout font-bold text-foreground sm:px-0">{head}</h2>
              const rowCls = cn(ROW, 'outline-none', a.deepLink && 'cursor-pointer hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring')
              const rowProps = a.deepLink ? { role: 'link', tabIndex: 0, onClick: () => open(a), onKeyDown: (e) => { if (e.target === e.currentTarget) pressKey(e) } } : {}
              if (isMentions) {
                // A /mentions/me row: the ACTOR's face, where it happened,
                // the snippet captured at mention time, and the deep link.
                const u = a._actor
                return (
                  <React.Fragment key={a.key}>
                    {heading}
                    <div className={rowCls} data-nb-row {...rowProps}>
                      <div className={cn('relative flex-none rounded-full', u?.id && 'cursor-pointer', FOCUS)} role={u?.id ? 'button' : undefined} tabIndex={u?.id ? 0 : undefined} onKeyDown={u?.id ? pressKey : undefined}
                        aria-label={u?.id ? `${u.full || 'Member'} — profile` : undefined}
                        onClick={(e) => { if (u?.id) { e.stopPropagation(); navigate(`/u/${u.id}`) } }}>
                        <Avatar initials={u.initials} color={u.avc} size={44} src={u.profileImage}/>
                        <span className="absolute -bottom-0.5 -end-0.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground ring-2 ring-background [&_.ico]:size-3" aria-hidden="true"><Icon name="at"/></span>
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <p className="text-callout leading-snug text-foreground"><b className="font-semibold">{u.full}</b> <span className="text-muted-foreground">mentioned you {MENTION_SOURCE[a.sourceType] || ''}</span></p>
                        {a.snippet && <p className="line-clamp-2 text-sm text-muted-foreground" dir="auto">“{a.snippet}”</p>}
                      </div>
                      <span className="flex-none text-footnote text-muted-foreground">{a.time} ago</span>
                    </div>
                  </React.Fragment>
                )
              }
              return (
                <React.Fragment key={a.id}>
                  {heading}
                  <div className={rowCls} data-nb-row {...rowProps}>
                    <span className={TILE}><Icon name={META[a.type] || 'bell'}/></span>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <b className="truncate text-callout font-semibold text-foreground" dir="auto">{a.label}</b>
                      {a.subtitle && <span className="line-clamp-2 text-sm text-muted-foreground" dir="auto">{a.subtitle}</span>}
                    </div>
                    <span className="flex-none text-footnote text-muted-foreground">{a.time}</span>
                    <button type="button" className={cn('-me-2 grid size-11 flex-none cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground sm:size-9 [&_.ico]:size-4', FOCUS)}
                      title="Remove" aria-label={`Remove: ${a.label || 'activity'}`} onClick={(e) => { e.stopPropagation(); del(a.id) }}><Icon name="close"/></button>
                  </div>
                </React.Fragment>
              )
            })}
          </div>
        )}

      {!loading && isMentions && mMore && (
        <div className="mt-4 flex justify-center">
          <Button type="button" variant="secondary" className="cursor-pointer" onClick={loadMoreMentions} disabled={mLoadingMore}>
            {mLoadingMore ? 'Loading…' : 'Show more'}
          </Button>
        </div>
      )}
    </Page>
  )
}
