/* =========================================================
   Q&A list page — /qna

   Q&A v2 (2026-12-21): NO accepted answers, so no "resolved" state, filter or group — a question is Open (no answers),
   Answered (≥ 1 answer) or Closed (src/lib/qnaView.js questionState).

   LAYOUT (owner, 2026-12-29: "column containers … fill the width"): the page is as wide as the Research page and the
   questions are ONE grid of <QuestionCard variant="tile">. The column count follows the width the grid really has
   (a container query — the side bar is collapsed below 1200 px and open above it, so the window width alone would
   make the tiles too narrow just past 1200): one column, two from 640 px of grid, three from 944 px.
   There is no view switch any more (the feed / compact / grouped columns are gone), and the popular tags sit in one
   strip above the grid instead of a side rail. More loads as you scroll (sentinel) with a "Load more" button as the
   fallback.

   MODERATION (src/lib/moderation.js): nothing to do here, and that is a
   deliberate conclusion rather than an omission.

     · This page CREATES NOTHING. "Ask a question" is a launcher —
       openCompose('QUESTION') fires a window event that Layout answers with the
       shared ComposeModal, and every refusal (400 CONTENT_REJECTED, draft kept,
       no retry) belongs to that composer. There is no api.qna.create call in
       this file to wrap.
     · A HELD question is byte-identical to a clean one: QuestionResponse has no
       moderation field at all. So the `ika:question-created` prepend below is
       right to show it immediately and wrong to badge it — the author is the one
       person who can see it, and the feed queries carve the author out, so it
       survives a refetch too (unlike a held post, which does not).
     · `q.status` here is QuestionStatus (OPEN / ANSWERED / CLOSED). It is NOT a
       moderation marker, and moderationState() must never be pointed at these
       rows expecting one.
   ========================================================= */
import React from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Page, PageHeader, Pills, EmptyState } from '../components/nibras/kit.jsx'
import { Icon } from '../components/ui.jsx'
import { QuestionCard, QuestionCardSkeleton } from '../components/qna/QuestionCard.jsx'
import { questionState } from '../lib/qnaView.js'
import { openCompose } from '../lib/openCompose.js'
import { useQnaText } from '../lib/qnaStrings.js'
import { api } from '../api/index.js'

/* English only for now (owner, 2026-12-26). tests/i18nComplete pins EN ↔ draft parity in qnaStrings, so this moves
   there together with its translations when translation resumes. */
const TEXT = { tags: 'Popular tags' }
const GRID = 'grid gap-3 px-4 sm:gap-4 sm:px-0 @[40rem]:grid-cols-2 @[59rem]:grid-cols-3'

/** The tags of the questions already loaded, most used first, as ONE row. No extra request. The row wraps inside a box
 *  one chip tall, so a tag that does not fit is left out whole instead of being cut in half or hidden behind a scroll. */
function TagStrip({ items }) {
  const tags = React.useMemo(() => {
    const n = new Map()
    for (const q of items) for (const tag of q.tags || []) n.set(tag, (n.get(tag) || 0) + 1)
    return [...n].sort((x, y) => y[1] - x[1]).slice(0, 16)
  }, [items])
  if (!tags.length) return null
  return (
    <nav aria-label={TEXT.tags} className="flex items-center gap-3 pb-4 max-sm:hidden">
      <span className="flex-none text-footnote font-semibold text-muted-foreground">{TEXT.tags}</span>
      <div className="flex max-h-8 min-w-0 flex-1 flex-wrap gap-2 overflow-hidden">
        {tags.map(([tag, n]) => (
          <Link key={tag} to={`/tags/${encodeURIComponent(tag)}`} dir="auto"
            className="inline-flex h-8 flex-none items-center gap-1.5 rounded-pill bg-accent px-3 text-sm font-medium text-accent-foreground outline-none hover:bg-accent/70 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
            <span>#{tag}</span>{n > 1 && <span className="text-xs tabular-nums opacity-70">{n}</span>}
          </Link>
        ))}
      </div>
    </nav>
  )
}

const PAGE = 20

