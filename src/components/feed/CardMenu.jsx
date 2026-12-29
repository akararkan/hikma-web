/* The "…" menu of a feed row (post, publication, question): a shadcn DropdownMenu behind a round 44px trigger
   (40px from 600px up). Keyboard, focus return, Escape and placement (both directions) are Radix's. */
import { cn } from '@/lib/utils'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Icon } from '../ui.jsx'

export function CardMenu({ label, children, className }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={label}
          className={cn('grid size-11 flex-none cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-muted data-[state=open]:text-foreground sm:size-10', className)}>
          <Icon name="more"/>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56 rounded-card p-1.5">{children}</DropdownMenuContent>
    </DropdownMenu>
  )
}

export function CardMenuItem({ icon, danger = false, className, children, ...rest }) {
  return (
    <DropdownMenuItem variant={danger ? 'destructive' : 'default'}
      className={cn('min-h-11 cursor-pointer gap-2.5 rounded-sm px-2.5 text-sm sm:min-h-9', className)} {...rest}>
      {icon && <Icon name={icon} className="sm"/>}
      <span className="min-w-0 flex-1 text-start">{children}</span>
    </DropdownMenuItem>
  )
}

export { DropdownMenuSeparator as CardMenuSeparator }
