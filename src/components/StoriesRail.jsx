/* =========================================================
   StoriesRail — the Facebook-style story tiles
   ---------------------------------------------------------
   Replaces the small circular-avatar rail. The card form is
   not decoration: a circle can only show a face, while a tile
   shows the STORY — which is the thing being offered — with
   the face as an authorship mark in the corner. That is the
   whole reason Facebook's rail looks like this.

   The anatomy, and why each part is where it is:

     · "Create story" is the first tile and is shaped like the
       others (same 9:16 plate) rather than a bare +, so the
       rail reads as one row of cards. Its top is your own
       photo; the white foot carries the blue + and the label.
     · Every other tile is the story's own cover, full-bleed,
       with a bottom scrim so white text survives a light
       image. No scrim = unreadable names on pale covers, which
       is the single most common failure of this pattern.
     · The author ring sits top-left, lit in Sky while unseen.
       It is an ordinary avatar, not a cropped cover, so you can
       tell WHO posted without reading. "Unseen" means two
       different things depending on whose story it is — see
       lib/storySeen.js — and both resolve to the same ring:
         someone else's  you haven't opened it yet
         your own        nobody has viewed it yet
     · A count pill appears only above 1 — "1" on a single
       story is noise.

   Horizontal scroll with real arrow buttons from 600px (always
   visible, keyboard reachable); they hide themselves at the
   ends. Phones swipe. While the first tray read is in flight the
   row shows skeleton cards after "Create story".

   Look: the app's rail (mobile features/stories/components/
   StoryRail.tsx) — 9:16 cards, steel ring unseen / stone ring
   seen. Tailwind on theme classes; `fbst`, `fbst-add`, `is-unseen`
   and `is-close` stay on the cards as hooks for tests and for the
   upload ring (styles/create.css).
   ========================================================= */
import { StoryRingProgress } from './create/jobUi.jsx'
import React from 'react'
import { Icon, Avatar, showToast } from './ui.jsx'
import { ModerationBadge, useHeldWatch } from './Moderation.jsx'
import { moderationState, isHeld, MODERATION_COPY } from '../lib/moderation.js'
import { clsx as cn } from 'clsx'   // plain join: tailwind-merge would read the theme's text sizes as colours
import { Skeleton } from '@/components/ui/skeleton'
import { useMyStoryViews, loadTray } from '../lib/storyTray.js'
import { isStoryUnseen, isMyStoryUnseen, markMyStorySeen } from '../lib/storySeen.js'
import { ringUnseen } from '../lib/storyItems.js'
import { buildQueue } from '../lib/storyPlayback.js'
import { cachedPlayback } from '../lib/storyData.js'
import { framePlayable } from './story/storyGate.js'
import { api, assetUrl } from '../api/index.js'

/** A card's cover must never be the picture of a frame that is not approved. The tray takes the cover from the author's
 *  first unseen frame whatever its state (lib/storyTray.js), so it is checked here against the playback it was read from:
 *  a cover that belongs to a blocked frame is swapped for the first approved frame's picture, or dropped (the card then
 *  wears the author's plate). */
const framePicture = (f) => f?.posterUrl || (f?.type === 'IMAGE' ? f.mediaUrl : null)
function approvedCover(row) {
  if (!row?.cover) return row?.cover || null
  const frames = cachedPlayback(row.authorId)?.items
  if (!frames?.length) return row.cover
  if (!frames.some(f => !framePlayable(f, false) && framePicture(f) === row.cover)) return row.cover
  return framePicture(frames.find(f => framePlayable(f, false) && framePicture(f))) || null
}

