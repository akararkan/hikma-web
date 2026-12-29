/* =========================================================
   ExploreDiscover — the Explore page when nobody is searching.

   ┌ sticky: search field (live suggestions, recents) ─────────────────────────────┐
   │ pills:  All · Photos · Reels                                    (?kind=<id>)  │
   ├────────────────────────────────────────────────────────────────────────────────┤
   │ mosaic of photos / albums / reels / videos  (feed v2 trending surface)         │
   │   · Trending now (tags)   · People to follow   · Popular reels   · Questions   │
   │     and research   · Trending sounds — slotted between the grid's chunks       │
   └────────────────────────────────────────────────────────────────────────────────┘

   Opening a tile saves the scroll offset; browser Back lands on the same tiles at the same place (see useExploreFeed).
   Typing a query opens the dedicated /search page; `?q=` / `?type=` / `?sound=` on /explore still show the classic
   results (ExploreResults) for the types the new engine does not cover, so every old deep link keeps working.

   Look (docs/web/PORT_GUIDE.md): the mobile Explore laid out for a wide screen — a round search field and filter pills
   in a sticky bar, then a square-cornered mosaic up to 72rem wide. The pills filter the tiles already on the page by
   kind (no new endpoint); the shelves between chunks belong to "All", like the app. Topic chips stay removed.
   ========================================================= */
import React from 'react'
import { useNavigate, useNavigationType, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Page, Pills, EmptyState } from '../../components/nibras/kit.jsx'
import { Icon } from '../../components/ui.jsx'
import { Note } from '../../components/search/SearchBits.jsx'
import { KIND } from '../../lib/exploreTiles.js'
import { SearchBox } from '../../components/search/SearchBox.jsx'
import { api } from '../../api/index.js'
import { cleanQuery } from '../../lib/searchText.js'
import { useExploreText } from '../../lib/exploreStrings.js'
import { useSearchText } from '../../lib/searchStrings.js'
import { setImpressionContext, flushImpressions } from '../../lib/feedImpressions.js'
import { useExploreFeed, saveExploreScroll, exploreScrollFor } from './useExploreFeed.js'
import MosaicGrid from './MosaicGrid.jsx'
import { TrendingNow, PeopleStrip, PopularReels, DiscoverCards, SoundsRow } from './ExploreSections.jsx'

/* Put the page back where it was. The grid's height is deterministic but its columns are measured after mount, so a
   few frames may pass before the document is tall enough. */
