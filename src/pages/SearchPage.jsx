/* =========================================================
   Search — /search?q=&type=&time=&language=&sort=         (docs/search/TAG_SEARCH.md, spec §9)
   ---------------------------------------------------------
   The new tag-aware engine (GET /api/v1/search/v2): reels and posts ranked by what they are ABOUT (caption, tags,
   on-screen text, speech), people, tags — only approved, visible content ever reaches this page.

   · URL-driven: every control writes the query string, so results are shareable and Back/Forward just work.
   · Tabs Top · Reels · Posts · People · Tags (a tab the Top response proved empty is hidden) + "Also in Nibras":
     Questions · Research · Sounds, which still come from the classic Elasticsearch search (unchanged).
   · Live suggestions in the box (see SearchBox), recent searches (clearable) and trending when the box is empty.
   · Each result names WHY it matched (caption / tag / on-screen text / speech) and highlights the match with a soft
     Oxford Blue tint — never yellow, never the only cue.
   · "Showing results for X · Search instead for Y" for spelling corrections; a support card for sensitive queries;
     related searches/tags; a useful empty state; skeletons; infinite scroll over the server's snapshot cursor.
   · Degrades honestly: `degraded` says results may be thinner; a fail-closed visibility gate says "could not check",
     never "nothing found".
   · Impressions / clicks feed the ranker (batched, rate-limit aware) — see useSearchFeedback.

   Look (docs/web/PORT_GUIDE.md): the mobile search screen on a 45rem column — a round field and pill tabs in a sticky
   bar, pill-shaped filters, borderless result rows (thumbnail, author, caption, tags, why it matched), round-avatar
   people rows with a pill Follow.
   ========================================================= */
import React from 'react'
import { useFollowStates } from '../hooks/useFollowStates.js'
import { useAuth } from '../context/AuthContext.jsx'
import { Link, useSearchParams, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Page, Pills, EmptyState, ListSkeleton } from '../components/nibras/kit.jsx'
import { Icon } from '../components/ui.jsx'
import { api, hitHref } from '../api/index.js'
import { useSearchText } from '../lib/searchStrings.js'
import { tx } from '../lib/exploreStrings.js'   // 'Try again' already exists there in every language
import {
  parseSearchParams, buildSearchParams, visibleTabs, cleanQuery, mergeRecent,
  SEARCH_TYPES, MORE_TYPES, SEARCH_TIMES, SEARCH_SORTS, SEARCH_LANGS,
} from '../lib/searchText.js'
import { SearchBox } from '../components/search/SearchBox.jsx'
import {
  ResultCard, PersonRow, TagChip, TagCardBlock, SupportCard, ResultSkeleton, PeopleSkeleton,
  SectionTitle, TextAction, Chip, ChipRow, Note, LoadMore,
} from '../components/search/SearchBits.jsx'
import { useSearchFeedback } from '../components/search/useSearchFeedback.js'

const TAB_KEY = { all: 'search.tab.top', reels: 'search.tab.reels', posts: 'search.tab.posts', people: 'search.tab.people', tags: 'search.tab.tags', questions: 'search.tab.questions', research: 'search.tab.research', sounds: 'search.tab.sounds' }
const LEGACY_TYPES = { questions: ['QUESTION', 'ANSWER'], research: ['RESEARCH'], sounds: ['SOUND'] }
const PAGE = 20

/** Flatten the CONTENT sections of a response into items. */
const contentOf = (res) => (res?.sections || []).filter(s => s.type === 'CONTENT').flatMap(s => s.items || [])
const sectionOf = (res, type) => (res?.sections || []).find(s => s.type === type)
const keyOfItem = (it) => `${it.contentType}:${it.id}`