/** Scroll-position state for the arrow affordances. */
function useRailScroll() {
  const ref = React.useRef(null)
  const [edges, setEdges] = React.useState({ start: true, end: true })

  const measure = React.useCallback(() => {
    const el = ref.current
    if (!el) return
    // `scrollLeft` is NEGATIVE in RTL on every engine that matters, so the
    // magnitude is what tells us how far we are from the start.
    const x = Math.abs(el.scrollLeft)
    const max = el.scrollWidth - el.clientWidth
    setEdges({ start: x <= 2, end: x >= max - 2 })
  }, [])

  React.useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    return () => { el.removeEventListener('scroll', measure); ro?.disconnect() }
  }, [measure])

  const by = (dir) => {
    const el = ref.current
    if (!el) return
    const rtl = getComputedStyle(el).direction === 'rtl'
    el.scrollBy({ left: (rtl ? -dir : dir) * Math.max(240, el.clientWidth * 0.85), behavior: 'smooth' })
  }

  return { ref, edges, by, measure }
}

/** One story tile. `cover` may be null — the tile then wears a derived plate
 *  rather than an empty grey box, because a story with a text-only frame is
 *  ordinary and must still look deliberate.
 *
 *  `held` is 'checking' | 'review' and can only ever be YOUR OWN tile: the
 *  server's canView drops a non-approved story for every other viewer, so a
 *  friend's held frame never reaches this rail at all. There is nothing to
 *  guess and nothing to hide — a marker here always means "mine, not out yet". */
const TILE = 'fbst group/tile relative aspect-[9/16] w-[6.625rem] flex-none snap-start overflow-hidden rounded-card border border-border bg-sunken text-start outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-[7.5rem]'
const COVER = 'absolute bg-cover bg-center transition-transform duration-300 motion-reduce:transition-none'
const PLATE = 'absolute inset-0 grid place-items-center font-serif text-3xl font-semibold text-overlay-foreground'

function StoryTile({ cover, ring, label, sub, unseen = true, count = 0, held = null, closeFriends = false, onOpen }) {
  const note = held ? MODERATION_COPY[held].note : null
  return (
    <button type="button" className={cn(TILE, unseen && 'is-unseen', closeFriends && 'is-close')} onClick={(e) => onOpen(e.currentTarget)}
      title={note || undefined}
      aria-label={sub ? `${label} — ${sub}` : label}>
      <span className={cn(COVER, 'inset-0 group-hover/tile:scale-105 motion-reduce:group-hover/tile:scale-100')} style={cover ? { backgroundImage: `url("${cover}")` } : undefined}>
        {!cover && <span className={PLATE} style={{ background: ring.avc }} aria-hidden="true">{ring.initials}</span>}
      </span>
      {/* The scrim is load-bearing: white text over an unknown photo is illegible without it. */}
      <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] bg-linear-to-b from-transparent to-scrim" aria-hidden="true"/>
      {/* The veil is the "not published yet" plate every held surface wears. Its chip is lifted clear of the name
          (two lines at the bottom of the card), which is this card's own chrome — hence the one inline offset. */}
      {held && (
        <span className="mod-veil" style={{ padding: '10px 8px 42px' }}>
          <ModerationBadge state={held}/>
        </span>
      )}
      {/* The ring, the count and the name sit ABOVE the veil (z-index 2), so a held card's name is not greyed by it. */}
      {/* Author mark: steel while unseen, stone once seen; close friends are green, as in the app. */}
      <span className={cn('fbst-ring absolute start-2 top-2 z-[3] grid place-items-center rounded-full p-0.5', !unseen ? 'bg-story-ring-seen' : closeFriends ? 'bg-success' : 'bg-story-ring')}>
        <Avatar initials={ring.initials} color={ring.avc} size={34} src={ring.profileImage}/>
      </span>
      {count > 1 && <span className="absolute end-2 top-2.5 z-[3] grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-full bg-scrim px-1.5 text-micro font-bold tabular-nums text-overlay-foreground" aria-hidden="true">{count}</span>}
      <span className="absolute inset-x-2 bottom-2 z-[3] line-clamp-2 text-footnote font-semibold leading-tight text-overlay-foreground" dir="auto">{label}</span>
    </button>
  )
}