function restoreScroll(y) {
  if (!y) return
  let tries = 0
  const step = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight
    window.scrollTo(0, Math.min(y, Math.max(0, max)))
    tries += 1
    if (max < y - 2 && tries < 12) requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

/* The filter pills: which tile kinds each one keeps. `all` is the absence of ?kind=. */
const KINDS = {
  photos: [KIND.PHOTO, KIND.ALBUM],
  reels: [KIND.REEL, KIND.VIDEO],     // everything that plays; the catalogue has no separate word for a non-reel video
}
const FILL_TARGET = 12   // a filtered grid keeps paging until it has about this many tiles (or the feed ends)
const MAX_FILL_PAGES = 4

export default function ExploreDiscover() {
  const navigate = useNavigate()
  const navType = useNavigationType()
  const { t } = useExploreText()
  const { t: st } = useSearchText()   // the pills reuse the tag page's filter words (already in every language)
  const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl'
  /* Topic chips were removed with topics (owner, 2026-12-26): Explore is one unfiltered grid. */
  const topic = null

  const [arrivedByBack] = React.useState(() => navType === 'POP')   // decided once: Back reuses the cached grid
  const feed = useExploreFeed(topic, { fresh: !arrivedByBack })
  const [draft, setDraft] = React.useState('')
  const [params, setParams] = useSearchParams()
  const kind = KINDS[params.get('kind')] ? params.get('kind') : 'all'
  const pickKind = (next) => {
    const p = new URLSearchParams(params)
    if (next === 'all') p.delete('kind'); else p.set('kind', next)
    setParams(p, { replace: true })
    window.scrollTo({ top: 0 })
  }
  const tiles = React.useMemo(
    () => (kind === 'all' ? feed.tiles : feed.tiles.filter(x => KINDS[kind].includes(x.kind))),
    [feed.tiles, kind],
  )
  /* A filter can hide most of a page: keep asking until the grid has something to show, the feed ends, or a small
     budget of extra pages is spent (a feed with none of that kind must not be paged to its end). */
  const { loadMore } = feed
  const [fill, setFill] = React.useState({ kind, pages: 0 })
  const spent = fill.kind === kind ? fill.pages : 0
  const starved = kind !== 'all' && feed.status === 'ready' && !feed.done && tiles.length < FILL_TARGET && spent < MAX_FILL_PAGES
  React.useEffect(() => {
    if (!starved || feed.more) return
    setFill({ kind, pages: spent + 1 })
    void loadMore()
  }, [starved, feed.more, feed.tiles.length, loadMore, kind, spent])
  const [online, setOnline] = React.useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))

  React.useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  /* The server learns what was seen on this surface (qualified impressions only — see useImpressionRef). */
  React.useEffect(() => {
    setImpressionContext('TRENDING', feed.sessionId)
    return () => { void flushImpressions(true) }
  }, [feed.sessionId])

  /* Scroll: restore on Back, start at the top when the topic changes. */
  const restored = React.useRef(false)
  React.useEffect(() => {
    if (feed.status !== 'ready' || restored.current) return
    restored.current = true
    if (arrivedByBack) restoreScroll(exploreScrollFor(topic))
  }, [feed.status, topic, arrivedByBack])
  const lastTopic = React.useRef(topic)
  React.useEffect(() => {
    if (lastTopic.current === topic) return
    lastTopic.current = topic
    window.scrollTo({ top: 0 })
  }, [topic])

  const submit = (q) => { if (q) navigate(`/search?q=${encodeURIComponent(cleanQuery(q))}`) }
  const open = React.useCallback((tile) => {
    saveExploreScroll(topic, window.scrollY)
    navigate(tile.href)
  }, [navigate, topic])

  /* Sections between chunks. Keys are "after chunk N". They belong to "All"; a filter shows only its grid. */
  const sections = React.useMemo(() => (kind !== 'all' ? {} : {
    0: <TrendingNow t={t}/>,
    1: <PeopleStrip t={t}/>,
    2: <PopularReels tiles={feed.tiles} t={t} onOpen={open}/>,
    3: <DiscoverCards t={t}/>,
    4: <SoundsRow t={t}/>,
  }), [t, feed.tiles, open, kind])

  const failed = feed.status === 'error'
  const filling = starved || (kind !== 'all' && feed.more)
  const empty = feed.status === 'empty' || (feed.status === 'ready' && tiles.length === 0 && !filling)
  const loading = feed.status === 'loading' || (tiles.length === 0 && filling)

  const pills = [
    { value: 'all', label: t('explore.topics.all'), icon: 'grid' },
    { value: 'photos', label: st('tag.filter.photos'), icon: 'image' },
    { value: 'reels', label: st('tag.filter.reels'), icon: 'reels' },
  ]

  return (
    <Page width="wide" className="xp">
      <div className="xp-bar sticky top-14 z-20 bg-background/95 backdrop-blur sm:top-0">
        <div className="flex items-center gap-6 px-4 pb-3 pt-2 sm:px-0 sm:pt-4">
          <h1 className="flex-none text-2xl font-bold leading-tight text-foreground max-md:sr-only">{t('explore.title')}</h1>
          <div className="min-w-0 flex-1 md:max-w-[36rem]">
            <SearchBox value={draft} onChange={setDraft} onSubmit={submit}
              onRemoveRecent={(q) => api.searchV2.clearHistory(q)} onClearRecent={() => api.searchV2.clearHistory()} id="xp-box"/>
          </div>
        </div>
        <Pills items={pills} value={kind} onChange={pickKind} label={st('search.filters')}/>
      </div>

      <div className="flex flex-col gap-2 empty:hidden">
        {!online && <Note icon="wifioff" role="status">{t('explore.offline')}</Note>}
        {feed.degraded && online && <Note role="status">{t('explore.degraded')}</Note>}
      </div>

      {failed ? (
        <div role="alert">
          <EmptyState icon="wifioff" title={t('explore.error.title')} text={t('explore.error.hint')}
            action={<Button onClick={feed.retry}><Icon name="refresh"/>{t('explore.retry')}</Button>}/>
        </div>
      ) : empty ? (
        <>
          <EmptyState icon="search" title={t('explore.empty.title')} text={t('explore.empty.hint')}
            action={kind !== 'all' ? <Button variant="secondary" onClick={() => pickKind('all')}>{t('explore.topics.all')}</Button> : undefined}/>
          {kind === 'all' && <><TrendingNow t={t}/><PeopleStrip t={t}/></>}
        </>
      ) : (
        <div className="pt-1">
          <MosaicGrid tiles={tiles} done={feed.done} loading={loading} loadingMore={feed.more} onMore={feed.loadMore}
            t={t} rtl={rtl} onOpen={open} sections={sections} label={t('explore.grid.label')} tick={feed.tiles.length}/>
        </div>
      )}

      {feed.status === 'ready' && feed.done && tiles.length > 0 && (
        <div className="flex flex-col items-center gap-1 px-6 pb-10 pt-6 text-center text-sm text-muted-foreground" role="status">
          <span className="mb-1 grid size-10 place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-5"><Icon name="check"/></span>
          <b className="text-base font-semibold text-foreground">{t('explore.caught_up')}</b>
          <span>{t('explore.caught_up.hint')}</span>
        </div>
      )}
    </Page>
  )
}
