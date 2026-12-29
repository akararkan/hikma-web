/* The admin console's own small kit, so the moderation and search-index pages agree on one look.
   Presentation only: nothing here fetches, decides or logs. Colours come from the theme, sides are logical,
   sizes are rem. The console is a working tool, not a feed, so its sections are round bordered panels (the
   Settings group-card look), not square feed rows.
     <Panel>        a titled section card
     <Chip>         a small status pill           tone: ok | err | info | warn | plain
     <Note>         an inline notice              tone: info | warn | err | ok
     <Hint>         one quiet helper line
     <Kpis>/<Kpi>   a grid of figures             tone: good | warn | bad
     <Bars>/<Bar>   label · track · value rows    tone: over | band | (default)
     <ScoreMeter>   one score as number + track
     <Tick>         a labelled checkbox (44 px target on phones)
     <Toolbar>      a wrapping row of controls; <Spacer/> pushes what follows to the end
     <StoredText>   user/stored text in a sunken block (dir="auto")
     <RefusedCard>/<FailCard>   the two error states the admin endpoints share
     <TableSkeleton>            loading rows for a table or a stacked list                                  */
import React from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { Icon } from '../ui.jsx'

/** Focus ring for hand-made interactive elements (links, row buttons). */
export const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'
/** A native number/text input sized like the shadcn Input, 44 px tall on phones. */
export const INPUT_H = 'h-11 sm:h-9'