function RailArrow({ dir, off, label, onClick }) {
  return (
    <button type="button" aria-label={label} title={label} tabIndex={off ? -1 : 0} onClick={onClick}
      className={cn('absolute top-1/2 z-[2] hidden size-10 -translate-y-1/2 place-items-center rounded-full border border-border bg-card text-foreground shadow-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:grid [&_.ico]:size-4',
        dir < 0 ? 'start-1.5' : 'end-1.5', off && 'invisible')}>
      <span className="grid place-items-center rtl:-scale-x-100"><Icon name={dir < 0 ? 'chevleft' : 'chevright'} className="sm"/></span>
    </button>
  )
}

/**
 * @param me          the signed-in user (view shape)
 * @param myStories   raw story rows for `me` (from /stories/by-author/{me})
 * @param tray        rows from useStoryTray — one per author with a live story
 * @param onCreate    open the story composer
 * @param onOpen      (authorId, author) → open the viewer
 * @param openFor     the authorId whose viewer is currently open, or null.
 *                    The rail watches this go back to null: that transition is
 *                    "the reader is done looking", which is when a ring is
 *                    acknowledged for real and the view count is re-probed.
 */
export function StoriesRail({ me, myStories = [], tray = [], onCreate, onOpen, openFor = null }) {
  const { ref, edges, by, measure } = useRailScroll()

  /* Skeleton cards until the tray has answered once. This rides the page's own read: loadTray coalesces callers onto
     the one request in flight (or the cached answer), so asking here adds no request. Fail-open like the tray itself. */
  const [trayReady, setTrayReady] = React.useState(false)
  React.useEffect(() => {
    if (!me?.id) { setTrayReady(true); return undefined }
    let alive = true
    loadTray(me.id).catch(() => null).then(() => { if (alive) setTrayReady(true) })
    return () => { alive = false }
  }, [me?.id])
  const loadingTray = !trayReady && !(tray || []).length

  /* The newest of my own frames that actually carries media — the same rule
     the tray uses for everyone else, so my tile and theirs are built alike. */
  const myCover = React.useMemo(() => {
    const s = (myStories || []).find(x => (x.thumbnailUrl || x.mediaUrl) && moderationState(x) !== 'removed')   // a refused frame is never the cover
    return s ? assetUrl(s.thumbnailUrl || s.mediaUrl) : null
  }, [myStories])

  const hasMine = (myStories || []).length > 0
  const myNewestAt = React.useMemo(
    () => (myStories || []).reduce((max, s) => Math.max(max, s?.createdAt ? new Date(s.createdAt).getTime() : 0), 0),
    [myStories],
  )

  /* Is anything of mine still being checked?
     My own frames come back from /stories/by-author/{me} while they are held —
     the server's canView carves the author out — and the response is the raw
     Cassandra entity, so `moderationStatus` ("PENDING" | "IN_REVIEW" | null)
     rides along. Stories are the ONE surface on this wire that can tell
     "checking" from "a moderator now owns it", so the chip says which: an
     escalation wins over a plain check, because it is the one worth reading.
     A tile stands for the whole stack, so any held frame marks it. */
  const myHeld = React.useMemo(() => {
    const states = (myStories || []).map(moderationState)
    if (states.includes('review')) return 'review'
    return states.includes('checking') ? 'checking' : null
  }, [myStories])

  /* Nothing pushes when a hold clears: there is no moderation event on any
     stream, and the tray SSE only ever carries removals and poll votes. So a
     held tile re-reads itself on the back-off in lib/moderation.js (STORY
     ceiling 15s, past which the backend fails OPEN and publishes anyway).
     The re-check is a single by-author read; only when the hold has actually
     gone do we fire the app's existing "my stories changed" signal, so the
     page that owns the rows reloads them authoritatively. Polling THROUGH that
     event instead would re-run the whole tray fan-out on every tick. */
  /* Identity of the held SET, not its state: a second story held while the
     first is still 'checking' leaves the state string unchanged, and the new
     frame would silently join a back-off chain that may already have run out
     to its ceiling (the §6 "watching a SET needs a key" trap). */
  const myHeldIds = React.useMemo(
    () => (myStories || []).filter(isHeld).map(s => s.id ?? s.storyId).join(','),
    [myStories],
  )
  useHeldWatch(!!myHeld, 'STORY', async () => {
    if (!me.id) return
    const rows = await api.stories.byAuthor(me.id)
    if (!(rows || []).some(isHeld)) {
      window.dispatchEvent(new CustomEvent('ika:story-created'))
      /* The one moment the client can announce — the platform never pushes a
         verdict, and the bell only rings for content a human actually sat on. */
      showToast('Your story is live for everyone now.')
    }
  }, myHeldIds)

  /* Every ring re-reads its local record when this bumps: opening a story,
     closing the viewer, a fresh view count landing. */
  const [seenEpoch, setSeenEpoch] = React.useState(0)

  /* How many people have seen MY story. `null` while unknown — the ring only
     claims "nobody has seen this" once the viewer log has actually answered.
     Re-probed when the viewer closes (`viewerClosed`) and on a slow beat, since
     a NEW view is what relights the ring. */
  const [viewerClosed, setViewerClosed] = React.useState(0)
  const { views: myViews } = useMyStoryViews(myStories, viewerClosed)

  /* The viewer closing is the moment "I have seen who saw it" becomes true, so
     the acknowledgement is written on CLOSE with the count as of then — the
     open-time write is only there to darken the ring under the tap. */
  const wasOpen = React.useRef(false)
  const myOpenedRef = React.useRef(false)
  const openerEl = React.useRef(null)          // the tile that opened the viewer — focus goes back to it on close
  React.useEffect(() => {
    const isOpen = !!openFor
    if (wasOpen.current && !isOpen) {
      if (myOpenedRef.current) { markMyStorySeen(myNewestAt, myViews); myOpenedRef.current = false }
      setViewerClosed(n => n + 1)     // re-probe: a view may have landed while it was open
      setSeenEpoch(n => n + 1)        // re-read every ring's record
      /* Back to the tile that opened it — Safari does not focus a button on click, so the viewer cannot rely on
         document.activeElement having been the tile. The node survives the re-sort (rows are keyed by author). */
      const el = openerEl.current
      requestAnimationFrame(() => { if (el?.isConnected) { try { el.focus({ preventScroll: true }) } catch { /* noop */ } } })
    }
    wasOpen.current = isOpen
  }, [openFor, myNewestAt, myViews])

  /* Lit while there is something about my own story I haven't looked at:
     a frame I just posted, or views that arrived since I last checked.
     Memoised rather than read inline because the record lives in localStorage —
     `seenEpoch` is what says "read it again". */
  const myUnseen = React.useMemo(
    () => hasMine && isMyStoryUnseen(myNewestAt, myViews),
    [hasMine, myNewestAt, myViews, seenEpoch],   // eslint-disable-line react-hooks/exhaustive-deps
  )

  /* Friends' rows, with the ordering the reader actually wants: anything you
     have not opened first (newest first), everything already watched sunk to
     the end. Seen stories are still reachable — they are just no longer in the
     way of the ones that are new. */
  const rows = React.useMemo(() => {
    /* The server's word (when the tray contract answered) AND this device's frame-level record must both say "unseen":
       a story watched here lights nothing while the seen request is in flight, a story watched on another device
       is dark here, and a NEWER frame relights the ring either way (the local stamp is a timestamp, not a boolean). */
    const list = (tray || []).map(t => ({ ...t, cover: approvedCover(t), unseen: ringUnseen(t, isStoryUnseen(t.authorId, t.at)) }))
    return list.sort((a, b) => (a.unseen === b.unseen ? b.at - a.at : (a.unseen ? -1 : 1)))
  }, [tray, seenEpoch])   // eslint-disable-line react-hooks/exhaustive-deps -- seenEpoch is the re-read trigger

  /* The ring is NOT darkened on open any more: the player marks frames seen as they actually play (Instagram behaviour —
     leave halfway and the ring stays lit, the next open resumes at the first frame you have not seen). The rail re-reads
     every ring when the viewer closes (see `openFor` above). The player gets the WHOLE ordered queue so playback
     continues person to person. */
  const open = (authorId, author, el) => {
    openerEl.current = el || null
    const { queue, start } = buildQueue({ me, hasMine, rows, startAuthorId: authorId })
    onOpen(authorId, author, { queue, start })
  }
  const openMine = (el) => {
    openerEl.current = el || null
    myOpenedRef.current = true
    markMyStorySeen(myNewestAt, myViews)   // darken now; corrected on close
    setSeenEpoch(n => n + 1)
    const { queue, start } = buildQueue({ me, hasMine: true, rows, startAuthorId: me.id })
    onOpen(me.id, me, { queue, start })
  }

  /* the arrows depend on how many cards there are, not only on the box size */
  React.useEffect(() => { measure() }, [measure, rows.length, hasMine, loadingTray])

  const myFace = myCover || me.profileImage
  return (
    <section className="relative bg-background py-3" aria-label="Stories" aria-busy={loadingTray || undefined}>
      <RailArrow dir={-1} off={edges.start} label="Scroll back" onClick={() => by(-1)}/>

      <div ref={ref} className="flex snap-x snap-proximity scroll-px-4 gap-2 overflow-x-auto overflow-y-hidden px-4 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {/* Create — the composer, shaped like a story so the row reads as one
            set. Your own photo fills the plate; the foot carries the action. */}
        <button type="button" className={cn(TILE, 'fbst-add')} onClick={onCreate} aria-label="Create a story">
          <span className={cn(COVER, 'inset-x-0 bottom-14 top-0')} style={myFace ? { backgroundImage: `url("${myFace}")` } : undefined}>
            {!myFace && <span className={PLATE} style={{ background: me.avc }} aria-hidden="true">{me.initials}</span>}
          </span>
          <StoryRingProgress/>
          <span className="absolute inset-x-0 bottom-0 flex h-14 flex-col items-center justify-end bg-card px-1.5 pb-2.5">
            <span className="absolute inset-x-0 -top-[1.0625rem] flex justify-center" aria-hidden="true">
              <span className="grid size-[2.125rem] place-items-center rounded-full border-[3px] border-card bg-primary text-primary-foreground transition-transform group-hover/tile:scale-105 motion-reduce:transition-none [&_.ico]:size-4"><Icon name="plus"/></span>
            </span>
            <b className="max-w-full truncate text-footnote font-semibold leading-tight text-card-foreground">Create story</b>
          </span>
        </button>

        {/* Mine, when I have one — so tapping my own ring opens my viewer
            instead of the composer. Here the lit ring means "nobody has viewed
            this yet", so it goes quiet the moment the first person watches.
            While a frame is held the subtitle answers the question the chip
            raises — who can see this — instead of a view count that is
            trivially zero because nobody else has the row yet. */}
        {hasMine && (
          <StoryTile
            cover={myCover}
            ring={me}
            label="Your story"
            sub={myHeld ? 'Only you can see it until it clears'
              : myViews === 0 ? 'No views yet' : myViews > 0 ? `${myViews} ${myViews === 1 ? 'view' : 'views'}` : undefined}
            count={myStories.length}
            unseen={myUnseen}
            held={myHeld}
            onOpen={openMine}
          />
        )}

        {rows.map(t => (
          <StoryTile
            key={t.authorId}
            cover={t.cover}
            ring={t.author}
            label={t.author.full || `@${t.author.handle}`}
            sub={t.time}
            count={t.count}
            unseen={t.unseen}
            closeFriends={!!t.closeFriends}
            onOpen={(el) => open(t.authorId, t.author, el)}
          />
        ))}

        {loadingTray && [0, 1, 2, 3].map(i => (
          <Skeleton key={i} aria-hidden="true" className="aspect-[9/16] w-[6.625rem] flex-none rounded-card bg-skeleton sm:w-[7.5rem]"/>
        ))}
      </div>

      <RailArrow dir={1} off={edges.end} label="Scroll forward" onClick={() => by(1)}/>
    </section>
  )
}

export default StoriesRail
