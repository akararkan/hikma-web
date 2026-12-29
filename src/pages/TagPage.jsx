/* =========================================================
   Tag page — /tags/:tag  (also /tag/:tag)      docs/search/TAG_SEARCH.md, spec §4.6
   ---------------------------------------------------------
   A tag is a browsable topic. This page shows, from the new tag engine (GET /api/v1/tags/{key}[/content?v=2]):

     · the tag's display name, post count (approved, visible posts only — rounded per locale: 12.4K), a live marker when
       it is trending, an admin-written description in the reader's language, restricted / under-review notices;
     · Top (ranked like search with the tag as an exact intent) and Recent, with All · Reels · Photos · Posts filters;
     · related tags, and Follow / Following (feeds the viewer's OWN search personalization; never shown to others);
     · a third tab, "Questions & research", that keeps the classic tag feed (Cassandra: questions, research, posts, reels
       carrying the tag) — nothing that was reachable before is lost. A tag the new engine does not know (404) still
       opens there.

   `{tag}` may be any spelling, alias or '#'-prefixed form — the server resolves it. Hidden and banned tags answer 404 and
   are shown as "not available", never as an empty page that hints at what was there.

   Look (docs/web/PORT_GUIDE.md): the mobile tag screen on a 45rem column — a clean header (back, name, post count, a
   pill Follow), pill tabs that stay in view, quiet filter chips, and the same borderless rows as search results.
   ========================================================= */
import React from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Page, Pills, EmptyState } from '../components/nibras/kit.jsx'
import { Icon, fmt, showToast } from '../components/ui.jsx'
import { api, errorText } from '../api/index.js'
import { requireAccount } from '../lib/guest/requireAccount.js'
import { useSearchText } from '../lib/searchStrings.js'
import { formatCount } from '../lib/searchText.js'
import { ResultCard, TagChip, ResultSkeleton, SectionTitle, Chip, ChipRow, Note, LoadMore } from '../components/search/SearchBits.jsx'

const PAGE_SIZE = 20
const FILTERS = ['all', 'reels', 'photos', 'posts']

const TYPE_BADGE = {
  POST:     { icon: 'feed',     label: 'Post' },
  REEL:     { icon: 'reels',    label: 'Reel' },
  QUESTION: { icon: 'qna',      label: 'Question' },
  RESEARCH: { icon: 'research', label: 'Research' },
}
function detailHref(row) {
  if (row.type === 'REEL') return `/reels/${row.id}`
  if (row.type === 'POST') return `/posts/${row.id}`
  if (row.type === 'QUESTION') return `/qna/${row.id}`
  if (row.type === 'RESEARCH') return `/research/${row.id}`
  return null
}
const keyOfItem = (it) => `${it.contentType}:${it.id}`

