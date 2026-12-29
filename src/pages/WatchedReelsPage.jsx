/* =========================================================
   Watched reels — /reels/watched
   Per-user reel watch history (REELS_API §12.2-12.4): list,
   remove one entry, clear all. Newest first, paginated.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Page, PageHeader, Pills, EmptyState } from '@/components/nibras/kit'
import { Icon, showToast } from '../components/ui.jsx'
import { BackButton } from './FollowRequestsPage.jsx'
import { uiConfirm } from '../components/Dialog.jsx'
import { api } from '../api/index.js'

const fmtDur = (s) => (s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : null)

/* Date filter: the list is newest first, so a range is a cut-off time. `since(now)` → ms, or 0 for everything. */
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
const DAY = 86400000
const RANGES = [
  { value: 'ALL', label: 'All', since: () => 0 },
  { value: 'TODAY', label: 'Today', since: (now) => startOfDay(now) },
  { value: 'YESTERDAY', label: 'Yesterday', since: (now) => startOfDay(now) - DAY, until: (now) => startOfDay(now) },
  { value: 'WEEK', label: 'Last 7 days', since: (now) => startOfDay(now) - 6 * DAY },
  { value: 'MONTH', label: 'Last 30 days', since: (now) => startOfDay(now) - 29 * DAY },
]
/** Day heading for a watch time: Today, Yesterday, or the date. */
function dayLabel(t, now) {
  if (!t) return 'Earlier'
  const d0 = startOfDay(t), n0 = startOfDay(now)
  if (d0 === n0) return 'Today'
  if (d0 === n0 - DAY) return 'Yesterday'
  return new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: new Date(t).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' })
}

/* The thumbnail is a frame of the reel itself: the server's poster when it has one, otherwise the video file paused a
   moment in (`#t=` makes the browser paint that frame without playing). */
function Thumb({ w }) {
  const [broken, setBroken] = React.useState(false)
  if (!broken && w.thumb) return <img src={w.thumb} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className="size-full object-cover"/>
  if (!broken && w.mediaUrl) return <video src={w.mediaUrl + '#t=0.5'} muted preload="metadata" playsInline disablePictureInPicture tabIndex={-1} onError={() => setBroken(true)} className="pointer-events-none size-full object-cover"/>
  return <span className="grid size-full place-items-center text-muted-foreground [&_.ico]:size-7"><Icon name="reels"/></span>
}