export function Panel({ icon, title, sub, actions, danger, className, bodyClassName, children, ...rest }) {
  return (
    <section className={cn('min-w-0 rounded-card border bg-card p-4 text-card-foreground sm:p-5', danger ? 'border-destructive/50' : 'border-border', className)} {...rest}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center gap-2">
          <h3 className={cn('flex min-w-0 flex-1 items-center gap-2 text-callout font-semibold', danger ? 'text-danger' : 'text-foreground')}>
            {icon && (
              <span className={cn('grid size-5 flex-none place-items-center [&_.ico]:size-[1.125rem]', danger ? 'text-danger' : 'text-muted-foreground')}>
                <Icon name={icon}/>
              </span>
            )}
            <span className="min-w-0">{title}</span>
          </h3>
          {actions && <div className="flex flex-none flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {sub && <p className="mt-1 max-w-[75ch] text-footnote leading-relaxed text-muted-foreground">{sub}</p>}
      <div className={cn('flex min-w-0 flex-col gap-3', (title || sub) && 'mt-3', bodyClassName)}>{children}</div>
    </section>
  )
}

/** A heading inside a panel, with a hairline above it. */
export function SubTitle({ children, className }) {
  return <h4 className={cn('mt-2 border-t border-separator pt-4 text-sm font-semibold text-foreground', className)}>{children}</h4>
}

const CHIP_TONE = {
  ok: 'bg-success-soft text-success',
  err: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
  warn: 'border-border bg-muted text-foreground',
  plain: 'bg-muted text-text-secondary',
}

export function Chip({ tone = 'plain', icon, className, children, ...rest }) {
  return (
    <span className={cn('inline-flex w-fit max-w-full flex-none items-center gap-1 rounded-pill border border-transparent px-2.5 py-0.5 text-xs font-semibold leading-normal whitespace-nowrap [&_.ico]:size-3 [&_.ico]:flex-none',
      CHIP_TONE[tone] || CHIP_TONE.plain, className)} {...rest}>
      {icon && <Icon name={icon}/>}
      {children}
    </span>
  )
}

const NOTE_TONE = {
  info: 'bg-info-soft text-info',
  ok: 'bg-success-soft text-success',
  err: 'bg-danger-soft text-danger',
  warn: 'bg-muted text-foreground ring-1 ring-inset ring-border',
}

export function Note({ tone = 'info', icon, className, children, ...rest }) {
  return (
    <div className={cn('flex items-start gap-2.5 rounded-md px-3 py-2.5 text-sm leading-normal [&_.ico]:mt-0.5 [&_.ico]:size-4 [&_.ico]:flex-none',
      NOTE_TONE[tone] || NOTE_TONE.info, className)} {...rest}>
      <Icon name={icon || (tone === 'ok' ? 'check' : tone === 'info' ? 'info' : 'alert')}/>
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</div>
    </div>
  )
}

export function Hint({ as: As = 'p', className, children, ...rest }) {
  return <As className={cn('max-w-[80ch] text-footnote leading-normal text-muted-foreground [&_.ico]:me-1 [&_.ico]:inline-block [&_.ico]:size-3.5 [&_.ico]:align-[-0.15em] [&_b]:font-semibold [&_b]:text-foreground [&_code]:font-mono [&_code]:text-[0.92em]', className)} {...rest}>{children}</As>
}

/* ---------- figures ---------- */

export function Kpis({ className, children }) {
  return <div className={cn('grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))]', className)}>{children}</div>
}

const KPI_TONE = { good: 'text-success', warn: 'text-info', bad: 'text-danger' }

export function Kpi({ value, label, tone = '', title }) {
  return (
    <div className="min-w-0 rounded-md bg-sunken px-3.5 py-3" title={title}>
      <div className={cn('truncate text-2xl font-bold leading-tight tabular-nums', KPI_TONE[tone] || 'text-foreground')}>{value}</div>
      <div className="mt-0.5 text-footnote leading-snug text-muted-foreground">{label}</div>
    </div>
  )
}

/* ---------- bars ---------- */

const FILL_TONE = { over: 'bg-destructive', band: 'bg-info', lo: 'bg-success', hi: 'bg-destructive' }

/** A horizontal track. `width` is a CSS width the caller has already clamped; null draws an empty track. */
export function Track({ width, tone = '', className }) {
  return (
    <span aria-hidden="true" className={cn('block h-1.5 min-w-0 overflow-hidden rounded-full bg-muted', className)}>
      {width != null && <span className={cn('block h-full rounded-full', FILL_TONE[tone] || 'bg-muted-foreground')} style={{ width }}/>}
    </span>
  )
}

export function Bars({ className, children }) {
  return <div className={cn('grid grid-cols-[auto_minmax(2rem,1fr)_auto] items-center gap-x-3 gap-y-1.5', className)}>{children}</div>
}

export function Bar({ label, width, tone, children }) {
  return (
    <>
      <span className="font-mono text-footnote text-muted-foreground">{label}</span>
      <Track width={width} tone={tone}/>
      <span className="text-footnote tabular-nums text-text-secondary [&_b]:font-semibold [&_b]:text-foreground">{children}</span>
    </>
  )
}

/** One score: the number, then the bar it came from. */
export function ScoreMeter({ value, width, tone, title, className }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)} title={title}>
      <span className="text-sm font-bold tabular-nums text-foreground">{value}</span>
      <Track width={width} tone={tone} className="w-16"/>
    </span>
  )
}

/* ---------- controls ---------- */

export function Tick({ checked, onChange, disabled, label, title, className, muted, ...rest }) {
  const id = React.useId()
  return (
    <span className={cn('inline-flex min-h-11 items-center gap-2 sm:min-h-9', className)} title={title}>
      <Checkbox id={id} checked={!!checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} {...rest}/>
      <label htmlFor={id} className={cn('text-sm', disabled ? 'cursor-default' : 'cursor-pointer', (muted || disabled) ? 'text-muted-foreground' : 'text-foreground')}>{label}</label>
    </span>
  )
}

/** A bare checkbox in a 44 px (phone) / 36 px hit area — for table and list selection. */
export function PickBox({ checked, onChange, disabled, label }) {
  return (
    <label className={cn('grid size-11 flex-none place-items-center rounded-full md:size-9', disabled ? 'cursor-default' : 'cursor-pointer hover:bg-accent/60')}>
      <Checkbox checked={!!checked} disabled={disabled} aria-label={label} onCheckedChange={(v) => onChange(v === true)}/>
    </label>
  )
}

