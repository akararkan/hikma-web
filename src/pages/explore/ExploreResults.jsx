/* =========================================================
   Explore RESULTS — /explore?q=… · ?type=… · ?sound=…   (SEARCH: global-search.md)
   The classic unified search. The discovery grid (no query) is ExploreDiscover.jsx; the dedicated search page is /search.
   ---------------------------------------------------------
   The unified search surface: ONE query over up to six ES
   indices, merged into one score-ordered list across all SEVEN
   entity types — posts, reels, questions, ANSWERS, research,
   people and sounds. Rows render straight from the
   expanded hit (titlePreview / authorUsername / authorName /
   createdAt), so a results page costs ZERO hydration calls;
   hydration happens on tap, in the detail page.

   Three things here are load-bearing and easy to get wrong:

   · CURSOR MODE IS ENTERED WITH A CURSOR. The server only emits
     `nextCursor` once a `cursor` is present on the request — so
     "first page without one, then follow nextCursor" never
     advances and re-appends page 0. api.search.stream() opens
     cursor mode at the head for us; this page must never call
     the raw query() for paging.

   · ANSWERS have no page of their own. An answer hit carries
     `parentId` — the owning question — and that is the only way
     to open it (hitHref deep-links to the question).

   · SOUNDS are not a route. There is no sound page in this app,
     so a sound hit previews in place, and a deep link
     (?sound=<id>) resolves into the same preview card.

   Non-public content is never here: search is a public discovery
   surface, so FOLLOWERS_ONLY / ONLY_ME / PRIVATE items are
   excluded server-side for EVERYONE, including their author.
   When ES is degraded we still surface trending tags + featured
   content so the page is never a dead end.
   ========================================================= */
import React from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Skeleton } from '@/components/ui/skeleton'
import { Page, Pills, EmptyState, ListSkeleton } from '../../components/nibras/kit.jsx'
import { Icon, Avatar, fmt } from '../../components/ui.jsx'
import { SectionTitle, TextAction, Chip, ChipRow, Note, LoadMore, FOCUS } from '../../components/search/SearchBits.jsx'
import { initialsOf, handleOf } from '../../api/adapters.js'
import { api, hitHref } from '../../api/index.js'

/* Typical trending-chip widths (px) — the loading strip wraps into the same rows as the real one. */
const TREND_SKEL_W = [120, 106, 142, 158, 118, 116, 144, 113, 134, 103, 125, 126]

const SIZE = 12

/* Recent searches — client-only (there is no server history read; the GLOBAL_
   SEARCH activity log is write-side). Saved on COMMIT signals — Enter, opening
   a hit, arriving with ?q= — never on the debounced keystrokes, so the list
   holds searches, not typos. Capped at 8, case-insensitively deduped. */
const RECENTS_KEY = 'ika:recentSearches'
const readRecents = () => {
  try { return (JSON.parse(localStorage.getItem(RECENTS_KEY) || '[]') || []).filter(x => typeof x === 'string' && x.trim()) }
  catch { return [] }
}
const pushRecent = (term) => {
  const t = String(term || '').trim()
  const cur = readRecents()
  if (!t) return cur
  const next = [t, ...cur.filter(x => x.toLowerCase() !== t.toLowerCase())].slice(0, 8)
  try { localStorage.setItem(RECENTS_KEY, JSON.stringify(next)) } catch { /* best-effort */ }
  return next
}

/* The tab row IS the `types=` vocabulary — all seven, plus ALL. Keeping the
   list here (rather than importing SEARCH_TYPES) is deliberate: the order and
   the labels are editorial, the type ids are the contract. */
const TYPES = [
  ['ALL', 'All'],
  ['POST', 'Posts'],
  ['REEL', 'Reels'],
  ['QUESTION', 'Questions'],
  ['ANSWER', 'Answers'],
  ['RESEARCH', 'Research'],
  ['USER', 'People'],
  ['SOUND', 'Sounds'],
]
const typesArg = (f) => (f === 'ALL' ? undefined : [f])

