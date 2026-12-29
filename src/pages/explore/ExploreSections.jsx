/* =========================================================
   ExploreSections — the bands between the media grid's chunks.

   Every section reserves its final height while it loads (a skeleton of the same size) and removes itself when it has
   nothing to show, so no section ever pushes the page around when its data lands. Each uses ONLY existing endpoints:

     TrendingNow     GET /tags/trending
     PeopleStrip     GET /posts/suggestions/detailed (→ who-to-follow when the graph is cold); Follow / Requested via
                     the shared FollowButton (private accounts become a request)
     PopularReels    derived from the tiles already loaded — no extra request
     DiscoverCards   GET /researches/feed + GET /questions — every member can publish both, so no author "type" is shown
     SoundsRow       GET /sounds by category, previewed in place
   Look: the mobile app's shelves — pill tag chips, round-avatar people cards with a pill Follow, 9:16 reel cards.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { clsx as cn } from 'clsx'   // plain join: tailwind-merge would read the theme's text sizes (text-footnote …) as colours and drop one
import { Skeleton } from '@/components/ui/skeleton'
import { Icon, fmt } from '../../components/ui.jsx'
import { FollowButton } from '../../components/FollowButton.jsx'
import { SectionTitle, TextAction, FOCUS, FOLLOW_PILL } from '../../components/search/SearchBits.jsx'
import { PersonCard, PersonCardSkeleton } from '../../components/search/PeopleCards.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { api } from '../../api/index.js'
import { KIND, compact } from '../../lib/exploreTiles.js'

/* A shelf between mosaic chunks: its own bordered rounded card from 600 px, a plain band on phones. */
const SECTION = 'py-3 sm:my-2 sm:rounded-card sm:border sm:border-border sm:bg-card sm:p-4'
/* A shelf that scrolls sideways: edge to edge on a phone (the first card lines up with the page padding). */
const RAIL = 'flex gap-3 overflow-x-auto px-4 pb-2 pt-1 [scrollbar-width:thin] sm:px-0'

/* ---------------- Trending now ---------------- */

const SKEL_W = [112, 98, 128, 140, 104, 118, 132, 96]

export function TrendingNow({ t }) {
  const navigate = useNavigate()
  const [tags, setTags] = React.useState(null)
  React.useEffect(() => {
    let alive = true
    api.tags.trending({ scope: 'ALL', limit: 12 }).then(r => { if (alive) setTags(r || []) }).catch(() => { if (alive) setTags([]) })
    return () => { alive = false }
  }, [])
  if (tags && !tags.length) return null
  return (
    <section className={SECTION} aria-labelledby="xs-trend-h" aria-busy={tags === null}>
      <SectionTitle id="xs-trend-h" icon="trending">{t('explore.trending.title')}</SectionTitle>
      <div className="flex min-h-[5.75rem] flex-wrap content-start gap-2 px-4 pt-1 sm:px-0">
        {tags === null
          ? SKEL_W.map((w, i) => <Skeleton key={i} className="h-10 rounded-pill" style={{ width: w }} aria-hidden="true"/>)
          : tags.map((g, i) => (
            <button key={g.tag} type="button" onClick={() => navigate(`/tags/${encodeURIComponent(g.tag)}`)} title={t('explore.trending.uses', { count: fmt(g.usageCount) })}
              className={cn('inline-flex h-10 max-w-full items-center gap-2 rounded-pill bg-muted ps-1.5 pe-4 text-sm font-semibold text-foreground transition-colors hover:bg-accent', FOCUS)}>
              <span aria-hidden="true" className={cn('grid size-7 flex-none place-items-center rounded-full text-xs font-bold tabular-nums', i < 3 ? 'bg-primary text-primary-foreground' : 'bg-accent text-accent-foreground')}>{i + 1}</span>
              <bdi dir="auto" className="truncate">#{g.tag}</bdi>
              <span className="text-xs font-medium tabular-nums text-muted-foreground">{compact(g.usageCount)}</span>
            </button>
          ))}
      </div>
    </section>
  )
}

/* ---------------- People to follow ---------------- */

function usePeople(limit) {
  const [people, setPeople] = React.useState(null)
  React.useEffect(() => {
    let alive = true
    ;(async () => {
      let rows = []
      try { rows = await api.posts.suggestionsDetailed({ limit }) } catch { /* cold graph or older server */ }
      if (!rows?.length) {
        try { rows = (await api.users.whoToFollow({ limit }) || []).map(u => ({ ...u, candidateId: u.id, reason: u.reason || '', _fallback: true })) } catch { rows = [] }
      }
      if (alive) setPeople(rows || [])
    })()
    return () => { alive = false }
  }, [limit])
  return people
}