export function WatchedReelsPage() {
  const navigate = useNavigate()
  const [items, setItems] = React.useState([])
  const [loading, setLoading] = React.useState(true)
  const [cursor, setCursor] = React.useState(null)           // the server's cursor for the next page; null = no more
  const [more, setMore] = React.useState(false)
  const [range, setRange] = React.useState('ALL')
  const [known, setKnown] = React.useState(false)            // the history is not empty: keep the filter on screen
  const [now] = React.useState(() => Date.now())

  const R = RANGES.find(r => r.value === range) || RANGES[0]
  const since = R.since(now) || undefined, until = R.until ? R.until(now) : undefined

  /* The server applies the date range, so each range is its own list read from the top. */
  const req = React.useRef(0)
  React.useEffect(() => {
    const ask = ++req.current
    api.reels.watched({ since, until }).then(res => {
      if (ask !== req.current) return
      setItems(res.items); setCursor(res.nextCursor)
      if (res.items.length) setKnown(true)
    }).catch(() => { if (ask === req.current) { setItems([]); setCursor(null) } })
      .finally(() => { if (ask === req.current) setLoading(false) })
  }, [since, until])
  const pickRange = (v) => { if (v !== range) { setLoading(true); setRange(v) } }

  const loadMore = () => {
    const ask = req.current
    setMore(true)
    api.reels.watched({ since, until, cursor })
      .then(res => { if (ask === req.current) { setItems(xs => [...xs, ...res.items]); setCursor(res.nextCursor) } })
      .catch(() => { if (ask === req.current) setCursor(null) }).finally(() => setMore(false))
  }
  const remove = (id) => { setItems(xs => xs.filter(x => x.id !== id)); api.reels.deleteWatched(id).catch(() => {}) }
  const clearAll = async () => {
    const ok = await uiConfirm({ title:'Clear your watch history?', message:'Every reel you\'ve watched will be removed from this list. This cannot be undone.', confirmLabel:'Clear history', danger:true, icon:'close' })
    if (!ok) return
    setItems([]); setCursor(null); setKnown(false)
    api.reels.clearWatched().then(() => showToast('Watch history cleared')).catch(() => showToast('Could not clear history'))
  }

  const groups = []
  for (const w of items) {
    const label = dayLabel(w.watchedAt, now)
    if (!groups.length || groups[groups.length - 1].label !== label) groups.push({ label, rows: [] })
    groups[groups.length - 1].rows.push(w)
  }

  const GRID = 'grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-3'
  const chip = 'absolute rounded-pill bg-scrim px-2 py-0.5 text-xs font-medium text-overlay-foreground'

  return (
    <Page width="full" className="max-w-[60rem]">
      <PageHeader title="Watched reels" subtitle="Reels you’ve watched, newest first."
        back={<BackButton onClick={() => navigate(-1)}/>}
        actions={known && <Button type="button" variant="ghost" size="sm" className="h-9 cursor-pointer text-danger hover:bg-danger-soft hover:text-danger [&_.ico]:size-4" onClick={clearAll}><Icon name="trash"/>Clear all</Button>}/>

      {known && (
        <Pills label="Filter by date" value={range} onChange={pickRange} items={RANGES.map(r => ({ value: r.value, label: r.label }))}/>
      )}

      {loading ? <div className={GRID + ' px-1.5 sm:px-0'} role="status" aria-label="Loading watch history…">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-[9/16] w-full rounded-card"/>)}</div>
        : !items.length && range === 'ALL' ? <EmptyState icon="reels" title="No watch history yet" text="Reels you watch will show up here."/>
        : !items.length ? <EmptyState icon="reels" title={`Nothing watched ${R.label === 'Today' || R.label === 'Yesterday' ? R.label.toLowerCase() : 'in the ' + R.label.toLowerCase()}`} text="Choose another date range to see older reels."/>
        : (
          <>
            {groups.map(g => (
              <section key={g.label} aria-label={g.label} className="px-1.5 pb-5 sm:px-0">
                <h2 className="px-2.5 pb-2 text-sm font-semibold text-foreground sm:px-0">{g.label} <span className="font-normal tabular-nums text-muted-foreground">{g.rows.length}</span></h2>
                <ul className={GRID}>
                  {g.rows.map(w => (
                    <li key={w.id} className="relative min-w-0">
                      <button type="button" onClick={() => navigate(`/reels/${w.reelId}`)} aria-label={`${w.title || 'Reel'} — @${w._author.handle}`}
                        className="group relative block aspect-[9/16] w-full cursor-pointer overflow-hidden rounded-card border border-border bg-sunken outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <Thumb w={w}/>
                        {fmtDur(w.watchedSeconds) && <span className={chip + ' start-1.5 top-1.5 tabular-nums'}><span className="max-sm:sr-only">Watched </span>{fmtDur(w.watchedSeconds)}</span>}
                        <span className="absolute inset-x-0 bottom-0 flex flex-col bg-linear-to-t from-scrim to-transparent px-2.5 pb-2 pt-8 text-start text-overlay-foreground">
                          <b className="truncate text-footnote font-semibold" dir="auto">{w.unavailable ? 'Reel unavailable' : (w.title || 'Reel')}</b>
                          <span className="truncate text-xs opacity-90">{!w.unavailable && <><bdi dir="ltr">@{w._author.handle}</bdi> · </>}{w.time}</span>
                        </span>
                      </button>
                      <button type="button" title="Remove from history" aria-label="Remove from history" onClick={() => remove(w.id)}
                        className="absolute end-1.5 top-1.5 grid size-8 cursor-pointer place-items-center rounded-full bg-scrim text-overlay-foreground outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-4"><Icon name="close"/></button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {more && <div className="flex justify-center py-3 text-sm text-muted-foreground" role="status">Loading…</div>}
            {cursor && !more && <div className="mt-1 flex justify-center pb-4"><Button type="button" variant="secondary" className="cursor-pointer" onClick={loadMore}>Load more</Button></div>}
          </>
        )}
    </Page>
  )
}
