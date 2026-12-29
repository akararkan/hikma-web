/* =========================================================
   A story reply / reaction in chat (backend STORY_PLAYBACK.md §6): the text, plus this card for the
   `/stories/{authorId}/{storyId}` marker — a small thumbnail of the story it was about and a "View story" link.
   Stories expire after 24 h, so a card for a story that is gone says so plainly instead of showing a dead thumbnail.
   Loaded lazily, only when the bubble scrolls into view (and through the same cache the player uses).
   ========================================================= */
import React from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../ui.jsx'
import { loadPlayback } from '../../lib/storyData.js'
import { useStoryText } from '../../lib/storyStrings.js'

export function StoryLinkCard({ authorId, storyId }) {
  const tt = useStoryText()
  const [state, setState] = React.useState({ status: 'idle', item: null })
  const host = React.useRef(null)

  React.useEffect(() => {
    const el = host.current
    if (!el) return undefined
    const io = new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) { setState(s => (s.status === 'idle' ? { status: 'loading', item: null } : s)); io.disconnect() } }, { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  React.useEffect(() => {
    if (state.status !== 'loading') return undefined
    let alive = true
    loadPlayback(authorId).then(pb => {
      if (!alive) return
      const item = pb.items.find(i => String(i.id) === String(storyId)) || null
      setState({ status: item ? 'ready' : 'gone', item })
    }).catch(() => { if (alive) setState({ status: 'gone', item: null }) })
    return () => { alive = false }
  }, [state.status, authorId, storyId])

  if (state.status === 'gone') {
    return (
      <div ref={host} className="nb mt-1.5 flex max-w-[17.5rem] items-center gap-2 rounded-card border border-border bg-card p-2 text-sm text-muted-foreground [&_.ico]:size-4 [&_.ico]:flex-none" role="note">
        <Icon name="eyeoff" className="sm"/>{tt('storyGone')}
      </div>
    )
  }
  const it = state.item
  return (
    <div ref={host}>
      {it && (
        <Link to={`/stories/${authorId}`} aria-label={tt('viewStory')}
          className="nb mt-1.5 flex max-w-[17.5rem] items-center gap-2.5 rounded-card border border-border bg-card p-1.5 text-card-foreground outline-none transition-colors hover:border-story-ring focus-visible:ring-2 focus-visible:ring-ring">
          <span className="aspect-[9/16] w-11 flex-none rounded-sm bg-sunken" style={{ background: it.bg }} aria-hidden="true"/>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5"><b className="truncate text-sm font-bold">{tt('storyCard')}</b><span className="text-xs text-muted-foreground">{it.time}</span></span>
          <span className="grid flex-none place-items-center text-muted-foreground rtl:-scale-x-100 [&_.ico]:size-4" aria-hidden="true"><Icon name="chevright" className="sm"/></span>
        </Link>
      )}
    </div>
  )
}
