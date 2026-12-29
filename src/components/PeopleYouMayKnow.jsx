/* =========================================================
   People You May Know
   ---------------------------------------------------------
   The friend-suggestion engine's front end. One data hook,
   three presentations, because the same suggestion has to
   appear in three places at three sizes:

     <PymkCarousel/>  the card strip — round face, name, reason,
                      a pill Follow and a quiet ✕. Injected into
                      the feed as one square row.
     <PymkRail/>      the right-column list — face, name,
                      reason, pill Follow, quiet ✕.
     <PymkGrid/>      the /people page — the same cards, wrapped
                      instead of scrolled.

   What the engine gives us that a plain "who to follow" list
   cannot, and what the UI therefore owes it:

   · `reason` is the top ≤3 contributing signals, already
     joined ("4 mutual follows · in your contacts · same
     institution"). It is the single most important line on the
     card — a suggestion without a why reads as spam — so it is
     never truncated away in favour of the handle.
   · Dismiss is PERMANENT negative feedback (it writes a
     dismissal row and excludes the person from every future
     recompute), not a "hide for now". So the card removes
     itself optimistically, and an undo is offered for the one
     tap that matters, rather than a confirm dialog on a
     lightweight action.
   · Following someone does NOT remove them client-side. The
     server drops them on the next recompute (already-followed
     filter), and yanking the card out from under the tap that
     just followed loses the person before the user can look at
     them. The button flips to Following instead.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from './nibras/kit.jsx'
import { Icon, Avatar, Verify, fmt, showToast } from './ui.jsx'
import { pymkDue, markPymkShown } from '../lib/pymkTimer.js'
import { api } from '../api/index.js'

/* ---------------------------------------------------------
   Data
   --------------------------------------------------------- */

/**
 * Load "people you may know", newest computation first.
 *
 * The detailed endpoint is canonical (hydrated identity + reason). It can be
 * legitimately EMPTY — a cold graph with no contacts, no DMs and no groups
 * produces nothing above the engine's 2.0 threshold — so this falls back to
 * the who-to-follow surface, which is exactly what that surface exists for.
 * The fallback rows carry no `reason`, and the card says so honestly
 * ("Popular on IKA") rather than inventing a mutual count.
 */
function usePeopleSuggestions({ limit = 12, enabled = true } = {}) {
  const [people, setPeople] = React.useState(null)   // null = loading
  const [error, setError] = React.useState(false)

  const load = React.useCallback(() => {
    // `enabled: false` is the timed-out in-feed strip. It must not fetch —
    // the whole point of the cooldown is that a feed which isn't going to show
    // suggestions doesn't pay for them either.
    if (!enabled) { setPeople([]); return undefined }
    let alive = true
    api.posts.suggestionsDetailed({ limit })
      .then(async rows => {
        if (!alive) return
        if (rows.length) { setPeople(rows); return }
        // Cold graph → the popular/verified fallback, mapped to the same shape.
        const fallback = await api.users.whoToFollow({ limit }).catch(() => [])
        if (!alive) return
        setPeople((fallback || []).map(u => ({
          ...u,
          candidateId: u.id,
          reason: u.reason || '',
          reasons: u.reason ? [u.reason] : [],
          score: 0,
          _fallback: true,
        })))
      })
      .catch(() => { if (alive) { setError(true); setPeople([]) } })
    return () => { alive = false }
  }, [limit, enabled])

  React.useEffect(() => load(), [load])

  /* Follow / unfollow. The row is NOT removed on follow (see the header): the
     server's already-followed filter drops it on the next recompute. */
  const toggleFollow = React.useCallback((id) => {
    let next = null
    setPeople(ps => (ps || []).map(p => {
      if (p.candidateId !== id) return p
      next = !p.isFollowing
      return { ...p, isFollowing: next, _busy: true }
    }))
    if (next === null) return
    const req = next ? api.users.follow(id) : api.users.unfollow(id)
    req
      .catch(() => {
        setPeople(ps => (ps || []).map(p => p.candidateId === id ? { ...p, isFollowing: !next } : p))
        showToast('Could not update following')
      })
      .finally(() => setPeople(ps => (ps || []).map(p => p.candidateId === id ? { ...p, _busy: false } : p)))
  }, [])

  /* Dismiss — permanent. Optimistic removal with an undo that re-inserts the
     row AT ITS ORIGINAL INDEX; appending would silently re-rank the list and
     make the undo look like it did something else. There is no un-dismiss
     endpoint, so undo restores the card locally and a recompute would need to
     re-derive it — which is honest, because the dismissal row is already
     written. Hence the toast wording: it says it is undone here, not there. */
  const dismiss = React.useCallback((id) => {
    let removed = null
    let at = -1
    setPeople(ps => {
      const list = ps || []
      at = list.findIndex(p => p.candidateId === id)
      removed = at >= 0 ? list[at] : null
      return list.filter(p => p.candidateId !== id)
    })
    api.posts.dismissSuggestion(id).catch(() => {
      // Put it back — the dismissal never landed, so the card is still true.
      if (removed) setPeople(ps => { const l = [...(ps || [])]; l.splice(Math.max(0, at), 0, removed); return l })
    })
  }, [])

  return { people, error, loading: people === null, toggleFollow, dismiss, reload: load }
}