export function QnaPage() {
  const { t } = useQnaText()
  const [tab, setTab] = React.useState('DISCOVER')
  const [filter, setFilter] = React.useState('ALL')
  const [items, setItems] = React.useState([])
  const [loading, setLoading] = React.useState(true)
  const [refresh, setRefresh] = React.useState(0)
  // pagination: Discover uses the cursor feed (§7.2); Following is page-based (§7.3)
  const [cursor, setCursor] = React.useState(null)
  const [page, setPage] = React.useState(0)
  const [hasMore, setHasMore] = React.useState(false)
  const [more, setMore] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    setLoading(true); setItems([]); setCursor(null); setPage(0); setHasMore(false)
    const req = tab === 'FOLLOWING'
      ? api.qna.following({ page: 0, size: PAGE }).then(list => ({ list: list || [], next: null, hasMore: (list || []).length >= PAGE }))
      : api.qna.feed({ limit: PAGE }).then(r => ({ list: r.items || [], next: r.nextCursor, hasMore: !!r.hasMore }))
    req.then(({ list, next, hasMore }) => { if (!alive) return; setItems(list); setCursor(next); setHasMore(hasMore) })
      .catch(() => { if (alive) setItems([]) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [tab, refresh])

  const loadMore = () => {
    if (more || !hasMore) return
    setMore(true)
    const req = tab === 'FOLLOWING'
      ? api.qna.following({ page: page + 1, size: PAGE }).then(list => ({ list: list || [], next: null, hasMore: (list || []).length >= PAGE, nextPage: page + 1 }))
      : api.qna.feed({ cursor, limit: PAGE }).then(r => ({ list: r.items || [], next: r.nextCursor, hasMore: !!r.hasMore }))
    req.then(({ list, next, hasMore, nextPage }) => {
      setItems(prev => [...prev, ...list]); setHasMore(hasMore)
      if (tab === 'FOLLOWING') setPage(nextPage); else setCursor(next)
    }).catch(() => {}).finally(() => setMore(false))
  }

  // a freshly-asked question shows up immediately — prepend the created
  // (mapped) question rather than refetching the whole list. This is also the
  // correct behaviour for a question that is being checked: the composer only
  // dispatches on a 2xx, a refusal never gets here, and a hold is invisible on
  // the wire — so anything that arrives is either live or the author's own.
  React.useEffect(() => {
    const onCreated = (e) => {
      const q = e.detail
      if (q && q.id) setItems(prev => prev.some(x => x.id === q.id) ? prev : [q, ...prev])
      else setRefresh(n => n + 1)
    }
    // Reflect in-place edits (title / body / tags) without a full reload.
    const onUpdated = (e) => {
      const q = e.detail
      if (!q || !q.id) return
      setItems(prev => prev.map(x => x.id === q.id ? { ...x, ...q } : x))
    }
    window.addEventListener('ika:question-created', onCreated)
    window.addEventListener('ika:question-updated', onUpdated)
    return () => {
      window.removeEventListener('ika:question-created', onCreated)
      window.removeEventListener('ika:question-updated', onUpdated)
    }
  }, [])

  const FILTERS = [
    { value: 'ALL', label: t('list.filter_all') },
    { value: 'OPEN', label: t('state.unanswered') },
    { value: 'ANSWERED', label: t('state.answered') },
  ]
  const list = items.filter(q => filter === 'ALL' ? true : filter === 'OPEN' ? questionState(q) === 'open' : questionState(q) === 'answered')

  // infinite scroll: load the next page when the sentinel nears the viewport
  const sentinel = React.useRef(null)
  const moreRef = React.useRef(loadMore)
  React.useEffect(() => { moreRef.current = loadMore })
  React.useEffect(() => {
    const el = sentinel.current
    if (!el || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) moreRef.current() }, { rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [list.length, hasMore, loading])

  const ask = <Button type="button" onClick={() => openCompose('QUESTION')} className="h-11 px-4 sm:h-9"><Icon name="compose" className="size-4"/>{t('list.ask')}</Button>

  return (
    <Page width="wide" className="@container">
      <PageHeader title={<>{t('list.title_lead')} {t('list.title_em')}</>} subtitle={<span className="max-sm:hidden">{t('list.sub')}</span>} actions={ask}/>

      {/* which questions (feed) at the start, which state at the end — one row from 600 px */}
      <div className="sm:flex sm:items-start sm:justify-between sm:gap-6">
        <Pills label={t('list.feeds')} value={tab} onChange={setTab}
          items={[{ value: 'DISCOVER', label: t('list.discover') }, { value: 'FOLLOWING', label: t('list.following') }]}/>
        <Pills label={t('list.filter_label')} value={filter} onChange={setFilter} items={FILTERS}/>
      </div>
      {!loading && <TagStrip items={items}/>}

      {loading ? (
        <div className={GRID} aria-busy="true" aria-label={t('list.loading_label')}>
          {[0, 1, 2, 3, 4, 5].map(i => <QuestionCardSkeleton key={i} tile withCover={i % 3 !== 1}/>)}
        </div>
      ) : !list.length ? (
        <EmptyState icon="qna" title={filter === 'ALL' ? t('list.empty_title') : t('list.empty_filter_title')} text={filter === 'ALL' ? t('list.empty_sub') : t('list.empty_filter_sub')}
          action={filter === 'ALL' ? ask : null}/>
      ) : (
        <div className={GRID}>
          {list.map((q, i) => <QuestionCard key={q.id} q={q} variant="tile" eager={i < 3}/>)}
        </div>
      )}

      {!loading && !!list.length && (
        hasMore
          ? <div className="flex justify-center px-4 pt-6" ref={sentinel}><Button type="button" variant="secondary" className="h-11 sm:h-9" disabled={more} onClick={loadMore}>{more ? t('list.loading') : t('list.load_more')}</Button></div>
          : <p className="px-4 pt-8 text-center text-footnote text-muted-foreground">{t('list.caught_up')}</p>
      )}
    </Page>
  )
}
