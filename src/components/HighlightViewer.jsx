/* =========================================================
   HighlightViewer — plays a highlight's archived stories.
   Highlights are permanent snapshots (StoryInHighlightEntity) that
   survive the 24h story TTL. Same dark stage and controls as the
   story player (components/story/storyUi.jsx): a centred 9:16 card,
   segmented bars, round icon buttons, previous / next beside the card.
   Each story shows for 6 s; Space (or the button) pauses on the spot.
   Keys: ← → step (mirrored in RTL), Space pause, Esc close.
   ========================================================= */
import React from 'react'
import { Icon, Avatar, showToast } from './ui.jsx'
import { uiConfirm } from './Dialog.jsx'
import { openReport } from './ReportDialog.jsx'
import { api, adapters, assetUrl } from '../api/index.js'
import { gradientFor } from '../lib/storyItems.js'
import { framePlayable } from './story/storyGate.js'
import { storyText } from '../lib/storyStrings.js'
import { STAGE_ROOT, STAGE_MAIN, STAGE_CARD, StageIconBtn, RoomBtn, StageBars, StageState, StageSpinner } from './story/storyUi.jsx'

const FRAME_MS = 6000
const isRtl = () => typeof document !== 'undefined' && getComputedStyle(document.documentElement).direction === 'rtl'