/* ---------------------------------------------------------
   Pieces
   --------------------------------------------------------- */

/** The why-line. Falls back to something true rather than to nothing: a card
 *  with a blank second line reads as a rendering bug. */
function ReasonLine({ person, className, short = false }) {
  const full = person.reason
    || (person.mutual > 0 ? `${fmt(person.mutual)} mutual ${person.mutual === 1 ? 'connection' : 'connections'}` : '')
    || (person._fallback ? 'Popular on Nibras' : `@${person.handle}`)
  /* `short` (the narrow rail): the strongest signal only — the engine joins them with " · ", best first. The whole
     sentence stays in the tooltip and on the cards. */
  const text = short ? full.split(' · ')[0] : full
  /* the handle fallback is a Latin run inside possibly RTL UI — isolate it (UI-W-005) */
  return <span className={cn('text-footnote leading-snug text-muted-foreground', className)} title={full} dir={text.startsWith('@') ? 'ltr' : undefined}>{text}</span>
}

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

function NameLink({ person, onOpen, className }) {
  return (
    <button type="button" onClick={onOpen} className={cn('flex max-w-full min-w-0 cursor-pointer items-center gap-1 rounded-sm text-callout font-semibold text-foreground hover:underline', FOCUS, className)}>
      <b className="truncate font-semibold" dir="auto">{person.full}</b>
      {person.verified && <Verify/>}
    </button>
  )
}

function FollowButton({ person, onFollow, className }) {
  return (
    <Button type="button" size="sm" variant={person.isFollowing ? 'secondary' : 'default'} disabled={person._busy}
      aria-pressed={!!person.isFollowing} className={className} onClick={() => onFollow(person.candidateId)}>
      {person.isFollowing ? 'Following' : 'Follow'}
    </Button>
  )
}

/** The quiet dismiss: a small round ✕. It is a permanent "not this person" — see the header. */
function DismissButton({ person, onDismiss, className }) {
  return (
    <button type="button" aria-label={`Remove ${person.full} from suggestions`} title="Remove"
      onClick={(e) => { e.stopPropagation(); onDismiss(person.candidateId) }}
      className={cn('grid flex-none cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground', FOCUS, className)}>
      <Icon name="close" className="xs"/>
    </button>
  )
}

/** One suggestion card: a round face, the name, the why, a pill Follow and the quiet dismiss in the corner.
 *  Cards live OUTSIDE the square feed rows' rule, so they keep their radius. */
function PymkCard({ person, onFollow, onDismiss, navigate, className }) {
  const open = () => navigate(`/u/${person.candidateId}`)
  return (
    /* a div, not an <article>: J/K steps through the feed's articles, and a suggestion is not a post */
    <div className={cn('relative flex min-w-0 flex-col items-center rounded-card border border-border bg-card px-3 pt-5 pb-3 text-center', className)}>
      <DismissButton person={person} onDismiss={onDismiss} className="absolute end-0 top-0 size-11 sm:end-1 sm:top-1 sm:size-8"/>
      <button type="button" onClick={open} aria-label={`View ${person.full}'s profile`} className={cn('cursor-pointer rounded-full', FOCUS)}>
        <Avatar initials={person.initials} color={person.avc} size={72} src={person.profileImage}/>
      </button>
      <NameLink person={person} onOpen={open} className="mt-2.5 justify-center"/>
      <ReasonLine person={person} className="mt-0.5 line-clamp-2 min-h-[2.6em]"/>
      <FollowButton person={person} onFollow={onFollow} className="mt-3 h-11 w-full sm:h-9"/>
    </div>
  )
}