const TYPE_META = {
  POST:     { icon:'feed',      label:'Post',     plural:'Posts' },
  REEL:     { icon:'reels',     label:'Reel',     plural:'Reels' },
  QUESTION: { icon:'qna',       label:'Question', plural:'Questions' },
  ANSWER:   { icon:'comment',   label:'Answer',   plural:'Answers' },
  RESEARCH: { icon:'research',  label:'Research', plural:'Research' },
  USER:     { icon:'user',      label:'Person',   plural:'People' },
  SOUND:    { icon:'music',     label:'Sound',    plural:'Sounds' },
}
const TYPE_ORDER = ['POST', 'REEL', 'QUESTION', 'ANSWER', 'RESEARCH', 'USER', 'SOUND']

/* An eighth type can ship on the server before this table knows about it. Render
   it as a plain content row labelled with whatever the server called it —
   never crash on a missing meta, never silently drop the row. */
const metaOf = (t) => TYPE_META[t] || { icon:'feed', label: t || 'Result', plural: t || 'Other' }

/* What makes two searches "the same search": the term, the type filter, and
   which engine answered (the people tab can switch to the dedicated one).

   The separator is a NUL written as the ESCAPE `\u0000`, never as a literal
   control byte in the source. Identical at runtime — but a raw NUL makes the
   whole file `data` to file(1), so ripgrep and grep treat it as binary and skip
   it, and the file vanishes from every codebase search. (It did: this page
   returned nothing for its own class names until the byte was escaped.) A NUL
   still cannot occur inside a typed search term, so the key stays unambiguous. */
const searchKeyOf = (term, filter) => `${term}\u0000${filter}`

/* Trending-tag scope only exists for the four CONTENT scopes the tag
   subsystem counts; people/sounds/answers fall back to ALL. */
const SCOPE_OF = { ALL:'ALL', POST:'POST', REEL:'REEL', QUESTION:'QUESTION', RESEARCH:'RESEARCH' }

/* Stable colour from username so an avatar matches the one on the detail page. */
const AVATAR_GRADIENTS = [
  'linear-gradient(135deg,#1f4e7e,#00172f)',
  'linear-gradient(135deg,#1f4e7e,#3e5570)',
  'linear-gradient(135deg,#5b7a67,#426a5a)',
  'linear-gradient(135deg,#8a4a5b,#5c2f3a)',
  'linear-gradient(135deg,#6b5b8a,#463a5c)',
]
function gradientFor(seed = '') {
  let h = 0
  for (let i = 0; i < String(seed).length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length]
}

/* ---------------------------------------------------------
   Rows. Three shapes, because two of the seven types are not
   authored content and reading them as though they were is what
   makes a merged result list feel wrong: a person is not "posted
   by" anyone, and a sound's `authorName` is the ARTIST.
   Borderless rows on the page colour, like the mobile result rows.
   --------------------------------------------------------- */
const ROW = 'flex items-center gap-3 px-4 py-2.5 sm:-mx-3 sm:rounded-lg sm:px-3'
const ROW_OPEN = ROW + ' cursor-pointer transition-colors hover:bg-muted/60 ' + FOCUS
const DISC = 'grid size-11 flex-none place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-5'
const openOnKey = (onOpen) => (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen() }

/** Content hit — post, reel, question, answer, research. */
function ContentRow({ hit, onOpen }) {
  const meta = metaOf(hit.contentType)
  const display = hit.authorName || hit.authorUsername || 'Member'
  // '' fallback, not the default 'member': an absent username must render as
  // nothing, not as a fabricated @member the reader could try to visit.
  const handle = handleOf(hit.authorUsername || '', '')
  const avc = gradientFor(hit.authorUsername || hit.authorName || hit.contentId)
  return (
    <article data-nb-row tabIndex={0} role="link" className={ROW_OPEN + ' items-start'} onClick={onOpen} onKeyDown={openOnKey(onOpen)} data-hit={`${hit.contentType}:${hit.contentId}`}>
      <Avatar initials={initialsOf(display)} color={avc} size={44}/>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <b className="truncate text-callout font-semibold text-foreground" dir="auto">{display}</b>
          {handle && <span className="flex-none text-footnote text-muted-foreground"><bdi dir="ltr">@{handle}</bdi></span>}
        </div>
        <div className="flex items-center gap-1.5 text-footnote text-muted-foreground [&_.ico]:size-3.5">
          <Icon name={meta.icon}/>{meta.label}{hit.time && <> · {hit.time}</>}
        </div>
        {hit.titlePreview && <h3 className="mt-1 line-clamp-3 text-base font-semibold leading-snug text-foreground" dir="auto">{hit.titlePreview}</h3>}
        {/* An answer opens its QUESTION — say so, so the jump isn't a surprise. */}
        {hit.contentType === 'ANSWER' && (
          <p className="mt-0.5 flex items-center gap-1.5 text-footnote text-muted-foreground [&_.ico]:size-3.5"><Icon name="qna"/>Opens the question this answers</p>
        )}
      </div>
    </article>
  )
}