export function SearchPage() {
  const { t, lang } = useSearchText()
  const navigate = useNavigate()
  const [sp, setSp] = useSearchParams()
  const spKey = sp.toString()
  const state = React.useMemo(() => parseSearchParams(new URLSearchParams(spKey)), [spKey])
  const [draft, setDraft] = React.useState(state.q)
  React.useEffect(() => { setDraft(state.q) }, [state.q])

  const [first, setFirst] = React.useState(null)          // first-page response (v2) or legacy page
  const [items, setItems] = React.useState([])            // accumulated CONTENT items (v2) or legacy rows
  const [cursor, setCursor] = React.useState('')
  const [status, setStatus] = React.useState('idle')      // idle | loading | ready | error
  const [error, setError] = React.useState(null)
  const [more, setMore] = React.useState(false)
  const [tabsInfo, setTabsInfo] = React.useState({ q: '', tabs: SEARCH_TYPES })
  const [reload, setReload] = React.useState(0)

  const isLegacy = MORE_TYPES.includes(state.type)
  const queryId = !isLegacy ? first?.meta?.queryId ?? null : null
  const fb = useSearchFeedback(queryId)

  const go = React.useCallback((next, opts) => {
    setSp(buildSearchParams({ ...state, ...next }), opts)
  }, [state, setSp])
  const submit = (q) => { const c = cleanQuery(q); if (c) go({ q: c, type: MORE_TYPES.includes(state.type) ? state.type : 'all' }) }

  React.useEffect(() => { document.title = state.q ? `${state.q} · ${t('search.title')}` : t('search.title') }, [state.q, t])

  /* ---- fetch the first page whenever the URL state changes ---- */
  const fetchKey = `${state.q}|${state.type}|${state.time}|${state.language}|${state.sort}|${reload}`
  React.useEffect(() => {
    if (!state.q) { setFirst(null); setItems([]); setCursor(''); setStatus('idle'); setError(null); return undefined }
    const ctl = new AbortController()
    setStatus('loading'); setError(null)
    ;(async () => {
      try {
        if (MORE_TYPES.includes(state.type)) {
          const res = await api.search.stream(state.q, { types: LEGACY_TYPES[state.type], size: PAGE, signal: ctl.signal })
          if (ctl.signal.aborted) return
          setFirst({ legacy: true, degraded: res.degraded })
          setItems(res.results); setCursor(res.nextCursor || '')
        } else {
          const res = await api.searchV2.search(state, { limit: PAGE, signal: ctl.signal })
          if (ctl.signal.aborted) return
          setFirst(res)
          setItems(contentOf(res))
          setCursor(res.nextCursor || '')
          if (state.type === 'all') setTabsInfo({ q: state.q, tabs: visibleTabs(res, 'all') })
        }
        setStatus('ready')
      } catch (e) {
        if (e?.name === 'AbortError' || ctl.signal.aborted) return
        setError(e); setStatus('error')
      }
    })()
    return () => ctl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchKey encodes every input
  }, [fetchKey])

  /* ---- more pages (cursor = the server's snapshot token; survives snapshot expiry) ---- */
  const loadMore = React.useCallback(async () => {
    if (more || !cursor || status !== 'ready') return
    setMore(true)
    try {
      if (isLegacy) {
        const res = await api.search.stream(state.q, { types: LEGACY_TYPES[state.type], cursor, size: PAGE })
        setItems(prev => dedupe(prev, res.results, r => `${r.contentType}:${r.contentId}`)); setCursor(res.nextCursor || '')
      } else {
        const res = await api.searchV2.search(state, { cursor, limit: PAGE })
        setItems(prev => dedupe(prev, contentOf(res), keyOfItem)); setCursor(res.nextCursor || '')
      }
    } catch (e) {
      if (e?.code === 'SEARCH_PAGE_DEPTH_EXCEEDED') { setCursor(''); setError(null) }
      else setCursor(c => c)
    } finally { setMore(false) }
  }, [more, cursor, status, isLegacy, state])

  const sentinel = React.useRef(null)
  React.useEffect(() => {
    const el = sentinel.current
    if (!el || !cursor || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) loadMore() }, { rootMargin: '500px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [cursor, loadMore, items.length])

  /* ---- landing: recent + trending (only while the page has no query) ---- */
  const landing = useLanding(!state.q, lang)

  const tabs = tabsInfo.q === state.q ? tabsInfo.tabs : SEARCH_TYPES
  const shownTabs = SEARCH_TYPES.filter(x => tabs.includes(x) || x === state.type)
  const peopleSec = sectionOf(first, 'PEOPLE')
  const tagsSec = sectionOf(first, 'TAGS')
  const tagCard = sectionOf(first, 'TAG_CARD')?.tag
  const gateDown = first?.meta?.degradedStages?.includes('visibility-gate')
  const corrected = !isLegacy && first?.query?.correctedFrom && !/^".*"$/.test(state.q)
  const noContent = status === 'ready' && !isLegacy && items.length === 0 && !peopleSec?.people?.length && !tagsSec?.tags?.length && !tagCard

  const onOpen = React.useCallback((item, position) => { fb.click(item, position) }, [fb])

  const tabItems = [...shownTabs, ...MORE_TYPES].map(x => ({ value: x, label: t(TAB_KEY[x]) }))

  return (
    <Page width="content">
      <div className="sticky top-14 z-20 bg-background/95 backdrop-blur sm:top-0">
        <div className="flex items-center gap-6 px-4 pb-3 pt-2 sm:px-0 sm:pt-4">
          <h1 className="flex-none text-2xl font-bold leading-tight text-foreground max-md:sr-only">{t('search.title')}</h1>
          <div className="min-w-0 flex-1">
            <SearchBox
              value={draft}
              onChange={setDraft}
              onSubmit={submit}
              autoFocus={!state.q}
              onRemoveRecent={(q) => api.searchV2.clearHistory(q)}
              onClearRecent={() => api.searchV2.clearHistory()}
            />
          </div>
        </div>
        {state.q && <Pills items={tabItems} value={state.type} onChange={(x) => go({ type: x })} label={t('search.tabs.label')}/>}
      </div>

      {state.q && (
        <div className="flex flex-col gap-3 pb-2 empty:hidden">
          {!isLegacy && <Filters state={state} go={go} t={t}/>}

          {corrected && (
            <p className="flex flex-wrap items-center gap-x-1.5 px-4 text-sm text-foreground sm:px-0" role="status">
              <span>{t('search.showing_for', { query: first.query.normalized })}</span>
              <span aria-hidden="true">·</span>
              <button type="button" className={LINK} onClick={() => go({ q: `"${first.query.correctedFrom}"` })}>
                {t('search.search_instead', { query: first.query.correctedFrom })}
              </button>
            </p>
          )}
          {!isLegacy && first?.meta?.degraded && !gateDown && <Note role="status">{t('search.degraded')}</Note>}
          {!isLegacy && <SupportCard card={first?.supportCard} t={t}/>}
        </div>
      )}

      <div aria-live="polite" aria-busy={status === 'loading'}>
        {!state.q && <Landing data={landing} t={t} lang={lang} onSearch={(q) => { setDraft(q); submit(q) }}/>}

        {state.q && status === 'loading' && (state.type === 'people' ? <PeopleSkeleton rows={6}/> : <ResultSkeleton rows={5}/>)}

        {state.q && status === 'error' && (
          <SearchError error={error} t={t} lang={lang} onRetry={() => setReload(n => n + 1)} onClassic={() => navigate(`/explore?q=${encodeURIComponent(state.q)}`)}/>
        )}

        {state.q && status === 'ready' && gateDown && (
          <EmptyState icon="shield" title={t('search.gate_down')}/>
        )}

        {state.q && status === 'ready' && !gateDown && isLegacy && <LegacyRows rows={items} t={t}/>}

        {state.q && status === 'ready' && !gateDown && !isLegacy && (
          <V2Results
            state={state} first={first} items={items} t={t} lang={lang}
            tagCard={tagCard} peopleSec={peopleSec} tagsSec={tagsSec}
            onOpen={onOpen} observe={fb.observe}
          />
        )}

        {noContent && !gateDown && <NoResults t={t} lang={lang} related={first?.relatedTags} searches={first?.relatedSearches} go={go}/>}

        {state.q && status === 'ready' && !isLegacy && !noContent && (first?.relatedSearches?.length > 0 || first?.relatedTags?.length > 0) && (
          <Related t={t} lang={lang} tags={first.relatedTags} searches={first.relatedSearches} go={go}/>
        )}

        {cursor && status === 'ready' && (
          <>
            <div ref={sentinel} className="h-px" aria-hidden="true"/>
            <LoadMore busy={more} onClick={loadMore}>{more ? t('search.loading') : t('search.load_more')}</LoadMore>
          </>
        )}
      </div>
    </Page>
  )
}

/* ---------------------------------------------------------- pieces */

const LINK = 'rounded-sm text-sm font-semibold text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring'

function dedupe(prev, next, keyOf) {
  const seen = new Set(prev.map(keyOf))
  return prev.concat(next.filter(n => !seen.has(keyOf(n))))
}

/** One filter as a pill-shaped select. A filter that is not on its default is tinted, so an active filter is visible
    without opening anything. */
function FilterSelect({ label, value, options, onChange, active }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label}
        className={'flex-none rounded-pill border-0 px-4 text-sm font-medium shadow-none ' + (active ? 'bg-accent text-accent-foreground dark:bg-accent' : 'bg-muted text-foreground dark:bg-muted')}>
        <SelectValue/>
      </SelectTrigger>
      <SelectContent>
        {options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

function Filters({ state, go, t }) {
  const opts = (list, prefix) => list.map(v => ({ value: v, label: t(`${prefix}.${v}`) }))
  return (
    <div className="flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] sm:flex-wrap sm:px-0" role="group" aria-label={t('search.filters')}>
      <FilterSelect label={t('search.filter.time')} value={state.time} active={state.time !== 'any'}
        options={opts(SEARCH_TIMES, 'search.filter.time')} onChange={v => go({ time: v })}/>
      <FilterSelect label={t('search.filter.language')} value={state.language} active={state.language !== 'any'}
        options={opts(SEARCH_LANGS, 'search.filter.language')} onChange={v => go({ language: v })}/>
      <FilterSelect label={t('search.filter.sort')} value={state.sort} active={state.sort !== 'relevance'}
        options={opts(SEARCH_SORTS, 'search.filter.sort')} onChange={v => go({ sort: v })}/>
    </div>
  )
}

function V2Results({ state, first, items, t, lang, tagCard, peopleSec, tagsSec, onOpen, observe }) {
  const people = peopleSec?.people || []
  const { user: me } = useAuth()
  const fs = useFollowStates(people.map(p => p.id), !!me?.id)
  const tags = tagsSec?.tags || []
  const order = (first?.sections || []).map(s => s.type)
  const showContent = state.type === 'all' || state.type === 'reels' || state.type === 'posts'
  const blocks = []
  const content = (
    <div key="content" className="flex flex-col">
      {items.map((it, i) => <ResultCard key={keyOfItem(it)} item={it} position={i} t={t} lang={lang} onOpen={onOpen} observe={observe}/>)}
    </div>
  )
  const peopleBlock = people.length > 0 && (
    <section key="people" aria-label={t('search.tab.people')}>
      {state.type === 'all' && <SectionTitle icon="users">{t('search.tab.people')}</SectionTitle>}
      <div className="flex flex-col">{people.map(p => <PersonRow key={p.id} person={p} t={t} meId={me?.id} followState={fs.states[p.id]} isPrivate={fs.priv.has(String(p.id))}/>)}</div>
    </section>
  )
  const tagsBlock = tags.length > 0 && (
    <section key="tags" aria-label={t('search.tab.tags')}>
      {state.type === 'all' && <SectionTitle icon="hash">{t('search.tab.tags')}</SectionTitle>}
      <ChipRow className="py-2">{tags.map(tg => <TagChip key={tg.key} tag={tg} lang={lang}/>)}</ChipRow>
    </section>
  )
  if (state.type === 'people') return <>{peopleBlock}</>
  if (state.type === 'tags') return <>{tagCard && <TagCardBlock tag={tagCard} lang={lang} t={t}/>}{tagsBlock}</>
  /* Top: the server's own composition order (tag card first for tag intent, people first for person intent …). */
  for (const type of order) {
    if (type === 'TAG_CARD' && tagCard && state.type === 'all') blocks.push(<TagCardBlock key="card" tag={tagCard} lang={lang} t={t}/>)
    if (type === 'CONTENT' && showContent && !blocks.some(b => b.key === 'content')) blocks.push(content)
    if (type === 'PEOPLE' && state.type === 'all' && peopleBlock) blocks.push(peopleBlock)
    if (type === 'TAGS' && state.type === 'all' && tagsBlock) blocks.push(tagsBlock)
  }
  if (showContent && !blocks.some(b => b.key === 'content') && items.length) blocks.push(content)
  return <>{blocks}</>
}

const LEGACY_ICON = { QUESTION: 'qna', ANSWER: 'comment', RESEARCH: 'research', SOUND: 'music' }

function LegacyRows({ rows, t }) {
  if (!rows.length) return <EmptyState icon="search" title={t('search.empty_title')} text={t('search.empty')}/>
  const ROW = 'flex min-h-14 items-center gap-3 px-4 py-2.5 text-foreground no-underline sm:-mx-3 sm:rounded-lg sm:px-3'
  return (
    <ul className="flex flex-col">
      {rows.map(r => {
        const href = hitHref(r)
        const body = (
          <>
            <span className="grid size-10 flex-none place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-5"><Icon name={LEGACY_ICON[r.contentType] || 'doc'}/></span>
            <span className="flex min-w-0 flex-1 flex-col">
              <b className="line-clamp-2 text-callout font-semibold" dir="auto">{r.titlePreview || r.contentType}</b>
              <span className="truncate text-footnote text-muted-foreground">{[r.authorName, r.time].filter(Boolean).join(' · ')}</span>
            </span>
          </>
        )
        return (
          <li key={`${r.contentType}:${r.contentId}`} data-nb-row>
            {href
              ? <Link to={href} className={ROW + ' outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring'}>{body}</Link>
              : <div className={ROW}>{body}</div>}
          </li>
        )
      })}
    </ul>
  )
}

function Related({ t, lang, tags, searches, go }) {
  return (
    <section aria-label={t('search.related')} className="pb-2">
      {tags?.length > 0 && (
        <>
          <SectionTitle icon="hash">{t('search.related_tags')}</SectionTitle>
          <ChipRow className="py-2">{tags.map(tg => <TagChip key={tg.key} tag={tg} lang={lang}/>)}</ChipRow>
        </>
      )}
      {searches?.length > 0 && (
        <>
          <SectionTitle icon="search">{t('search.related')}</SectionTitle>
          <ChipRow className="py-2">{searches.map(q => <Chip key={q} icon="search" onClick={() => go({ q })}><span dir="auto">{q}</span></Chip>)}</ChipRow>
        </>
      )}
    </section>
  )
}

function NoResults({ t, lang, related, searches, go }) {
  return (
    <div>
      <EmptyState icon="search" title={t('search.empty_title')} text={t('search.empty')}/>
      {(related?.length > 0 || searches?.length > 0) && <Related t={t} lang={lang} tags={related} searches={searches} go={go}/>}
    </div>
  )
}

function SearchError({ error, t, lang, onRetry, onClassic }) {
  const status = error?.status
  let msg = t('error.search.generic')
  if (status === 429 || error?.code === 'SEARCH_RATE_LIMITED') msg = t('error.search.rate_limited')
  else if (error?.code === 'SEARCH_PAGE_DEPTH_EXCEEDED') msg = t('error.search.too_deep')
  else if (status === 503 || error?.code === 'SEARCH_DISABLED') msg = t('search.unavailable')
  return (
    <div role="alert">
      <EmptyState icon="alert" title={msg} action={(
        <div className="flex flex-wrap justify-center gap-2">
          {status !== 429 && <Button onClick={onRetry}><Icon name="refresh"/>{tx('explore.retry', {}, lang)}</Button>}
          {(status === 503 || status === 404) && <Button variant="secondary" onClick={onClassic}>Search the classic way</Button>}
        </div>
      )}/>
    </div>
  )
}

/* ---------------------------------------------------------- landing */

function useLanding(enabled, lang) {
  const [data, setData] = React.useState({ recent: [], tags: [], searches: [], loaded: false })
  const [tick, setTick] = React.useState(0)
  React.useEffect(() => {
    if (!enabled) return undefined
    const ctl = new AbortController()
    Promise.allSettled([
      api.searchV2.history({ limit: 12 }),
      api.searchV2.trending({ language: lang, limit: 12, signal: ctl.signal }),
    ]).then(([h, tr]) => {
      if (ctl.signal.aborted) return
      setData({
        recent: mergeRecent(h.status === 'fulfilled' ? h.value : [], [], 12),
        tags: tr.status === 'fulfilled' ? tr.value?.tags || [] : [],
        searches: tr.status === 'fulfilled' ? tr.value?.searches || [] : [],
        loaded: true,
      })
    })
    return () => ctl.abort()
  }, [enabled, lang, tick])
  return { ...data, refresh: () => setTick(n => n + 1), setRecent: (recent) => setData(d => ({ ...d, recent })) }
}

function Landing({ data, t, lang, onSearch }) {
  const clear = async () => { data.setRecent([]); try { await api.searchV2.clearHistory() } catch { data.refresh() } }
  const removeOne = async (q) => { data.setRecent(data.recent.filter(x => x !== q)); try { await api.searchV2.clearHistory(q) } catch { data.refresh() } }
  const empty = data.loaded && !data.recent.length && !data.tags.length && !data.searches.length
  if (!data.loaded) return <ListSkeleton rows={4} avatar={false}/>
  return (
    <div>
      {data.recent.length > 0 && (
        <section aria-label={t('search.recent')}>
          <SectionTitle icon="clock" action={<TextAction onClick={clear}>{t('search.clear_history')}</TextAction>}>{t('search.recent')}</SectionTitle>
          <ul className="flex flex-col">
            {data.recent.map(q => (
              <li key={q} className="flex items-center gap-1 px-4 sm:px-0">
                <button type="button" onClick={() => onSearch(q)}
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg text-start text-callout text-foreground outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="grid size-8 flex-none place-items-center rounded-full bg-muted text-muted-foreground [&_.ico]:size-4"><Icon name="clock"/></span>
                  <span className="truncate" dir="auto">{q}</span>
                </button>
                <button type="button" aria-label={t('search.remove_recent', { query: q })} onClick={() => removeOne(q)}
                  className="grid size-11 flex-none place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-4">
                  <Icon name="close"/>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.tags.length > 0 && (
        <section aria-label={t('search.trending')}>
          <SectionTitle icon="trending">{t('search.trending')}</SectionTitle>
          <ChipRow className="py-2">
            {data.tags.map(tg => <TagChip key={tg.key} tag={{ key: tg.key, displayName: tg.displayName, postCount: tg.postCount }} lang={lang}/>)}
          </ChipRow>
        </section>
      )}
      {data.searches.length > 0 && (
        <section aria-label={t('search.trending_searches')}>
          <SectionTitle icon="search">{t('search.trending_searches')}</SectionTitle>
          <ChipRow className="py-2">{data.searches.map(q => <Chip key={q} icon="search" onClick={() => onSearch(q)}><span dir="auto">{q}</span></Chip>)}</ChipRow>
        </section>
      )}
      {empty && <EmptyState icon="search" title={t('search.title')} text={t('search.start')}/>}
    </div>
  )
}