/* ---------------------------------------------------------
   Surfaces
   --------------------------------------------------------- */

/** The feed's horizontal card strip. Renders NOTHING while loading and
 *  nothing when empty — it is an interruption in a timeline, and an empty
 *  interruption is worse than no interruption.
 *
 *  It is also ON A CLOCK (lib/pymkTimer.js): at most one appearance per
 *  cooldown, so the feed is mostly just the feed. Pass `timed={false}` for a
 *  surface where the strip is the point rather than an interruption.
 *
 *  `after` is drawn under the strip only when the strip itself is drawn — the feed passes its seam bar, so a strip
 *  that is not due leaves no doubled seam behind. */
export function PymkCarousel({ limit = 12, title = 'People you may know', onSeeAll, timed = true, after = null }) {
  const navigate = useNavigate()
  /* Decided ONCE, at mount, and frozen for this mount's lifetime — re-reading
     the clock on every render could make the strip vanish under the reader's
     thumb the moment the window closed. */
  const [due] = React.useState(() => (timed ? pymkDue() : true))
  const [hidden, setHidden] = React.useState(false)
  const { people, loading, toggleFollow, dismiss } = usePeopleSuggestions({ limit, enabled: due })
  const stripRef = React.useRef(null)

  const scrollBy = (dir) => {
    const el = stripRef.current
    if (!el) return
    const rtl = getComputedStyle(el).direction === 'rtl'
    el.scrollBy({ left: (rtl ? -dir : dir) * Math.max(240, el.clientWidth * 0.8), behavior: 'smooth' })
  }

  const shown = due && !hidden && !loading && !!people?.length

  /* The clock starts when the strip is REALLY on screen — not when the feed
     decided to try. A page where the engine returned nobody must not burn the
     window, or an empty moment would cost hours of suggestions. */
  React.useEffect(() => { if (shown && timed) markPymkShown() }, [shown, timed])

  const hideForNow = () => {
    setHidden(true)
    if (timed) markPymkShown()      // "not now" and "seen it" are the same state
  }

  /* UI-W-004: when the strip IS due, hold its loaded height while the suggestions load — inserting a tall section
     into the feed afterwards shifted every post below it (CLS up to 0.19 on large screens). Still renders nothing
     when not due or hidden. */
  if (due && !hidden && loading) return <><section className="nb min-h-[19.5rem] bg-background" aria-busy="true" aria-label={title}/>{after}</>
  if (!shown) return null
  const NAV = cn('hidden size-9 flex-none cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground [@media(hover:hover)]:grid', FOCUS)
  return (
    <>
      <section className="nb min-h-[19.5rem] bg-background py-3" aria-label={title}>
        <header className="flex items-center gap-1 ps-4 pe-2 pb-2">
          <h3 className="min-w-0 flex-1 truncate text-base font-semibold text-foreground">{title}</h3>
          <button type="button" className={NAV} aria-label="Scroll back" onClick={() => scrollBy(-1)}><Icon name="chevleft" className="sm rtl:-scale-x-100"/></button>
          <button type="button" className={NAV} aria-label="Scroll forward" onClick={() => scrollBy(1)}><Icon name="chevright" className="sm rtl:-scale-x-100"/></button>
          <button type="button" className={cn('h-11 cursor-pointer rounded-pill px-3 text-sm font-semibold text-link hover:bg-muted sm:h-9', FOCUS)} onClick={onSeeAll || (() => navigate('/people'))}>See all</button>
          {timed && (
            <button type="button" aria-label="Hide suggestions for now" title="Hide for now" onClick={hideForNow}
              className={cn('grid size-11 flex-none cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground sm:size-9', FOCUS)}>
              <Icon name="close" className="xs"/>
            </button>
          )}
        </header>
        <div ref={stripRef} className="flex snap-x gap-2.5 overflow-x-auto scroll-px-4 px-4 pb-1 [scrollbar-width:none]">
          {people.map(p => (
            <PymkCard key={p.candidateId} person={p} onFollow={toggleFollow} onDismiss={dismiss} navigate={navigate} className="w-40 flex-none snap-start"/>
          ))}
        </div>
      </section>
      {after}
    </>
  )
}