/** USER hit — `titlePreview` is the display name, `authorUsername` the handle. */
function PersonRow({ hit, onOpen }) {
  const display = hit.titlePreview || hit.authorName || hit.authorUsername || 'Member'
  const handle = handleOf(hit.authorUsername || '', '')
  return (
    <article data-nb-row tabIndex={0} role="link" className={ROW_OPEN} onClick={onOpen} onKeyDown={openOnKey(onOpen)} data-hit={`USER:${hit.contentId}`}>
      <Avatar initials={initialsOf(display)} color={gradientFor(hit.authorUsername || hit.contentId)} size={44}/>
      <div className="flex min-w-0 flex-1 flex-col">
        <b className="truncate text-base font-semibold text-foreground" dir="auto">{display}</b>
        <span className="truncate text-footnote text-muted-foreground">{handle ? <bdi dir="ltr">@{handle}</bdi> : 'Member'}</span>
      </div>
      <span className="flex-none text-footnote text-muted-foreground">Person</span>
    </article>
  )
}

/** SOUND hit — no route exists, so it plays in place. `authorName` = artist. */
function SoundRow({ hit, playing, onPlay }) {
  const title = hit.titlePreview || 'Sound'
  const artist = hit.authorName || hit.authorUsername || ''
  const on = playing === hit.contentId
  return (
    <article data-nb-row className={ROW} data-hit={`SOUND:${hit.contentId}`}>
      <span className={DISC}><Icon name="music"/></span>
      <div className="flex min-w-0 flex-1 flex-col">
        <b className="truncate text-base font-semibold text-foreground" dir="auto">{title}</b>
        <span className="truncate text-footnote text-muted-foreground">{artist || 'Sound'}</span>
      </div>
      <PlayButton on={on} onClick={() => onPlay(hit)}/>
    </article>
  )
}

function PlayButton({ on, onClick }) {
  return (
    <button type="button" onClick={onClick} title={on ? 'Pause' : 'Preview'} aria-label={on ? 'Pause' : 'Preview'}
      className={'grid size-11 flex-none place-items-center rounded-full bg-accent text-accent-foreground hover:bg-accent/70 [&_.ico]:size-5 ' + FOCUS}>
      <Icon name={on ? 'pause' : 'play'}/>
    </button>
  )
}

/** A trending tag as a pill: rank (when ranked), #tag, uses. */
function TrendChip({ tag, rank, navigate }) {
  return (
    <button type="button" onClick={() => navigate(`/tags/${encodeURIComponent(tag.tag)}`)}
      title={rank ? `#${rank} trending · ${fmt(tag.usageCount)} uses` : `${fmt(tag.usageCount)} uses`}
      className={'inline-flex h-10 max-w-full items-center gap-2 rounded-pill bg-muted pe-4 text-sm font-semibold text-foreground transition-colors hover:bg-accent ' + (rank ? 'ps-1.5 ' : 'ps-4 ') + FOCUS}>
      {rank ? <span aria-hidden="true" className={'grid size-7 flex-none place-items-center rounded-full text-xs font-bold tabular-nums ' + (rank <= 3 ? 'bg-primary text-primary-foreground' : 'bg-accent text-accent-foreground')}>{rank}</span> : null}
      <bdi dir="auto" className="truncate">#{tag.tag}</bdi>
      <span className="text-xs font-medium tabular-nums text-muted-foreground">{fmt(tag.usageCount)}</span>
    </button>
  )
}

