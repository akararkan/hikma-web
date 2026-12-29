/* The small shared kit every ported screen is built from, so pages agree on spacing, titles and states.
   Presentation only. Colours/radius come from the theme; sizes are rem; sides are logical.
     <Page>            the page frame: a centred column of a named width
     <PageHeader>      sticky title row (title, optional subtitle, actions at the end)
     <Seam>            the slim grey bar between feed rows (the mobile "Facebook style" separator)
     <Row>             a square, full-width feed row on the page colour (no border, no radius)
     <Pills>           round filter chips (single choice), keyboard friendly — for tabs that are filters
     <EmptyState>      icon + title + text + optional action
     <ListSkeleton>    loading rows                                                                          */
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { Icon } from '../ui.jsx'

const WIDTHS = { feed: 'max-w-[clamp(38rem,var(--feed-col),44rem)]', content: 'max-w-[45rem]', form: 'max-w-[28rem]', settings: 'max-w-[44rem]', reading: 'max-w-[65ch]', wide: 'max-w-[72rem]', full: 'max-w-none' }

export function Page({ width = 'content', className, children, ...rest }) {
  return <div className={cn('nb mx-auto w-full min-w-0 pb-20 sm:px-6', WIDTHS[width], className)} {...rest}>{children}</div>
}

export function PageHeader({ title, subtitle, actions, back, className, children }) {
  return (
    <header className={cn('sticky top-14 z-20 bg-background/90 px-4 backdrop-blur sm:top-0 sm:px-0', className)}>
      <div className="flex min-h-16 items-center gap-3 py-3">
        {back}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold leading-tight text-foreground">{title}</h1>
          {subtitle && <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-none items-center gap-2">{actions}</div>}
      </div>
      {children}
    </header>
  )
}

export function Seam({ className }) {
  /* Owner 2026-12-28 (web): no thick grey bar. The seam is only the space between two cards; the blocks on either
     side of it become bordered containers (styles/nibras/layout.css, `.nb-seam`). */
  return <div aria-hidden="true" className={cn('nb-seam h-0 sm:h-3', className)}/>
}

export function Row({ as: As = 'div', className, children, ...rest }) {
  /* Square by having no radius of its own. NOT `.nb-square`: that zeroes every radius variable, pills and avatars inside included. */
  return <As className={cn('bg-background', className)} {...rest}>{children}</As>
}

export function Pills({ items, value, onChange, label, className }) {
  return (
    <div role="tablist" aria-label={label} className={cn('flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none] sm:px-0', className)}>
      {items.map(it => {
        const on = it.value === value
        return (
          <button key={it.value} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1}
            onClick={() => onChange(it.value)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
              const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'
              const step = (e.key === 'ArrowRight') !== rtl ? 1 : -1
              const i = items.findIndex(x => x.value === value)
              const next = items[(i + step + items.length) % items.length]
              onChange(next.value)
              requestAnimationFrame(() => e.currentTarget.parentElement?.querySelector('[aria-selected="true"]')?.focus())
            }}
            className={cn('inline-flex h-11 flex-none items-center gap-1.5 whitespace-nowrap rounded-pill px-4 text-sm sm:h-9 font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              on ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground hover:bg-accent')}>
            {it.icon && <span className="grid size-4 place-items-center [&_.ico]:size-4"><Icon name={it.icon}/></span>}
            {it.label}
            {it.count > 0 && <span className={cn('text-xs tabular-nums', on ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{it.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function EmptyState({ icon = 'search', title, text, action, className }) {
  return (
    <div className={cn('flex flex-col items-center gap-2 px-6 py-16 text-center', className)}>
      <span className="mb-2 grid size-14 place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-6"><Icon name={icon}/></span>
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      {text && <p className="max-w-sm text-sm text-muted-foreground">{text}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function ListSkeleton({ rows = 4, avatar = true, className }) {
  return (
    <div className={cn('flex flex-col', className)} aria-busy="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-start gap-3 px-4 py-4 sm:px-0">
          {avatar && <Skeleton className="size-10 flex-none rounded-full"/>}
          <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
            <Skeleton className="h-3.5 w-2/5"/>
            <Skeleton className="h-3.5 w-11/12"/>
            <Skeleton className="h-3.5 w-3/5"/>
          </div>
        </div>
      ))}
    </div>
  )
}