export function Toolbar({ className, children, ...rest }) {
  return <div className={cn('flex flex-wrap items-center gap-2', className)} {...rest}>{children}</div>
}

export function Spacer() {
  return <span aria-hidden="true" className="ms-auto"/>
}

/** A round on/off filter chip (a toggle button, not a tab). */
export function TogglePill({ pressed, onChange, disabled, icon, children }) {
  return (
    <button type="button" aria-pressed={!!pressed} disabled={disabled} onClick={() => onChange(!pressed)}
      className={cn('inline-flex h-11 flex-none items-center gap-1.5 rounded-pill border px-4 text-sm font-medium whitespace-nowrap transition-colors sm:h-9 [&_.ico]:size-4 disabled:opacity-50',
        FOCUS, pressed ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-foreground hover:bg-accent')}>
      {icon && <Icon name={icon}/>}
      {children}
    </button>
  )
}

/* ---------- text ---------- */

export function StoredText({ children, redacted, className, ...rest }) {
  return (
    <p dir="auto" className={cn('rounded-md bg-sunken px-3 py-2.5 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]',
      redacted ? 'italic text-muted-foreground' : 'text-foreground', className)} {...rest}>
      {children}
    </p>
  )
}

export function Mono({ className, children }) {
  return <span className={cn('font-mono text-footnote font-semibold text-text-secondary', className)}>{children}</span>
}

export function EmptyLine({ className, children }) {
  return <p className={cn('px-3 py-8 text-center text-sm text-muted-foreground', className)}>{children}</p>
}

/* ---------- states ---------- */

/** The in-page rights refusal (401/403 from an admin endpoint). */
export function RefusedCard({ title = 'Refused by the server', children }) {
  return (
    <Panel danger icon="lock" title={title} role="alert">
      <div className="flex flex-col gap-1.5 text-sm text-foreground [&_b]:font-semibold [&_p+p]:text-muted-foreground">{children}</div>
    </Panel>
  )
}

/** A failure that is not a rights problem: the server's own message and code stay visible. */
export function FailCard({ title = 'Could not load', message, status, code, onRetry }) {
  return (
    <Panel icon="alert" title={title} role="alert">
      <p className="text-sm text-foreground [overflow-wrap:anywhere]">{message}</p>
      <p className="text-xs text-muted-foreground">{status ? `HTTP ${status}` : 'No response'}{code ? ` · ${code}` : ''}</p>
      {onRetry && (
        <div>
          <Button type="button" variant="outline" size="sm" className="max-sm:h-11" onClick={onRetry}><Icon name="refresh"/>Try again</Button>
        </div>
      )}
    </Panel>
  )
}

export function TableSkeleton({ rows = 6, label = 'Loading…', className }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className={cn('flex flex-col', className)}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-separator px-3 py-3.5 last:border-b-0">
          <Skeleton className="size-4 flex-none rounded-[4px]"/>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className={cn('h-3', i % 2 ? 'w-1/4' : 'w-1/3')}/>
            <Skeleton className={cn('h-3.5', i % 3 === 0 ? 'w-11/12' : 'w-3/4')}/>
          </div>
          <Skeleton className="hidden h-3.5 w-20 flex-none sm:block"/>
          <Skeleton className="h-3.5 w-14 flex-none"/>
        </div>
      ))}
    </div>
  )
}

export function PanelSkeleton({ rows = 3, label = 'Loading…' }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="rounded-card border border-border bg-card p-4 sm:p-5">
      <Skeleton className="h-4 w-40"/>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16 rounded-md"/>)}
      </div>
      <div className="mt-4 flex flex-col gap-2.5">
        {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={cn('h-3.5', i % 2 ? 'w-3/5' : 'w-4/5')}/>)}
      </div>
    </div>
  )
}
