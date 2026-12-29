/* Round controls that sit ON the reel (close, camera, mute, previous / next): a translucent dark disc from the theme's
   scrim, white glyph, a visible focus ring, a name for screen readers. 44 px, so it is a full touch target. */
import { cn } from '@/lib/utils'
import { Icon } from '../ui.jsx'

export function GlassButton({ icon, label, className, children, ...rest }) {
  return (
    <button type="button" aria-label={label} title={label}
      className={cn('grid size-11 flex-none place-items-center rounded-full border border-overlay-foreground/25 bg-scrim text-overlay-foreground outline-none backdrop-blur-md transition-[background-color,transform,opacity]',
        'hover:bg-overlay-foreground/20 active:scale-95 focus-visible:ring-2 focus-visible:ring-overlay-foreground disabled:pointer-events-none disabled:opacity-35 [&_.ico]:size-5', className)}
      {...rest}>
      <Icon name={icon}/>{children}
    </button>
  )
}

/* The white pill used on the dark stage (Retry, Sign in, Watch other reels). Its ink is the stage's own dark. */
export function StagePill({ className, children, ...rest }) {
  return (
    <button type="button"
      className={cn('inline-flex min-h-11 items-center gap-2 rounded-pill bg-overlay-foreground px-5 text-sm font-semibold text-[color:var(--nbr-stage)] outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-overlay-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-transparent [&_.ico]:size-4', className)}
      {...rest}>{children}</button>
  )
}