export function TagPage() {
  const { t, lang } = useSearchText()
  const navigate = useNavigate()
  const { tag: rawTag } = useParams()
  const key = String(rawTag || '').replace(/^[#＃﹟]+/, '')

  const [head, setHead] = React.useState(null)            // GET /tags/{key}
  const [headState, setHeadState] = React.useState('loading')   // loading | ok | missing | error
  const [card, setCard] = React.useState(null)            // TagCard from the content response (description, trending)
  const [tab, setTab] = React.useState('top')
  const [filter, setFilter] = React.useState('all')
  const [items, setItems] = React.useState([])
  const [related, setRelated] = React.useState([])
  const [cursor, setCursor] = React.useState('')
  const [loading, setLoading] = React.useState(true)
  const [more, setMore] = React.useState(false)
  const [following, setFollowing] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  /* ---- header ---- */
  React.useEffect(() => {
    const ctl = new AbortController()
    setHeadState('loading'); setHead(null); setCard(null); setTab('top'); setFilter('all')
    api.tagsV2.page(key, { signal: ctl.signal })
      .then(h => { if (ctl.signal.aborted) return; setHead(h); setFollowing(!!h.following); setHeadState('ok') })
      .catch(e => {
        if (e?.name === 'AbortError' || ctl.signal.aborted) return
        if (e?.status === 404 || e?.code === 'TAG_NOT_FOUND') { setHeadState('missing'); setTab('qna') }
        else setHeadState('error')
      })
    return () => ctl.abort()
  }, [key])

  /* ---- content (Top / Recent) ---- */
  React.useEffect(() => {
    if (headState !== 'ok' || tab === 'qna') return undefined
    const ctl = new AbortController()
    setLoading(true); setItems([]); setCursor('')
    api.tagsV2.content(key, { tab, type: filter, limit: PAGE_SIZE, signal: ctl.signal })
      .then(res => {
        if (ctl.signal.aborted) return
        setItems(res.items || []); setCursor(res.nextCursor || ''); setRelated(res.related || [])
        if (res.tag) setCard(res.tag)
        if (res.blocked) setHeadState('missing')
      })
      .catch(e => { if (e?.name !== 'AbortError' && !ctl.signal.aborted) setItems([]) })
      .finally(() => { if (!ctl.signal.aborted) setLoading(false) })
    return () => ctl.abort()
  }, [key, tab, filter, headState])

  const loadMore = React.useCallback(async () => {
    if (more || !cursor) return
    setMore(true)
    try {
      const res = await api.tagsV2.content(key, { tab, type: filter, cursor, limit: PAGE_SIZE })
      setItems(prev => { const seen = new Set(prev.map(keyOfItem)); return prev.concat((res.items || []).filter(x => !seen.has(keyOfItem(x)))) })
      setCursor(res.nextCursor || '')
    } catch { /* keep the cursor: the reader can press the button again */ }
    finally { setMore(false) }
  }, [more, cursor, key, tab, filter])

  const sentinel = React.useRef(null)
  React.useEffect(() => {
    const el = sentinel.current
    if (!el || !cursor || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) loadMore() }, { rootMargin: '500px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [cursor, loadMore, items.length])

  const display = head?.displayName || `#${key}`
  React.useEffect(() => { document.title = t('tag.page.title', { tag: (head?.displayName || key).replace(/^#/, '') }) }, [head, key, t])

  const toggleFollow = async () => {
    if (busy || !head) return
    const next = !following
    setBusy(true); setFollowing(next)
    try { await (next ? api.tagsV2.follow(head.key) : api.tagsV2.unfollow(head.key)) }
    catch (e) {
      setFollowing(!next)
      /* Following needs an account: anonymous callers get 401 AUTH_REQUIRED (never 500). */
      if (e?.status === 401) {
        /* The session ended under the page: the gate opens for "follow this tag" (the tag key travels in the return path, never the id). */
        requireAccount('follow', { kind: 'tag', id: 'tag' }, { returnTo: `/tags/${encodeURIComponent(key)}` })
        return
      }
      showToast(errorText(e), 'err')
    }
    finally { setBusy(false) }
  }

  const desc = card?.description?.[lang] || card?.description?.en
  const status = head?.status
  const relatedTags = (related.length ? related : head?.relatedTags) || []
  const open = React.useCallback(() => {}, [])

  const name = display.replace(/^#/, '')
  const tabItems = [
    ...(headState === 'ok' ? ['top', 'recent'] : []).map(x => ({ value: x, label: t(`tag.tab.${x}`) })),
    { value: 'qna', label: t('tag.tab.qna') },
  ]

  return (
    <Page width="content">
      <header className="flex flex-col gap-3 px-4 pb-3 pt-3 sm:px-0 sm:pt-5">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon-lg" className="-ms-2 flex-none max-sm:size-11" aria-label={t('tag.back')} onClick={() => navigate(-1)}>
            <span className="rtl:-scale-x-100 [&_.ico]:size-5"><Icon name="chevleft"/></span>
          </Button>
          <span className="grid size-14 flex-none place-items-center rounded-full bg-accent text-accent-foreground max-sm:hidden [&_.ico]:size-6" aria-hidden="true"><Icon name="hash"/></span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-bold leading-tight text-foreground"><span className="text-link sm:hidden" aria-hidden="true">#</span><bdi dir="auto">{name}</bdi></h1>
            {head ? (
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                <span>{t('tag.page.posts', { count: head.postCount, countText: formatCount(head.postCount, lang) })}</span>
                {card?.trending && <span className="inline-flex items-center gap-1.5 font-semibold text-link"><span className="size-1.5 rounded-full bg-live" aria-hidden="true"/>{t('tag.page.recent_activity')}</span>}
              </p>
            ) : headState === 'loading' ? <Skeleton className="mt-1.5 h-3.5 w-20"/> : null}
          </div>
          {head?.followEnabled && (
            <Button variant={following ? 'secondary' : 'default'} className="flex-none max-sm:h-10" aria-pressed={following} disabled={busy} onClick={toggleFollow}>
              <Icon name={following ? 'check' : 'plus'}/>{following ? t('tag.unfollow') : t('tag.follow')}
            </Button>
          )}
        </div>
        {desc && <p className="max-w-[65ch] text-callout leading-relaxed text-text-secondary" dir="auto">{desc}</p>}
        {head?.followEnabled && !following && <p className="text-footnote text-muted-foreground">{t('tag.follow_hint')}</p>}
      </header>
      <div className="flex flex-col gap-2 pb-3 empty:hidden">
        {status === 'RESTRICTED' && <Note>{t('tag.status.restricted')}</Note>}
        {status === 'PENDING_REVIEW' && <Note>{t('tag.status.pending')}</Note>}
      </div>

      {headState === 'loading' && <ResultSkeleton rows={5}/>}

      {headState !== 'loading' && (
        <>
          <div className="sticky top-14 z-20 bg-background/90 pt-2 backdrop-blur sm:top-0">
            <Pills items={tabItems} value={tab} onChange={setTab} label={t('tag.page.posts', { count: 0 })}/>
          </div>

          {tab !== 'qna' && headState === 'ok' && (
            <ChipRow rail className="pb-2" role="group" aria-label={t('search.filters')}>
              {FILTERS.map(f => (
                <Chip key={f} tone={filter === f ? 'soft' : 'ghost'} aria-pressed={filter === f} onClick={() => setFilter(f)}>{t(`tag.filter.${f}`)}</Chip>
              ))}
            </ChipRow>
          )}

          {headState === 'error' && <EmptyState icon="hash" title={t('error.search.generic')}/>}

          {tab !== 'qna' && headState === 'ok' && (
            loading ? <ResultSkeleton rows={5}/>
              : !items.length ? <EmptyState icon="hash" title={t('tag.empty', { tag: name })}/>
                : (
                  <div className="flex flex-col">
                    {items.map((it, i) => <ResultCard key={keyOfItem(it)} item={it} position={i} t={t} lang={lang} onOpen={open}/>)}
                  </div>
                )
          )}

          {tab === 'qna' && <LegacyTagFeed tag={key} t={t} missing={headState === 'missing'}/>}

          {tab !== 'qna' && cursor && (
            <>
              <div ref={sentinel} className="h-px" aria-hidden="true"/>
              <LoadMore busy={more} onClick={loadMore}>{more ? t('search.loading') : t('search.load_more')}</LoadMore>
            </>
          )}

          {tab !== 'qna' && relatedTags.length > 0 && (
            <section aria-label={t('tag.related')}>
              <SectionTitle icon="hash">{t('tag.related')}</SectionTitle>
              <ChipRow className="py-2">{relatedTags.map(rt => <TagChip key={rt.key} tag={rt} lang={lang}/>)}</ChipRow>
            </section>
          )}
        </>
      )}
    </Page>
  )
}

/* The classic tag feed — questions, research, posts and reels carrying the tag (Cassandra catalogue). Unchanged behaviour. */
function LegacyTagFeed({ tag, t, missing }) {
  const lower = tag.toLowerCase()
  const [rows, setRows] = React.useState([])
  const [loading, setLoading] = React.useState(true)
  const [more, setMore] = React.useState(false)
  const [cursor, setCursor] = React.useState('')
  const [hasMore, setHasMore] = React.useState(false)
  const [scopes, setScopes] = React.useState(null)

  React.useEffect(() => {
    let alive = true
    setLoading(true); setRows([]); setCursor(''); setHasMore(false); setScopes(null)
    api.tags.content(lower, { pageSize: PAGE_SIZE })
      .then(({ items, nextCursor }) => { if (!alive) return; setRows(items); setCursor(nextCursor || ''); setHasMore(!!nextCursor) })
      .catch(() => { if (alive) setRows([]) })
      .finally(() => { if (alive) setLoading(false) })
    api.tags.usage(lower, { scope: '*' }).then(u => { if (alive) setScopes(u.scopes || null) }).catch(() => {})
    return () => { alive = false }
  }, [lower])

  const loadMore = async () => {
    if (more || !hasMore || !cursor) return
    setMore(true)
    try {
      const { items, nextCursor } = await api.tags.content(lower, { pageSize: PAGE_SIZE, cursor })
      setRows(prev => [...prev, ...items]); setCursor(nextCursor || ''); setHasMore(!!nextCursor)
    } catch { /* ignore */ } finally { setMore(false) }
  }

  const line = React.useMemo(() => {
    if (!scopes) return ''
    const parts = []
    const push = (n, label) => { if (n > 0) parts.push(`${fmt(n)} ${label}`) }
    push(scopes.RESEARCH || 0, 'research'); push(scopes.QUESTION || 0, 'questions'); push(scopes.POST || 0, 'posts'); push(scopes.REEL || 0, 'reels')
    return parts.length ? `${parts.join(' · ')} · ${fmt(scopes.ALL ?? 0)} total` : ''
  }, [scopes])

  if (loading) return <ResultSkeleton rows={4}/>
  if (!rows.length) return <EmptyState icon="hash" title={missing ? t('tag.not_found') : t('tag.empty', { tag })} text={missing ? undefined : 'Tag your post, question, or research to surface it here.'}/>
  const ROW = 'flex min-h-14 items-center gap-3 px-4 py-2.5 text-foreground no-underline sm:-mx-3 sm:rounded-lg sm:px-3'
  return (
    <>
      {line && <p className="px-4 pb-2 text-footnote text-muted-foreground sm:px-0">{line}</p>}
      <ul className="flex flex-col">
        {rows.map(row => {
          const meta = TYPE_BADGE[row.type] || { icon: 'feed', label: row.type }
          const href = detailHref(row)
          const body = (
            <>
              <span className="grid size-10 flex-none place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-5"><Icon name={meta.icon}/></span>
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="line-clamp-2 text-callout font-semibold" dir="auto">{row.titlePreview || `(${meta.label})`}</b>
                <span className="truncate text-footnote text-muted-foreground">{[meta.label, row.time].filter(Boolean).join(' · ')}</span>
              </span>
            </>
          )
          return (
            <li key={`${row.type}:${row.id}`} data-nb-row>
              {href
                ? <Link to={href} className={ROW + ' outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring'}>{body}</Link>
                : <div className={ROW}>{body}</div>}
            </li>
          )
        })}
      </ul>
      {hasMore && <LoadMore busy={more} onClick={loadMore}>{more ? 'Loading…' : 'Load more'}</LoadMore>}
    </>
  )
}
