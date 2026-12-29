/* =========================================================
   Story stage kit — the small presentation pieces the story player and the highlight viewer share, so the two stages
   look the same. Presentation only: colours come from the theme, sizes are rem, sides are logical.

   The stage is DARK IN BOTH THEMES, like the app's viewer (mobile `features/stories/components/night.ts` pins the dark
   palette). Here that is the `dark` class on the stage root: every theme class inside resolves to the dark map, so no
   colour is written by hand. Text over media uses `text-overlay-foreground` on `bg-scrim`.
   Geometry that depends on the stage size (--sp-h / --sp-w) lives in styles/nibras/stories.css.
   ========================================================= */
import React from 'react'
import { clsx as cn } from 'clsx'   // plain join: tailwind-merge would read the theme's text sizes (text-footnote …) as colours and drop one
import { Icon } from '../ui.jsx'

/** The whole-window dark room. `sp` carries the stage size variables. */
export const STAGE_ROOT = 'sp nb dark group/sp fixed inset-0 z-[1300] isolate flex bg-background font-sans text-overlay-foreground outline-none'
/** The area the card is centred in (everything except an open side panel). */
export const STAGE_MAIN = 'relative grid min-w-0 flex-1 place-items-center overflow-hidden'
/** The 9:16 card: edge to edge on phones, round and lifted from 600px. */
export const STAGE_CARD = 'sp-stage relative h-[var(--sp-h)] w-[min(var(--sp-w),100%)] touch-none select-none overflow-hidden bg-card sm:rounded-card sm:shadow-lg'
/** Chrome that hides while the frame is held. */
export const HIDE_ON_HOLD = 'transition-opacity duration-200 group-[.is-holding]/sp:pointer-events-none group-[.is-holding]/sp:opacity-0'
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** Round icon button on a scrim: 44px on phones, 40px from 600px. The hairline keeps its shape visible over dark media. */
export const StageIconBtn = React.forwardRef(function StageIconBtn({ icon, label, on, className, children, ...rest }, ref) {
  return (
    <button ref={ref} type="button" aria-label={label} title={label}
      className={cn('sp-icon-btn grid size-11 flex-none place-items-center rounded-full text-overlay-foreground transition-colors sm:size-10 [&_.ico]:size-5',
        'disabled:pointer-events-none disabled:opacity-50', on ? 'on bg-primary text-primary-foreground' : 'border border-overlay-foreground/15 bg-scrim hover:bg-overlay-foreground/20', FOCUS, className)}
      {...rest}>
      {icon ? <Icon name={icon}/> : children}
    </button>
  )
})

/** Outlined round button that sits on the dark room, outside the card (close, previous, next). Hidden on phones unless `always`;
    `from="lg"` keeps it hidden until 1200px (when a side panel takes the room it would sit in). */
export function RoomBtn({ icon, label, className, always, from = 'sm', flip, ...rest }) {
  return (
    <button type="button" aria-label={label} title={label}
      className={cn('z-[7] size-11 place-items-center rounded-full border border-overlay-foreground/30 bg-overlay-foreground/10 text-overlay-foreground transition-colors hover:bg-overlay-foreground/25',
        'disabled:pointer-events-none disabled:opacity-40 [&_.ico]:size-5', always ? 'grid' : from === 'lg' ? 'hidden lg:grid' : 'hidden sm:grid', FOCUS, className)}
      {...rest}>
      <span className={cn('grid place-items-center', flip && 'rtl:-scale-x-100')}><Icon name={icon}/></span>
    </button>
  )
}

/** The segmented clock. The live segment is driven from outside through `fillRef` (a transform), or by CSS when `timed`. */
export function StageBars({ count, index, fills, fillRef, label, keys, timedMs, paused }) {
  return (
    <div className="sp-bars flex gap-1" role="group" aria-label={label}>
      {Array.from({ length: count }, (_, k) => (
        <span key={keys ? keys[k] : k} className="sp-seg h-[0.1875rem] flex-1 overflow-hidden rounded-full bg-scrim ring-1 ring-overlay-foreground/20">
          <i ref={k === index ? fillRef : undefined}
            className={cn('block h-full origin-left rounded-full bg-overlay-foreground rtl:origin-right', timedMs && k === index && 'sp-fill-timed')}
            style={timedMs
              ? (k === index ? { animationDuration: `${timedMs}ms`, animationPlayState: paused ? 'paused' : 'running' } : { transform: `scaleX(${k < index ? 1 : 0})` })
              : { transform: `scaleX(${fills ? fills[k] : 0})` }}/>
        </span>
      ))}
    </div>
  )
}

/** A centred message over the card (loading, unavailable, failed) with its actions. It sits BELOW the card's header and
    bottom bar (z-5), so Close and the menu stay bright and clickable: on a phone Close is only in the header. */
export function StageState({ role = 'status', frame, children, actions }) {
  return (
    <div className={cn('sp-state absolute inset-0 z-[4] grid place-content-center justify-items-center gap-3.5 bg-scrim p-7 text-center text-base', frame && 'sp-state-frame')} role={role}>
      {children}
      {actions && <div className="flex flex-wrap justify-center gap-2.5">{actions}</div>}
    </div>
  )
}

/** Pill button for a stage message: `ghost` is the outlined one. */
export function StageAction({ ghost, className, ...rest }) {
  return (
    <button type="button"
      className={cn('inline-flex min-h-11 items-center justify-center rounded-pill px-5 text-sm font-semibold transition-colors', FOCUS,
        ghost ? 'border border-overlay-foreground/40 text-overlay-foreground hover:bg-overlay-foreground/15' : 'bg-primary text-primary-foreground hover:bg-primary/90', className)}
      {...rest}/>
  )
}

export function StageSpinner({ className }) {
  return <span aria-hidden="true" className={cn('block size-8 animate-spin rounded-full border-[3px] border-overlay-foreground/30 border-t-overlay-foreground motion-reduce:animate-none', className)}/>
}

/** True from `query` up; re-evaluated when the window crosses it. */
export function useMedia(query) {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches
  const [on, setOn] = React.useState(get)
  React.useEffect(() => {
    const mq = window.matchMedia?.(query)
    if (!mq) return undefined
    const sync = () => setOn(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [query])
  return on
}