function TrendingStrip({ trending, navigate, title = 'Trending tags', scope = 'ALL', ranked = false }) {
  if (!trending.length) return null
  return (
    <section>
      <SectionTitle icon="trending">{title}{scope !== 'ALL' && <span className="ms-2 text-sm font-medium text-muted-foreground">in {scope.toLowerCase()}</span>}</SectionTitle>
      <ChipRow className="py-2">
        {trending.map((t, i) => <TrendChip key={t.tag} tag={t} rank={ranked ? i + 1 : 0} navigate={navigate}/>)}
      </ChipRow>
    </section>
  )
}

export default function ExploreResults() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const initialQ = params.get('q') || ''
  const initialType = (params.get('type') || 'ALL').toUpperCase()
  const [q, setQ] = React.useState(initialQ)
  const [hits, setHits] = React.useState(null)             // null = idle, [] = empty result
  const [searching, setSearching] = React.useState(false)
  const [filter, setFilter] = React.useState(TYPES.some(([k]) => k === initialType) ? initialType : 'ALL')
  const [cursor, setCursor] = React.useState('')           // opaque server token
  const [hasMore, setHasMore] = React.useState(false)
  const [more, setMore] = React.useState(false)
  const [degraded, setDegraded] = React.useState(false)
  const [tagHits, setTagHits] = React.useState([])         // /tags/search prefix matches for this query
  const [soundCard, setSoundCard] = React.useState(null)   // ?sound=<id> deep link
  const [playing, setPlaying] = React.useState(null)
  const [trending, setTrending] = React.useState([])
  const [trendLoaded, setTrendLoaded] = React.useState(false)   // UI-W-004: hold the strip's space until the first answer

  const audioRef = React.useRef(null)
  /* One in-flight search at a time. Without this, a slow early response can
     land AFTER a later one and overwrite fresher results with staler ones —
     the classic live-search race. `pageCtl` is the same idea for "load more",
     which is a SECOND request that can be in flight beside the first. */
  const inflight = React.useRef(null)
  const pageCtl = React.useRef(null)
  /* Identity of the search currently on screen. A response is only allowed to
     paint if this still matches what it was fetched for — the term alone is
     not enough, because changing the tab keeps the term. */
  const activeKey = React.useRef('')

  const preview = (sound) => {
    const url = sound.audioUrl
    if (!url) return
    if (!audioRef.current) audioRef.current = new Audio()
    const a = audioRef.current
    if (playing === sound.id) { a.pause(); setPlaying(null); return }
    a.src = url; a.play().catch(() => {}); setPlaying(sound.id)
    a.onended = () => setPlaying(null)
  }
  /* A SOUND hit is not a sound row — it has no audioUrl (the hit shape carries
     no media), so previewing one means fetching it first. */
  const previewHit = async (hit) => {
    if (playing === hit.contentId) { audioRef.current?.pause(); setPlaying(null); return }
    try {
      const s = await api.sounds.get(hit.contentId)
      if (s?.audioUrl) preview({ ...s, id: hit.contentId })
    } catch { /* the sound went away since indexing — silently ignore */ }
  }
  React.useEffect(() => () => { audioRef.current?.pause() }, [])

  const runSearch = async (term, f = filter) => {
    if (!term.trim()) { setHits(null); setDegraded(false); setTagHits([]); return }
    inflight.current?.abort()
    pageCtl.current?.abort()          // a page-2 for the OLD search must not land in the new list
    const ctl = new AbortController()
    inflight.current = ctl
    activeKey.current = searchKeyOf(term, f)
    setSearching(true); setCursor(''); setHasMore(false)
    try {
      const res = await api.search.stream(term, { types: typesArg(f), size: SIZE, signal: ctl.signal })
      setHits(res.results)
      setDegraded(res.degraded)
      setCursor(res.nextCursor)
      setHasMore(!!res.nextCursor)          // no token = no further page. Never guess from length.
    } catch (e) {
      if (e?.name === 'AbortError') return  // superseded by a newer keystroke
      setHits([]); setDegraded(false)
    } finally {
      if (inflight.current === ctl) { inflight.current = null; setSearching(false) }
    }
  }

  /* Tag typeahead runs BESIDE the entity search: /tags/search is a different
     subsystem (Cassandra prefix scan over the whole catalogue, not BM25), so
     it is its own strip rather than merged rows in a score-ordered list. */
  const runTags = async (term) => {
    const prefix = term.replace(/^#/, '').trim()
    if (!prefix) { setTagHits([]); return }
    try { setTagHits(await api.tags.search({ prefix, limit: 6 })) } catch { setTagHits([]) }
  }

  /* A cursor is minted FOR ONE SEARCH — term AND `types` AND which engine
     answered it. Paging is therefore keyed on all three: comparing only the
     term let a tab click during an in-flight page 2 append the previous type's
     rows into the filtered list AND overwrite its cursor with a token from a
     different `types=` set, which then skipped the rest of the results. */
  const loadMore = async () => {
    if (more || !hasMore || !cursor) return
    const term = lastTerm.current
    const key = activeKey.current
    pageCtl.current?.abort()
    const ctl = new AbortController()
    pageCtl.current = ctl
    setMore(true)
    try {
      const res = await api.search.stream(term, { types: typesArg(filter), cursor, size: SIZE, signal: ctl.signal })
      if (activeKey.current !== key) return          // the search changed under us
      setHits(prev => [...(prev || []), ...res.results])
      setCursor(res.nextCursor)
      setHasMore(!!res.nextCursor)
      setDegraded(res.degraded)
    } catch { /* keep what is already on screen */ } finally {
      if (pageCtl.current === ctl) pageCtl.current = null
      setMore(false)
    }
  }

  /* Seeded with the URL's term, not '': the debounce effect below runs BEFORE
     the mount effect, so an empty seed makes it schedule a second, identical
     search for a query the mount effect is already running. */
  const lastTerm = React.useRef(initialQ)
  const [recents, setRecents] = React.useState(readRecents)

  /* The debounce timer lives in a ref so anything that searches NOW can cancel
     it. Otherwise a tab click within the debounce window is overwritten 350ms
     later by the timer, which still carries the previous filter. */
  const debounce = React.useRef(null)
  const doSearch = (term, f = filter) => {
    clearTimeout(debounce.current)
    lastTerm.current = term
    const next = {}
    if (term) next.q = term
    if (f !== 'ALL') next.type = f
    setParams(next, { replace: true })
    if (term) { runSearch(term, f); runTags(term) }
    else { inflight.current?.abort(); inflight.current = null; setHits(null); setDegraded(false); setTagHits([]) }
  }
  const pickFilter = (f) => {
    setFilter(f)
    if (q.trim()) doSearch(q.trim(), f)
    else setParams(f === 'ALL' ? {} : { type: f }, { replace: true })
  }
  // debounced live search — results update ~350ms after you stop typing
  React.useEffect(() => {
    const term = q.trim()
    if (term === lastTerm.current) return
    debounce.current = setTimeout(() => doSearch(term), 350)
    return () => clearTimeout(debounce.current)
  }, [q]) // eslint-disable-line react-hooks/exhaustive-deps

  /* The URL is an input, not just an output. Arriving with ?q= (header
     typeahead, a shared link, browser Back) has to run that search — including
     when the page is ALREADY mounted, which is exactly what happens when the
     topbar searches again from /explore. Without this the address bar changes
     and nothing else does. */
  const urlQ = params.get('q') || ''
  React.useEffect(() => {
    if (urlQ === lastTerm.current) return
    setQ(urlQ)
    if (urlQ) setRecents(pushRecent(urlQ))   // typeahead / shared link / Back — all committed searches
    doSearch(urlQ)          // owns lastTerm, the URL and the request
  }, [urlQ]) // eslint-disable-line react-hooks/exhaustive-deps

  // First paint: the URL already carries a term (the effect above sees no change).
  React.useEffect(() => {
    if (initialQ) { runSearch(initialQ, filter); runTags(initialQ) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    api.tags.trending({ scope: SCOPE_OF[filter] || 'ALL', limit: 12 })
      .then(setTrending).catch(() => {})
      .finally(() => setTrendLoaded(true))
  }, [filter])

  /* ?sound=<id> — a sound hit has nowhere else to land, so the deep link
     resolves the row here and offers it for preview. Keyed on the ID, not on
     `params`: that object's identity changes on every search keystroke that
     rewrites the URL, which would re-run this on each one. */
  const soundParam = params.get('sound')
  React.useEffect(() => {
    if (!soundParam) { setSoundCard(null); return }
    let alive = true
    api.sounds.get(soundParam).then(s => { if (alive) setSoundCard(s) }).catch(() => { if (alive) setSoundCard(null) })
    return () => { alive = false }
  }, [soundParam])

  const onKey = (e) => { if (e.key === 'Enter') { setRecents(pushRecent(q.trim())); doSearch(q.trim()) } }
  /* Clearing goes through doSearch('') rather than resetting state by hand:
     that path already cancels the pending keystroke AND aborts the request on
     the wire, which is what stops a search from before the click repainting
     over the emptied box. */
  const clear = () => {
    setQ(''); setFilter('ALL'); setSearching(false)
    doSearch('', 'ALL')
  }

  const openHit = (h) => {
    if (lastTerm.current) setRecents(pushRecent(lastTerm.current))   // a search someone opened a result from is worth remembering
    if (h.contentType === 'SOUND') { previewHit(h); return }
    const href = hitHref(h)
    if (href) navigate(href)
  }

  const counts = React.useMemo(() => {
    const c = { ALL: hits?.length || 0 }
    for (const t of TYPE_ORDER) c[t] = 0
    for (const h of hits || []) c[h.contentType] = (c[h.contentType] || 0) + 1
    return c
  }, [hits])

  const grouped = React.useMemo(() => {
    const g = {}
    for (const t of TYPE_ORDER) g[t] = []
    for (const h of hits || []) (g[h.contentType] ||= []).push(h)
    return g
  }, [hits])

  /* Sections in the editorial order, THEN anything the server sent that this
     build has never heard of — the previous shape iterated a fixed list, so a
     new entity type would have been counted in the tab badge and then quietly
     never drawn. */
  const sectionOrder = React.useMemo(() => {
    const extra = Object.keys(grouped).filter(t => !TYPE_ORDER.includes(t) && grouped[t]?.length)
    return [...TYPE_ORDER, ...extra]
  }, [grouped])

  /* `data-hit` is the row's identity in the DOM: the merged list is paged, and
     "did page 2 append the same rows again?" is otherwise unanswerable from
     the outside — the author line repeats legitimately across results. */
  const renderHit = (h) => {
    const key = `${h.contentType}:${h.contentId}`
    if (h.contentType === 'USER')    return <PersonRow  key={key} hit={h} onOpen={() => openHit(h)}/>
    if (h.contentType === 'SOUND')   return <SoundRow   key={key} hit={h} playing={playing} onPlay={previewHit}/>
    return <ContentRow key={key} hit={h} onOpen={() => openHit(h)}/>
  }

  const tabItems = TYPES.map(([k, lab]) => ({ value: k, label: lab, count: filter === 'ALL' ? counts[k] : (k === filter ? counts.ALL : 0) }))

  return (
    <Page width="content">
      <div className="sticky top-14 z-20 bg-background/95 backdrop-blur sm:top-0">
        <div className="flex items-center gap-6 px-4 pb-3 pt-2 sm:px-0 sm:pt-4">
          <h1 className="flex-none text-2xl font-bold leading-tight text-foreground max-md:sr-only">Explore</h1>
          <div className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-pill bg-muted ps-4 pe-1.5 transition-shadow focus-within:bg-background focus-within:ring-2 focus-within:ring-ring">
            <span className="flex-none text-muted-foreground [&_.ico]:size-5"><Icon name="search"/></span>
            <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKey} dir="auto" enterKeyHint="search"
              aria-label="Search everything"
              placeholder="Search everything — people, research, sounds…"
              className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-base text-foreground outline-none placeholder:text-placeholder"/>
            {hits !== null && (
              <button type="button" onClick={clear} aria-label="Clear"
                className={'grid size-8 flex-none place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground [&_.ico]:size-4 ' + FOCUS}>
                <Icon name="close"/>
              </button>
            )}
          </div>
        </div>
        {hits !== null && <Pills items={tabItems} value={filter} onChange={pickFilter} label="Result types"/>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 px-4 pb-2 sm:px-0">
        <p className="text-sm text-muted-foreground">Search posts, reels, answers, research, people and sounds across the Nibras community.</p>
        <TextAction className="xr-home -ms-2" onClick={() => navigate('/explore')}><Icon name="grid"/>Back to Explore</TextAction>
      </div>

      {/* A sound has no page of its own; a ?sound= link lands here. */}
      {soundCard && (
        <div className="mx-4 mb-3 flex items-center gap-3 rounded-card border border-border bg-card p-3 sm:mx-0">
          <span className={DISC}><Icon name="music"/></span>
          <div className="flex min-w-0 flex-1 flex-col">
            <b className="truncate text-base font-semibold text-foreground" dir="auto">{soundCard.title}</b>
            <span className="truncate text-footnote text-muted-foreground">{soundCard.artist}{soundCard.useCount ? ` · used ${fmt(soundCard.useCount)}×` : ''}</span>
          </div>
          <PlayButton on={playing === soundCard.id} onClick={() => preview(soundCard)}/>
        </div>
      )}

      {hits !== null ? (
        <>
          {/* Tags are their own subsystem (usage counters, not relevance) —
              shown as a strip so they never compete for rank with entities. */}
          {!!tagHits.length && (
            <ChipRow rail className="items-center pb-3">
              <span className="flex-none text-footnote font-semibold text-muted-foreground">Tags</span>
              {tagHits.map(t => <TrendChip key={t.tag} tag={t} navigate={navigate}/>)}
            </ChipRow>
          )}

          {degraded && (
            <Note icon="shield" tone="danger" className="mb-3">
              <b className="font-semibold">Search is degraded</b>
              <span className="block">The search index is unreachable — try the trending tags below, or try again in a moment.</span>
            </Note>
          )}

          {searching ? (
            <ListSkeleton rows={4}/>
          ) : !hits.length ? (
            <>
              <EmptyState icon="search" title={`No results for “${q}”`} text="Try different keywords, or pick a trending tag below."/>
              <TrendingStrip trending={trending} navigate={navigate} title="Try a trending tag" scope={SCOPE_OF[filter] || 'ALL'}/>
            </>
          ) : (
            <>
              {filter === 'ALL' ? (
                sectionOrder.map(t => {
                  const rows = grouped[t] || []
                  if (!rows.length) return null
                  const meta = metaOf(t)
                  return (
                    <React.Fragment key={t}>
                      <SectionTitle icon={meta.icon} action={<span className="text-sm tabular-nums text-muted-foreground">{rows.length}</span>}>{meta.plural}</SectionTitle>
                      <div className="flex flex-col">{rows.map(renderHit)}</div>
                    </React.Fragment>
                  )
                })
              ) : (
                <div className="flex flex-col">{(hits || []).map(renderHit)}</div>
              )}
              {hasMore && <LoadMore busy={more} onClick={loadMore}>{more ? 'Loading…' : 'Load more'}</LoadMore>}
              {!searching && !!trending.length && (
                <TrendingStrip trending={trending} navigate={navigate} title="More to explore" scope={SCOPE_OF[filter] || 'ALL'}/>
              )}
            </>
          )}
        </>
      ) : (
        <div>
          {!!recents.length && (
            <section>
              <SectionTitle icon="clock" action={(
                <TextAction onClick={() => { try { localStorage.removeItem(RECENTS_KEY) } catch { /* ignore */ } setRecents([]) }}>Clear</TextAction>
              )}>Recent searches</SectionTitle>
              <ChipRow className="py-2">
                {recents.map(r => (
                  <Chip key={r} icon="clock" onClick={() => { setQ(r); doSearch(r) }} title={`Search “${r}” again`}><span dir="auto">{r}</span></Chip>
                ))}
              </ChipRow>
            </section>
          )}

          {!trendLoaded && (
            /* Same box as the loaded strip (heading + 12 chip-sized placeholders), so the
               rows below do not jump when the tags arrive (UI-W-004). */
            <section aria-busy="true">
              <SectionTitle icon="trending">Trending tags</SectionTitle>
              <ChipRow className="py-2" aria-hidden="true">
                {TREND_SKEL_W.map((w, i) => <Skeleton key={i} className="h-10 rounded-pill" style={{ width: w }}/>)}
              </ChipRow>
            </section>
          )}
          {/* The endpoint is pre-ranked (top-N by the trending window), so the position IS the rank —
              the top three wear the Oxford disc; everyone else stays quiet. */}
          {!!trending.length && <TrendingStrip trending={trending} navigate={navigate} ranked/>}
        </div>
      )}
    </Page>
  )
}
