/* =========================================================
   Explore page — /explore       (SEARCH: global-search.md)
   ---------------------------------------------------------
   The unified search surface: ONE query over up to seven ES
   indices, merged into one score-ordered list across all EIGHT
   entity types — posts, reels, questions, ANSWERS, research,
   people, channels and sounds. Rows render straight from the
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
import { Icon, Avatar, fmt } from '../components/ui.jsx'
import { initialsOf, handleOf } from '../api/adapters.js'
import { PymkRail } from '../components/PeopleYouMayKnow.jsx'
import { api, hitHref } from '../api/index.js'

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

/* The tab row IS the `types=` vocabulary — all eight, plus ALL. Keeping the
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
  ['CHANNEL', 'Channels'],
  ['SOUND', 'Sounds'],
]
const typesArg = (f) => (f === 'ALL' ? undefined : [f])

const TYPE_META = {
  POST:     { icon:'feed',      label:'Post',     plural:'Posts',     color:'var(--ink-2)' },
  REEL:     { icon:'reels',     label:'Reel',     plural:'Reels',     color:'var(--rose)' },
  QUESTION: { icon:'qna',       label:'Question', plural:'Questions', color:'var(--emerald)' },
  ANSWER:   { icon:'comment',   label:'Answer',   plural:'Answers',   color:'var(--emerald-deep)' },
  RESEARCH: { icon:'research',  label:'Research', plural:'Research',  color:'var(--brass)' },
  USER:     { icon:'user',      label:'Person',   plural:'People',    color:'var(--navy)' },
  CHANNEL:  { icon:'megaphone', label:'Channel',  plural:'Channels',  color:'var(--blue)' },
  SOUND:    { icon:'music',     label:'Sound',    plural:'Sounds',    color:'var(--emerald-deep)' },
}
const TYPE_ORDER = ['POST', 'REEL', 'QUESTION', 'ANSWER', 'RESEARCH', 'USER', 'CHANNEL', 'SOUND']

/* A ninth type can ship on the server before this table knows about it. Render
   it as a plain content row labelled with whatever the server called it —
   never crash on a missing meta, never silently drop the row. */
const metaOf = (t) => TYPE_META[t] || { icon:'feed', label: t || 'Result', plural: t || 'Other', color:'var(--muted)' }

/* What makes two searches "the same search": the term, the type filter, and
   which engine answered (the people tab can switch to the dedicated one).

   The separator is a NUL written as the ESCAPE `\u0000`, never as a literal
   control byte in the source. Identical at runtime — but a raw NUL makes the
   whole file `data` to file(1), so ripgrep and grep treat it as binary and skip
   it, and the file vanishes from every codebase search. (It did: this page
   returned nothing for its own class names until the byte was escaped.) A NUL
   still cannot occur inside a typed search term, so the key stays unambiguous. */
const searchKeyOf = (term, filter, scholars) => `${term}\u0000${filter}\u0000${scholars ? 1 : 0}`

/* Trending-tag scope only exists for the four CONTENT scopes the tag
   subsystem counts; people/channels/sounds/answers fall back to ALL. */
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
   Rows. Three shapes, because three of the eight types are not
   authored content and reading them as though they were is what
   makes a merged result list feel wrong: a person is not "posted
   by" anyone, a channel's `authorUsername` IS its @handle, and a
   sound's `authorName` is the ARTIST.
   --------------------------------------------------------- */

/* Real thumbnail layer for a reel tile: the poster image when the row carries
   one, otherwise the video element's own first frame — preload="metadata"
   paints it without downloading the clip, and the #t=0.1 media fragment
   forces Safari to actually render that frame. Renders nothing (the tile's
   gradient fallback shows through) when the reel has no media at all. */