/** A right-rail card: round (cards outside the feed keep their radius), a plain title, then its rows. */
export function RailCard({ title, action, className, children, ...rest }) {
  return (
    <section className={cn('nb rounded-card border border-border bg-card p-4', className)} {...rest}>
      <div className="mb-2 flex min-h-8 items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-base font-semibold text-card-foreground">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Placeholder for a right-rail card while its data loads: same card chrome and
 *  heading, skeleton rows, and the loaded card's height reserved so nothing below it
 *  moves when the data arrives (UI-W-004). `icon` is accepted for older call sites and not drawn. */
export function RailSkeleton({ title, minHeight, rows = 4, avatar = false }) {
  return (
    <RailCard title={title} style={{ minHeight }} aria-busy="true">
      <div className="flex flex-col gap-4 pt-1" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            {avatar && <Skeleton className="size-11 flex-none rounded-full"/>}
            <div className="flex min-w-0 flex-1 flex-col gap-2"><Skeleton className="h-3.5 w-3/5"/><Skeleton className="h-3 w-4/5"/></div>
          </div>
        ))}
      </div>
    </RailCard>
  )
}

/** The right-column list. Compact rows — the reason still gets its own line,
 *  because it is the whole difference between this and a random user list. */
export function PymkRail({ limit = 5, title = 'People you may know' }) {
  const navigate = useNavigate()
  const { people, loading, toggleFollow, dismiss } = usePeopleSuggestions({ limit })
  /* UI-W-004: reserve the card's loaded height while suggestions load — rendering
     nothing and then a tall card pushed every rail card below it down (CLS). */
  if (loading) return <RailSkeleton title={title} minHeight={limit * 68 + 100} rows={limit} avatar/>
  if (!people?.length) return null
  return (
    <RailCard title={title}>
      <ul className="flex flex-col">
        {people.map(p => {
          const open = () => navigate(`/u/${p.candidateId}`)
          return (
            <li key={p.candidateId} className="flex items-center gap-2.5 py-2">
              <button type="button" tabIndex={-1} aria-hidden="true" onClick={open} className="flex-none cursor-pointer rounded-full">
                <Avatar initials={p.initials} color={p.avc} size={40} src={p.profileImage}/>
              </button>
              <div className="flex min-w-0 flex-1 flex-col items-start">
                <NameLink person={p} onOpen={open}/>
                <ReasonLine person={p} short className="max-w-full truncate"/>
              </div>
              <FollowButton person={p} onFollow={toggleFollow} className="h-8 flex-none px-3 text-footnote"/>
              <DismissButton person={p} onDismiss={dismiss} className="-me-2.5 -ms-1.5 size-8"/>
            </li>
          )
        })}
      </ul>
      <Button type="button" variant="secondary" className="mt-2 w-full" onClick={() => navigate('/people')}>See all</Button>
    </RailCard>
  )
}

/** The /people page grid — same cards, wrapped. Unlike the carousel this one
 *  DOES render its empty and loading states: it is the whole page, and a blank
 *  screen would leave the reader wondering whether it broke. */
export function PymkGrid({ limit = 40 }) {
  const navigate = useNavigate()
  const { people, loading, error, toggleFollow, dismiss, reload } = usePeopleSuggestions({ limit })
  const GRID = 'nb grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3'

  if (loading) return <div className={GRID} aria-busy="true">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-56 rounded-card"/>)}</div>
  if (error) {
    return (
      <p className="nb text-sm text-muted-foreground">Couldn’t load suggestions.{' '}
        <button type="button" className={cn('cursor-pointer rounded-sm font-semibold text-link hover:underline', FOCUS)} onClick={reload}>Try again</button>
      </p>
    )
  }
  if (!people.length) {
    return (
      <div className="nb">
        <EmptyState icon="users" title="No suggestions yet"
          text="Follow a few people, join a group, or sync your contacts — suggestions are built from the connections you already have."/>
      </div>
    )
  }
  return (
    <div className={GRID}>
      {people.map(p => (
        <PymkCard key={p.candidateId} person={p} onFollow={toggleFollow} onDismiss={dismiss} navigate={navigate}/>
      ))}
    </div>
  )
}

export default PymkCarousel
