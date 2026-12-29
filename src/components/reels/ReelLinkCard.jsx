/* =========================================================
   A reel shared into chat (spec §7.2, backend REELS_VIEWER.md §2 "Reel cards in chat"): the server sends a TEXT message
   whose body ends with {PUBLIC_BASE_URL}/reels/{id}; every /reels/{uuid} link renders as this card — thumbnail,
   @handle (one isolated LTR run) and a caption snippet, from GET /api/v1/reels/{id}. A 404 shows "This reel isn't
   available" (deleted, private, held, blocked …). Loaded lazily when the bubble scrolls into view.
   ========================================================= */
import React from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../ui.jsx'
import { api } from '../../api/index.js'
import { reelCardFrom } from '../../api/feed.js'
import { isReelUnavailable } from '../../api/reelsViewer.js'
import { reelText } from '../../lib/reelFormat.js'
import { creatorLabel } from '../../lib/reelView.js'
import { uiLang } from '../../lib/uiLang.js'

const cache = new Map()      // reelId → Promise<row | 'GONE' | null>

function load(id) {
  if (!cache.has(id)) {
    cache.set(id, (async () => {
      try {
        const row = await api.reelsViewer.get(id, reelCardFrom)
        if (row) return row
      } catch (e) { if (isReelUnavailable(e) || e?.status === 404 || e?.status === 403) return 'GONE' }
      try { return await api.posts.get(id) } catch (e) { return e?.status === 404 || e?.status === 403 ? 'GONE' : null }
    })())
  }
  return cache.get(id)
}

export function ReelLinkCard({ reelId }) {
  const [row, setRow] = React.useState(undefined)
  const [seen, setSeen] = React.useState(false)
  const host = React.useRef(null)
  const lang = uiLang()

  React.useEffect(() => {
    if (!host.current) return undefined
    const io = new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) { setSeen(true); io.disconnect() } }, { rootMargin: '200px' })
    io.observe(host.current)
    return () => io.disconnect()
  }, [])
  React.useEffect(() => {
    if (!seen || !reelId) return undefined
    let alive = true
    load(reelId).then(r => { if (alive) setRow(r) })
    return () => { alive = false }
  }, [seen, reelId])

  /* Round, like everything else inside a chat bubble (the square rule is for feed rows only). The card sits on the
     card surface with a hairline, so it reads on an incoming and an outgoing bubble alike. */
  if (row === 'GONE') {
    return (
      <div ref={host} role="note" data-reel-link="gone"
        className="nb mt-1.5 flex max-w-[17.5rem] items-center gap-2 rounded-card border border-border bg-card p-2 text-sm text-muted-foreground [&_.ico]:size-4 [&_.ico]:flex-none">
        <Icon name="eyeoff" className="sm"/>{reelText('unavailable', lang)}
      </div>
    )
  }
  const poster = row?.media?.[0]?.poster
  const { handle, name } = row ? creatorLabel(row) : { handle: '', name: '' }
  const caption = (row?.body || '').slice(0, 90)
  return (
    <div ref={host}>
      {row && (
        <Link to={`/reels/${reelId}`} aria-label={`Reel${handle ? ' by @' + handle : ''}`} data-reel-link="card"
          className="nb mt-1.5 flex max-w-[17.5rem] items-center gap-2.5 rounded-card border border-border bg-card p-1.5 text-card-foreground no-underline outline-none transition-colors hover:border-ring focus-visible:ring-2 focus-visible:ring-ring">
          {/* cover (9:16, as a reel is) with the play badge on a scrim disc, so it reads on any poster */}
          <span className="relative grid aspect-[9/16] w-14 flex-none place-items-center overflow-hidden rounded-md bg-sunken bg-cover bg-center"
            style={poster ? { backgroundImage: `url(${poster})` } : undefined}>
            <span className="grid size-7 place-items-center rounded-full bg-scrim text-overlay-foreground [&_.ico]:size-3.5" aria-hidden="true"><Icon name="play"/></span>
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate text-sm font-bold">{handle ? <bdi dir="ltr">@{handle}</bdi> : <bdi>{name}</bdi>}</span>
            {caption && <span className="line-clamp-2 text-footnote text-muted-foreground [overflow-wrap:anywhere]" dir="auto"><bdi>{caption}</bdi></span>}
          </span>
        </Link>
      )}
    </div>
  )
}

export default ReelLinkCard