export function HighlightViewer({ highlight, author, owner, onClose }) {
  const [items, setItems] = React.useState(null)
  const [idx, setIdx] = React.useState(0)
  const [reporting, setReporting] = React.useState(false)   // holds the auto-advance while the report dialog is up
  const [paused, setPaused] = React.useState(false)
  const rootRef = React.useRef(null)
  const u = author || { full: 'Member', handle: 'member', initials: '··', avc: gradientFor(highlight.id) }

  React.useEffect(() => {
    let alive = true
    api.highlights.stories(highlight.id).then(rows => {
      if (!alive) return
      /* Fail closed, as the story player does: an archived frame that is not approved is not shown (its owner keeps it). */
      setItems((rows || []).filter(r => owner || framePlayable(r, false)).map(r => ({
        id: r.storyId, createdAt: r.createdAt, type: r.storyType,
        mediaUrl: r.mediaUrl ? assetUrl(r.mediaUrl) : null, plate: gradientFor(r.storyId),
        text: r.textContent || '', hasMedia: !!r.mediaUrl, time: adapters.timeAgo(r.createdAt),
      })))
    }).catch(() => { if (alive) setItems([]) })
    return () => { alive = false }
  }, [highlight.id, owner])

  const item = items?.[idx]
  const held = reporting || paused
  /* Auto-advance through the archive. A pause keeps the time already shown, so the bar and the timer resume together. */
  const spent = React.useRef(0)
  React.useEffect(() => { spent.current = 0 }, [idx, items])
  React.useEffect(() => {
    if (!item || held) return undefined
    const t0 = performance.now()
    const t = setTimeout(() => { if (idx + 1 >= items.length) onClose(); else setIdx(idx + 1) }, Math.max(0, FRAME_MS - spent.current))
    return () => { clearTimeout(t); spent.current += performance.now() - t0 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, items, held])

  const step = (d) => { const n = idx + d; if (n < 0) return; if (n >= items.length) { onClose(); return } setIdx(n) }
  const live = React.useRef({})
  React.useLayoutEffect(() => { live.current = { step, onClose, ready: !!item } })
  React.useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (document.querySelector('[data-appsheet], .overlay.open')) return
      if (e.key === 'Escape') live.current.onClose()
      else if (!live.current.ready) return
      else if (e.key === 'ArrowRight') live.current.step(isRtl() ? -1 : 1)
      else if (e.key === 'ArrowLeft') live.current.step(isRtl() ? 1 : -1)
      else if (e.key === ' ') setPaused(p => !p)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  React.useEffect(() => { rootRef.current?.focus() }, [])

  React.useEffect(() => { if (items && !items.length) onClose() }, [items])   // eslint-disable-line react-hooks/exhaustive-deps
  if (items && !items.length) return null

  const removeCurrent = async () => {
    const ok = await uiConfirm({ title:'Remove from highlight?', message:'This removes this story from the highlight. The highlight itself stays.', confirmLabel:'Remove', danger:true, icon:'trash' })
    if (!ok) return
    const sid = item.id, ca = item.createdAt
    api.highlights.removeStory(highlight.id, sid, ca).then(() => showToast('Removed')).catch(() => showToast('Could not remove'))
    const remaining = items.filter(x => x.id !== sid)
    if (!remaining.length) { onClose(); return }
    setItems(remaining); setIdx(i => Math.min(i, remaining.length - 1))
  }
  /* item.id is the archived STORY's id (set from r.storyId above), which is what the moderators resolve — the highlight
     is only its shelf. */
  const report = async () => {
    setReporting(true)
    try { await openReport({ targetType:'STORY', targetId:item.id, targetLabel:'this story' }) }
    finally { setReporting(false) }
  }

  return (
    <div ref={rootRef} className={STAGE_ROOT} role="dialog" aria-modal="true" tabIndex={-1} aria-label={highlight.title}>
      <div className={STAGE_MAIN}>
        <div className="absolute inset-0 hidden sm:block" onClick={onClose} aria-hidden="true"/>
        {item && <RoomBtn icon="chevleft" flip label="Previous" disabled={idx === 0} className="sp-arrow sp-arrow-prev absolute top-1/2 -translate-y-1/2" onClick={() => step(-1)}/>}
        {item && <RoomBtn icon="chevright" flip label="Next" className="sp-arrow sp-arrow-next absolute top-1/2 -translate-y-1/2" onClick={() => step(1)}/>}
        <RoomBtn icon="close" label="Close" className="sp-x absolute end-4 top-4" onClick={onClose}/>

        <div className={STAGE_CARD}>
          {!item ? (
            <>
              <StageState><StageSpinner/>{storyText('loading')}</StageState>
              <div className="absolute end-3 top-3 z-[7] sm:hidden"><StageIconBtn icon="close" label="Close" onClick={onClose}/></div>
            </>
          ) : (
            <>
              {/* keyed per item → the fade replays on every step */}
              <div key={idx} className="sp-frame absolute inset-0" style={{ background: item.plate }}>
                {item.mediaUrl
                  ? <div className="absolute inset-0 bg-contain bg-center bg-no-repeat" style={{ backgroundImage: `url("${item.mediaUrl}")` }}/>
                  : item.text && <div className="absolute inset-0 grid place-items-center px-7 py-14 text-center font-serif text-[clamp(1.375rem,4.4vw,1.875rem)] font-semibold leading-relaxed [overflow-wrap:anywhere]" dir="auto">{item.text}</div>}
              </div>
              <div className="sp-shade pointer-events-none absolute inset-0 z-[2]" aria-hidden="true"/>
              {/* phones: the two halves of the picture step back and forward, as in the story player */}
              <button type="button" tabIndex={-1} aria-hidden="true" className="absolute inset-y-0 start-0 z-[3] w-1/3 sm:hidden" onClick={() => step(-1)}/>
              <button type="button" tabIndex={-1} aria-hidden="true" className="absolute inset-y-0 end-0 z-[3] w-2/3 sm:hidden" onClick={() => step(1)}/>

              <div className="absolute inset-x-0 top-0 z-[5] px-3 pt-[calc(env(safe-area-inset-top,0px)+0.625rem)]">
                <StageBars key={idx} count={items.length} index={idx} timedMs={FRAME_MS} paused={held} label={storyText('storyOf', { n: idx + 1, total: items.length })}/>
                <div className="mt-2.5 flex items-center gap-2">
                  <span className="sp-ring grid flex-none place-items-center rounded-full bg-story-ring-seen p-0.5"><Avatar initials={u.initials} color={u.avc} size={36} src={u.profileImage}/></span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <b className="truncate text-sm font-bold" dir="auto">{highlight.title}</b>
                    <span className="truncate text-footnote tabular-nums text-overlay-foreground/85">{item.time} ago · highlight</span>
                  </div>
                  <span className="flex flex-none gap-1.5">
                    <StageIconBtn icon={paused ? 'play' : 'pause'} label={paused ? storyText('play') : storyText('pause')} aria-pressed={paused} onClick={() => setPaused(p => !p)}/>
                    {owner && <StageIconBtn icon="trash" label="Remove from highlight" onClick={removeCurrent}/>}
                    {!owner && item.id && <StageIconBtn icon="flag" label="Report story" onClick={report}/>}
                    <StageIconBtn icon="close" label="Close" className="sm:hidden" onClick={onClose}/>
                  </span>
                </div>
              </div>
              {paused && (
                <div className="pointer-events-none absolute inset-0 z-[4] grid place-items-center" aria-hidden="true">
                  <span className="grid size-16 place-items-center rounded-full bg-scrim [&_.ico]:size-8"><Icon name="pause"/></span>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