export function PeopleStrip({ t }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const people = usePeople(10)
  if (people && !people.length) return null
  return (
    <section className={SECTION} aria-labelledby="xs-people-h" aria-busy={people === null}>
      <SectionTitle id="xs-people-h" icon="users" action={<TextAction onClick={() => navigate('/people')}>{t('explore.people.see_all')}</TextAction>}>
        {t('explore.people.title')}
      </SectionTitle>
      <ul className={cn(RAIL, 'min-h-[15.5rem]')} role="list">
        {people === null
          ? Array.from({ length: 6 }, (_, i) => <li key={i} className="w-40 flex-none" aria-hidden="true"><PersonCardSkeleton/></li>)
          : people.map(p => (
            <li key={p.candidateId} className="w-40 flex-none">
              <PersonCard person={p} onOpen={() => navigate(`/u/${p.candidateId}`)}
                reason={p.reason || (p.mutual > 0 ? `${fmt(p.mutual)} mutual` : '')}>
                <FollowButton userId={p.candidateId} meId={user?.id} size="sm" className={FOLLOW_PILL}/>
              </PersonCard>
            </li>
          ))}
      </ul>
    </section>
  )
}

/* ---------------- Popular reels (from the loaded tiles) ---------------- */

export function PopularReels({ tiles, t, onOpen }) {
  const navigate = useNavigate()
  const reels = React.useMemo(
    () => tiles.filter(x => x.kind === KIND.REEL).sort((a, b) => b.score - a.score).slice(0, 10),
    [tiles],
  )
  if (reels.length < 4) return null
  return (
    <section className={SECTION} aria-labelledby="xs-reels-h">
      <SectionTitle id="xs-reels-h" icon="reels" action={<TextAction onClick={() => navigate('/reels')}>{t('explore.reels.see_all')}</TextAction>}>
        {t('explore.reels.title')}
      </SectionTitle>
      <ul className={RAIL} role="list">
        {reels.map(r => (
          <li key={r.key} className="w-32 flex-none sm:w-36">
            <a href={r.href} onClick={e => { if (!(e.metaKey || e.ctrlKey || e.shiftKey || e.button)) { e.preventDefault(); onOpen(r) } }}
              className={cn('relative block aspect-[9/16] overflow-hidden rounded-card bg-sunken text-primary-foreground', FOCUS)}
              style={r.image.dominantColor ? { background: r.image.dominantColor } : undefined}
              aria-label={`${r.author.username ? '@' + r.author.username : r.author.name}, ${compact(r.counts.views)} ${t('explore.stat.views', { n: '' }).trim()}`}>
              {r.image.url && <img className="absolute inset-0 size-full object-cover" src={r.image.url} alt="" loading="lazy" decoding="async"/>}
              <span className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-linear-to-t from-scrim to-transparent" aria-hidden="true"/>
              <span className="pointer-events-none absolute inset-x-2 bottom-2 flex flex-col gap-0.5 text-footnote font-semibold" aria-hidden="true">
                {r.author.username && <bdi dir="ltr" className="truncate">@{r.author.username}</bdi>}
                <span className="inline-flex items-center gap-1 tabular-nums [&_.ico]:size-3"><Icon name="play"/>{compact(r.counts.views)}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

/* ---------------- Questions and research ---------------- */

export function DiscoverCards({ t }) {
  const navigate = useNavigate()
  const [rows, setRows] = React.useState(null)
  React.useEffect(() => {
    let alive = true
    Promise.allSettled([api.research.feed({ size: 6 }), api.qna.list({ size: 6 })]).then(([r, q]) => {
      if (!alive) return
      const res = (r.status === 'fulfilled' ? r.value : []).slice(0, 5).map(x => ({ key: `r${x.id}`, kind: 'research', id: x.id, title: x.title, sub: x.abstract, cover: x.cover, meta: x.irc }))
      const qs = (q.status === 'fulfilled' ? q.value : []).slice(0, 5).map(x => ({ key: `q${x.id}`, kind: 'question', id: x.id, title: x.title, sub: x.body, answers: x.answers }))
      const mixed = []
      for (let i = 0; i < Math.max(res.length, qs.length); i += 1) { if (qs[i]) mixed.push(qs[i]); if (res[i]) mixed.push(res[i]) }
      setRows(mixed)
    })
    return () => { alive = false }
  }, [])
  if (rows && !rows.length) return null
  return (
    <section className={SECTION} aria-labelledby="xs-cards-h" aria-busy={rows === null}>
      <SectionTitle id="xs-cards-h" icon="qna">{t('explore.cards.title')}</SectionTitle>
      <ul className={cn(RAIL, 'min-h-[11.5rem]')} role="list">
        {rows === null
          ? Array.from({ length: 4 }, (_, i) => <li key={i} className="w-64 flex-none" aria-hidden="true"><Skeleton className="h-44 w-full rounded-card"/></li>)
          : rows.map(c => (
            <li key={c.key} className="w-64 flex-none">
              <button type="button" onClick={() => navigate(c.kind === 'research' ? `/research/${c.id}` : `/qna/${c.id}`)}
                className={cn('flex h-full min-h-44 w-full flex-col items-start gap-2 rounded-card border border-border bg-card p-4 text-start transition-colors hover:bg-muted/60', FOCUS)}>
                <span className="inline-flex h-6 items-center gap-1.5 rounded-pill bg-accent px-2.5 text-xs font-semibold text-accent-foreground [&_.ico]:size-3.5">
                  <Icon name={c.kind === 'research' ? 'research' : 'qna'}/>
                  {c.kind === 'research' ? t('explore.cards.research') : t('explore.cards.question')}
                </span>
                <b className={cn('line-clamp-3 text-base font-semibold leading-snug text-foreground', c.kind === 'research' && 'font-serif')} dir="auto">{c.title}</b>
                {c.sub ? <span className="line-clamp-2 text-footnote leading-normal text-muted-foreground" dir="auto">{String(c.sub).slice(0, 140)}</span> : null}
                {c.kind === 'question'
                  ? <span className="mt-auto text-footnote text-muted-foreground">{t('explore.cards.answers', { count: c.answers || 0 })}</span>
                  : c.meta ? <span className="mt-auto font-mono text-xs text-muted-foreground">{c.meta}</span> : null}
              </button>
            </li>
          ))}
      </ul>
    </section>
  )
}

/* ---------------- Trending sounds ---------------- */

export function SoundsRow({ t }) {
  const [sounds, setSounds] = React.useState(null)
  const [playing, setPlaying] = React.useState(null)
  const audio = React.useRef(null)
  React.useEffect(() => {
    let alive = true
    api.sounds.byCategory('NASHEED').then(rows => {
      if (!alive) return
      const seen = new Set()
      setSounds((rows || []).filter(s => { const k = `${s.title}|${s.artist}`; return !seen.has(k) && seen.add(k) }).slice(0, 4))
    }).catch(() => { if (alive) setSounds([]) })
    return () => { alive = false; audio.current?.pause() }
  }, [])
  const toggle = (s) => {
    if (!s.audioUrl) return
    if (!audio.current) audio.current = new Audio()
    const a = audio.current
    if (playing === s.id) { a.pause(); setPlaying(null); return }
    a.src = s.audioUrl; a.play().catch(() => {}); setPlaying(s.id); a.onended = () => setPlaying(null)
  }
  if (sounds && !sounds.length) return null
  return (
    <section className={SECTION} aria-labelledby="xs-sounds-h" aria-busy={sounds === null}>
      <SectionTitle id="xs-sounds-h" icon="music">{t('explore.sound.title')}</SectionTitle>
      <ul className="grid min-h-16 gap-2 px-4 pt-1 sm:px-0 md:grid-cols-2" role="list">
        {sounds === null
          ? Array.from({ length: 2 }, (_, i) => <li key={i} aria-hidden="true"><Skeleton className="h-16 w-full rounded-card"/></li>)
          : sounds.map(s => (
            <li key={s.id} className="flex items-center gap-3 rounded-card border border-border bg-card p-2.5">
              <span className="grid size-11 flex-none place-items-center rounded-md bg-primary bg-cover bg-center text-primary-foreground [&_.ico]:size-5"
                style={s.cover ? { backgroundImage: `url("${s.cover}")` } : undefined}>{!s.cover && <Icon name="music"/>}</span>
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="truncate text-sm font-semibold text-foreground" dir="auto">{s.title}</b>
                <span className="truncate text-footnote text-muted-foreground" dir="auto">{s.artist}</span>
              </span>
              <button type="button" onClick={() => toggle(s)} aria-label={`${playing === s.id ? 'Pause' : 'Play'} ${s.title}`}
                className={cn('grid size-11 flex-none place-items-center rounded-full bg-accent text-accent-foreground hover:bg-accent/70 [&_.ico]:size-5', FOCUS)}>
                <Icon name={playing === s.id ? 'pause' : 'play'}/>
              </button>
            </li>
          ))}
      </ul>
    </section>
  )
}