const REEL_IMG_RE = /\.(jpe?g|png|webp|gif|avif)([?#]|$)/i
function ReelShot({ media }) {
  const m = media?.[0] || null
  const url = m?.poster || m?.url || null
  if (!url) return null
  if (REEL_IMG_RE.test(url)) {
    return (
      <span
        className="reel-shot"
        style={{ backgroundImage: `url("${url}")`, backgroundSize: 'cover', backgroundPosition: 'center', backgroundColor: '#0d1520' }}
        aria-hidden="true"
      />
    )
  }
  return (
    <video
      className="reel-shot"
      src={`${url}#t=0.1`}
      preload="metadata"
      muted
      playsInline
      aria-hidden="true"
      tabIndex={-1}
    />
  )
}

/** Content hit — post, reel, question, answer, research. */
function ContentRow({ hit, onOpen }) {
  const meta = metaOf(hit.contentType)
  const display = hit.authorName || hit.authorUsername || 'Member'
  // '' fallback, not the default 'member': an absent username must render as
  // nothing, not as a fabricated @member the reader could try to visit.
  const handle = handleOf(hit.authorUsername || '', '')
  const avc = gradientFor(hit.authorUsername || hit.authorName || hit.contentId)
  return (
    <article className="qna-card x-hit" onClick={onOpen} data-hit={`${hit.contentType}:${hit.contentId}`}>
      <header>
        <Avatar initials={initialsOf(display)} color={avc} size={40}/>
        <div>
          <div className="qna-name">
            <b>{display}</b>
            {handle && <span className="muted text-xs" style={{ marginLeft:6 }}>@{handle}</span>}
          </div>
          <div className="qna-sub">
            <span className="x-hit-kind">
              <Icon name={meta.icon} className="xs" style={{ color:meta.color }}/>{meta.label}
            </span>
            {hit.time && <> · {hit.time}</>}
          </div>
        </div>
        <span className="status hit-type-pill" style={{ color:meta.color }}>{meta.label}</span>
      </header>
      {hit.titlePreview && <h3 dir="auto">{hit.titlePreview}</h3>}
      {/* An answer opens its QUESTION — say so, so the jump isn't a surprise. */}
      {hit.contentType === 'ANSWER' && (
        <p className="muted text-xs x-hit-note"><Icon name="qna" className="xs"/>Opens the question this answers</p>
      )}
    </article>
  )
}

/** USER hit — `titlePreview` is the display name, `authorUsername` the handle. */
function PersonRow({ hit, onOpen }) {
  const display = hit.titlePreview || hit.authorName || hit.authorUsername || 'Member'
  const handle = handleOf(hit.authorUsername || '', '')
  return (
    <article className="qna-card x-hit x-hit-person" onClick={onOpen} data-hit={`USER:${hit.contentId}`}>
      <header>
        <Avatar initials={initialsOf(display)} color={gradientFor(hit.authorUsername || hit.contentId)} size={44}/>
        <div>
          <div className="qna-name"><b>{display}</b></div>
          <div className="qna-sub">{handle ? `@${handle}` : 'Member'}</div>
        </div>
        <span className="status hit-type-pill" style={{ color:TYPE_META.USER.color }}>Person</span>
      </header>
    </article>
  )
}

/** CHANNEL hit — `authorUsername` is the channel @handle, not a person. */
function ChannelRow({ hit, onOpen }) {
  const title = hit.titlePreview || 'Channel'
  const handle = handleOf(hit.authorUsername || '', '')
  return (
    <article className="qna-card x-hit x-hit-channel" onClick={onOpen} data-hit={`CHANNEL:${hit.contentId}`}>
      <header>
        <span className="x-hit-crest"><Icon name="megaphone" className="sm"/></span>
        <div>
          <div className="qna-name"><b dir="auto">{title}</b></div>
          <div className="qna-sub">{handle ? `@${handle}` : 'Public channel'}{hit.time && <> · {hit.time}</>}</div>
        </div>
        <span className="status hit-type-pill" style={{ color:TYPE_META.CHANNEL.color }}>Channel</span>
      </header>
    </article>
  )
}

/** SOUND hit — no route exists, so it plays in place. `authorName` = artist. */
function SoundRow({ hit, playing, onPlay }) {
  const title = hit.titlePreview || 'Sound'
  const artist = hit.authorName || hit.authorUsername || ''
  const on = playing === hit.contentId
  return (
    <article className="qna-card x-hit x-hit-sound" data-hit={`SOUND:${hit.contentId}`}>
      <header>
        <span className="x-hit-crest is-sound"><Icon name="music" className="sm"/></span>
        <div>
          <div className="qna-name"><b dir="auto">{title}</b></div>
          <div className="qna-sub">{artist || 'Sound'}</div>
        </div>
        <button className="icon-btn tint" onClick={() => onPlay(hit)} title={on ? 'Pause' : 'Preview'} aria-label={on ? 'Pause' : 'Preview'}>
          <Icon name={on ? 'pause' : 'play'} className="sm"/>
        </button>
      </header>
    </article>
  )
}

function HitSkeleton() {
  return (
    <article className="qna-card x-skel">
      <header>
        <span className="src-ic x-skel-av"/>
        <div style={{ flex:1 }}>
          <div className="x-skel-bar" style={{ width:'40%' }}/>
          <div className="x-skel-bar" style={{ width:'28%', marginTop:6 }}/>
        </div>
      </header>
      <div className="x-skel-bar" style={{ width:'85%', height:18, marginTop:10 }}/>
      <div className="x-skel-bar" style={{ width:'62%', height:18, marginTop:6 }}/>
    </article>
  )
}

function TrendingStrip({ trending, navigate, title = 'Trending tags', scope = 'ALL' }) {
  if (!trending.length) return null
  return (
    <section className="x-sec">
      <h3 className="x-kick">
        {title}
        {scope !== 'ALL' && <small style={{ color:'var(--muted)', fontWeight:600 }}>in {scope.toLowerCase()}</small>}
      </h3>
      <div className="chips" style={{ marginBottom: 0 }}>
        {trending.map(t => (
          <button key={t.tag} className="chip" onClick={() => navigate(`/tags/${encodeURIComponent(t.tag)}`)} title={`${fmt(t.usageCount)} uses`}>
            <span style={{ color:'var(--rubric)' }}>#</span>{t.tag}
            <i className="muted text-xs" style={{ fontStyle:'normal', marginLeft:4 }}>{fmt(t.usageCount)}</i>
          </button>
        ))}
      </div>
    </section>
  )
}

export function ExplorePage() {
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
  const [scholarsOnly, setScholarsOnly] = React.useState(false)   // People tab → dedicated endpoint
  const [soundCard, setSoundCard] = React.useState(null)   // ?sound=<id> deep link
  const [playing, setPlaying] = React.useState(null)
  const [sounds, setSounds] = React.useState([])
  const [featured, setFeatured] = React.useState([])
  const [reels, setReels] = React.useState([])
  const [channels, setChannels] = React.useState([])
  const [trending, setTrending] = React.useState([])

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

  const runSearch = async (term, f = filter, scholars = scholarsOnly) => {
    if (!term.trim()) { setHits(null); setDegraded(false); setTagHits([]); return }
    inflight.current?.abort()
    pageCtl.current?.abort()          // a page-2 for the OLD search must not land in the new list
    const ctl = new AbortController()
    inflight.current = ctl
    activeKey.current = searchKeyOf(term, f, scholars)
    setSearching(true); setCursor(''); setHasMore(false)
    try {
      /* People + "verified contributors only" is the ONE case that leaves the
         unified index on purpose: role filtering lives on the dedicated
         Postgres people search (transactionally fresh, `eligibleContributor`),
         which the global index cannot express. Same rows, different engine. */
      if (f === 'USER' && scholars) {
        const res = await api.users.search(term, { size: SIZE, eligibleContributor: true, signal: ctl.signal })
        if (ctl.signal.aborted) return          // belt: a resolved-then-aborted race still must not paint
        setHits(res.items.map(u => ({
          contentType: 'USER', contentId: u.id, titlePreview: u.full,
          authorUsername: u.handle, authorName: u.full, score: 0, time: '',
        })))
        setDegraded(false); setCursor(''); setHasMore(false)
        return
      }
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
  const doSearch = (term, f = filter, scholars = scholarsOnly) => {
    clearTimeout(debounce.current)
    lastTerm.current = term
    const next = {}
    if (term) next.q = term
    if (f !== 'ALL') next.type = f
    setParams(next, { replace: true })
    if (term) { runSearch(term, f, scholars); runTags(term) }
    else { inflight.current?.abort(); inflight.current = null; setHits(null); setDegraded(false); setTagHits([]) }
  }
  const pickFilter = (f) => {
    setFilter(f)
    if (q.trim()) doSearch(q.trim(), f)
    else setParams(f === 'ALL' ? {} : { type: f }, { replace: true })
  }
  const toggleScholars = () => {
    const next = !scholarsOnly
    setScholarsOnly(next)
    if (q.trim()) doSearch(q.trim(), 'USER', next)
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

  React.useEffect(() => {
    // The category endpoint can return the same sound twice on live data —
    // dedupe by title+artist for display (the rail is a shelf, not a ledger).
    api.sounds.byCategory('NASHEED').then(rows => {
      const seen = new Set()
      setSounds((rows || []).filter(s => {
        const k = `${s.title}|${s.artist}`
        return !seen.has(k) && seen.add(k)
      }).slice(0, 5))
    }).catch(() => {})
    api.research.feed({ size: 3 }).then(setFeatured).catch(() => {})
    api.channels.discover('').then(rows => setChannels((rows || []).slice(0, 4))).catch(() => {})
    ;(async () => {
      let r = []
      try { r = await api.reels.forYou({ pageSize: 9 }) } catch { /* not deployed */ }
      if (!r?.length) { try { r = await api.reels.feed({ pageSize: 9 }) } catch { /* ignore */ } }
      setReels(r || [])
    })()
  }, [])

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
    if (h.contentType === 'CHANNEL') return <ChannelRow key={key} hit={h} onOpen={() => openHit(h)}/>
    if (h.contentType === 'SOUND')   return <SoundRow   key={key} hit={h} playing={playing} onPlay={previewHit}/>
    return <ContentRow key={key} hit={h} onOpen={() => openHit(h)}/>
  }

  return (
    <div className="main center">
      <div className="col-main">
        <div className="phead">
          <div>
            <h1>Explore</h1>
            <p className="sub">Search posts, reels, answers, research, people, channels and sounds across the Hikmah Web community.</p>
          </div>
        </div>

        <div className="explore-search">
          <Icon name="search" className="sm"/>
          <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={onKey}
            placeholder="Search everything — people, channels, research, sounds…"/>
          {hits !== null ? <button className="kbd" onClick={clear}>Clear</button> : <span className="kbd">⏎</span>}
        </div>

        {/* A sound has no page of its own; a ?sound= link lands here. */}
        {soundCard && (
          <div className="x-note x-sound-card">
            <span className="x-hit-crest is-sound"><Icon name="music" className="sm"/></span>
            <div style={{ flex:1, minWidth:0 }}>
              <b dir="auto">{soundCard.title}</b>
              <div className="muted text-xs">{soundCard.artist}{soundCard.useCount ? ` · used ${fmt(soundCard.useCount)}×` : ''}</div>
            </div>
            <button className="icon-btn tint" onClick={() => preview(soundCard)} aria-label={playing === soundCard.id ? 'Pause' : 'Preview'}>
              <Icon name={playing === soundCard.id ? 'pause' : 'play'} className="sm"/>
            </button>
          </div>
        )}

        {hits !== null ? (
          <>
            <div className="tabs x-tabs">
              {TYPES.map(([k, lab]) => {
                const n = filter === 'ALL' ? counts[k] : (k === filter ? counts.ALL : null)
                return (
                  <button key={k} className={'tab ' + (filter === k ? 'on' : '')} onClick={() => pickFilter(k)}>
                    {lab}{n != null && n > 0 && <i className="muted text-xs" style={{ fontStyle:'normal', marginLeft:6 }}>{n}</i>}
                  </button>
                )
              })}
            </div>

            {/* Role filtering is a property of the dedicated people search, not
                of the unified index — so the switch only exists on this tab. */}
            {filter === 'USER' && (
              <div className="x-people-opt">
                <button className={'chip' + (scholarsOnly ? ' on' : '')} onClick={toggleScholars}>
                  <Icon name="scholar" className="xs"/>Researchers &amp; scholars only
                </button>
                <small className="muted text-xs">
                  {scholarsOnly
                    ? 'Using the dedicated people search — transactionally fresh, role-filtered.'
                    : 'Ranked against all other content in one score scale.'}
                </small>
              </div>
            )}

            {/* Tags are their own subsystem (usage counters, not relevance) —
                shown as a strip so they never compete for rank with entities. */}
            {!!tagHits.length && (
              <div className="x-tagrow">
                <span className="muted text-xs">Tags</span>
                {tagHits.map(t => (
                  <button key={t.tag} className="chip" onClick={() => navigate(`/tags/${encodeURIComponent(t.tag)}`)}>
                    <span style={{ color:'var(--rubric)' }}>#</span>{t.tag}
                    <i className="muted text-xs" style={{ fontStyle:'normal', marginLeft:4 }}>{fmt(t.usageCount)}</i>
                  </button>
                ))}
              </div>
            )}

            {degraded && (
              <div className="x-note" style={{ marginBottom:12 }}>
                <div className="flex gap-8" style={{ alignItems:'center' }}>
                  <Icon name="shield" className="sm" style={{ color:'var(--rose)' }}/>
                  <div>
                    <b style={{ color:'var(--rose)' }}>Search is degraded</b>
                    <div className="muted text-sm">The search index is unreachable — try the trending tags below, or try again in a moment.</div>
                  </div>
                </div>
              </div>
            )}

            {searching ? (
              <div className="qna-list">{[0,1,2].map(i => <HitSkeleton key={i}/>)}</div>
            ) : !hits.length ? (
              <>
                <div className="x-empty">
                  <div className="x-empty-ic"><Icon name="search"/></div>
                  <div className="font-serif" style={{ fontSize:18, fontWeight:600, color:'var(--ink)' }}>No results for “{q}”</div>
                  <p className="muted text-sm" style={{ marginTop:6 }}>Try different keywords, or pick a trending tag below.</p>
                </div>
                <div style={{ marginTop:14 }}>
                  <TrendingStrip trending={trending} navigate={navigate} title="Try a trending tag" scope={SCOPE_OF[filter] || 'ALL'}/>
                </div>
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
                        <div className="section-label">
                          <span style={{ display:'inline-flex', alignItems:'center', gap:7 }}>
                            <Icon name={meta.icon} className="sm" style={{ color:meta.color }}/>{meta.plural}
                          </span>
                          <i>{rows.length}</i>
                        </div>
                        <div className="qna-list t-stagger">{rows.map(renderHit)}</div>
                      </React.Fragment>
                    )
                  })
                ) : (
                  <div className="qna-list t-stagger">{(hits || []).map(renderHit)}</div>
                )}
                {hasMore && (
                  <button className="btn btn-secondary btn-block mt-12" disabled={more} onClick={loadMore}>
                    {more ? 'Loading…' : 'Load more'}
                  </button>
                )}
                {!searching && !!trending.length && (
                  <div style={{ marginTop:18 }}>
                    <TrendingStrip trending={trending} navigate={navigate} title="More to explore" scope={SCOPE_OF[filter] || 'ALL'}/>
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <div className="xd">
            {!!recents.length && (
              <section className="xd-strip">
                <div className="xd-head">
                  <h3 className="x-kick"><Icon name="clock" className="sm"/> Recent searches</h3>
                  <button className="xd-all"
                    onClick={() => { try { localStorage.removeItem(RECENTS_KEY) } catch { /* ignore */ } setRecents([]) }}>
                    Clear
                  </button>
                </div>
                <div className="chips" style={{ marginBottom: 0 }}>
                  {recents.map(r => (
                    <button key={r} className="chip" onClick={() => { setQ(r); doSearch(r) }} title={`Search “${r}” again`}>
                      <Icon name="clock" className="xs"/>{r}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {!!trending.length && (
              <section className="xd-strip">
                <div className="xd-head">
                  <h3 className="x-kick"><Icon name="trending" className="sm"/> Trending tags</h3>
                </div>
                <div className="xd-tags">
                  {/* The endpoint is pre-ranked (top-N by the trending window),
                      so the position IS the rank — the top three wear the
                      Oxford chip; everyone else stays quiet. */}
                  {trending.map((t, i) => (
                    <button key={t.tag} className={'xd-tag' + (i < 3 ? ' top' : '')}
                      onClick={() => navigate(`/tags/${encodeURIComponent(t.tag)}`)}
                      title={`#${i + 1} trending · ${fmt(t.usageCount)} uses`}>
                      <i>{i + 1}</i>
                      <b dir="auto">#{t.tag}</b>
                      <span>{fmt(t.usageCount)}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <div className="xd-cols">
              <div className="xd-main">
                <section className="xd-sec">
                  <div className="xd-head">
                    <h3 className="x-kick"><Icon name="reels" className="sm"/> Trending reels</h3>
                    <button className="xd-all" onClick={() => navigate('/reels')}>See all</button>
                  </div>
                  {reels.length ? (
                    <div className="xd-reels">
                      {reels.map((r, i) => (
                        <button key={r.id} className={'xd-reel' + (i === 0 ? ' lead' : '')} onClick={() => navigate(`/reels/${r.id}`)}>
                          <ReelShot media={r.media}/>
                          <span className="xd-reel-ov" aria-hidden="true">
                            <span className="xd-reel-play"><Icon name="play"/></span>
                          </span>
                          <span className="xd-reel-meta">
                            {r.body ? <b dir="auto">{r.body.slice(0, i === 0 ? 64 : 40)}</b> : null}
                            <i>▶ {fmt(r.views)}</i>
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : <p className="muted text-sm">No reels yet.</p>}
                </section>

                <section className="xd-sec">
                  <div className="xd-head">
                    <h3 className="x-kick"><Icon name="research" className="sm"/> Featured research</h3>
                    <button className="xd-all" onClick={() => navigate('/research')}>See all</button>
                  </div>
                  {featured.length ? (<>
                    <article className="r-hero" onClick={() => navigate(`/research/${featured[0].id}`)}>
                      <span className="rh-ph" style={{ background: featured[0].cover }}/>
                      <div className="rh-panel">
                        <span className="rh-meta font-mono">{featured[0].irc}</span>
                        <h3 dir="auto">{featured[0].title}</h3>
                        {featured[0].abstract && <p className="r-abs">{featured[0].abstract}</p>}
                      </div>
                    </article>
                    {featured.length > 1 && (
                      <div className="r-list">
                        {featured.slice(1).map(r => (
                          <article key={r.id} className="r-card" onClick={() => navigate(`/research/${r.id}`)}>
                            <div className="r-cover" style={{ background:r.cover }}><span className="r-irc font-mono">{r.irc}</span></div>
                            <div className="r-body"><h3>{r.title}</h3><p className="r-abs">{r.abstract}</p></div>
                          </article>
                        ))}
                      </div>
                    )}
                  </>) : <p className="muted text-sm">No research yet.</p>}
                </section>
              </div>

              <aside className="xd-side">
                <section className="xd-card">
                  <div className="xd-head">
                    <h3 className="x-kick"><Icon name="music" className="sm"/> Trending sounds</h3>
                  </div>
                  <div className="rail-list">
                    {sounds.length ? sounds.map(s => (
                      <div key={s.id} className="rail-row">
                        {/* Real cover art when the sound has one; the music
                            glyph only as the no-art fallback. */}
                        <span
                          className="src-ic"
                          style={s.cover
                            ? { backgroundImage: `url("${s.cover}")`, backgroundSize: 'cover', backgroundPosition: 'center', backgroundColor: 'var(--emerald-deep)' }
                            : { background: 'var(--emerald-deep)' }}
                        >{!s.cover && <Icon name="music" className="sm"/>}</span>
                        <div className="rail-info"><div className="rail-name"><b>{s.title}</b></div><div className="rail-sub">{s.artist}</div></div>
                        <button className="icon-btn tint" onClick={() => preview(s)} aria-label={playing === s.id ? 'Pause' : 'Preview'}>
                          <Icon name={playing === s.id ? 'pause' : 'play'} className="sm"/>
                        </button>
                      </div>
                    )) : <p className="muted text-sm">No sounds yet.</p>}
                  </div>
                </section>

                <PymkRail limit={4} title="People to follow"/>

                {!!channels.length && (
                  <section className="xd-card">
                    <div className="xd-head">
                      <h3 className="x-kick"><Icon name="megaphone" className="sm"/> Channels to join</h3>
                      <button className="xd-all" onClick={() => navigate('/channels')}>See all</button>
                    </div>
                    <div className="xd-chan-list">
                      {channels.map(c => (
                        <button key={c.id} className="xd-chan" onClick={() => navigate(`/channels/${c.id}`)}>
                          {c.avatarUrl
                            ? <img src={c.avatarUrl} alt=""/>
                            : <span className="xd-chan-ph"><Icon name="megaphone" className="sm"/></span>}
                          <span className="xd-chan-body">
                            <b dir="auto">{c.title}</b>
                            <span>@{c.handle} · {fmt(c.subscriberCount)} subscriber{c.subscriberCount === 1 ? '' : 's'}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </aside>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
