/* Small shared pieces for the create steps (Tailwind + shadcn; presentation only):
     ItemMedia       an item's picture / clip in its true shape
     StepCols        the wide-screen frame of a step: media on the start side, the form on the end side (from 900 px)
     Group           a titled block of the form column (no card: the page colour, a hairline between blocks)
     AudiencePicker  round radios (shadcn RadioGroup), one row per audience
     ToggleRow       a label with a Switch
     Notice          an inline message (neutral / danger)
     DropZone        the dashed drop target with its actions
     Tile            a square thumbnail tile of the selection grid
     PillButton / IconButton   the flow's buttons: pills, 44 px on phones                                        */
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Switch } from '@/components/ui/switch'
import { Icon } from '../ui.jsx'
import { useObjectUrl } from '../../hooks/useObjectUrl.js'
import { useCreateText } from '../../lib/createStrings.js'
import { AUDIENCE_LABEL } from '../../lib/create/flow.js'
import { isRtlLang } from '../../lib/uiLang.js'

export const fieldCls = 'w-full min-h-11 rounded-md border border-input bg-transparent px-3 py-2.5 text-base text-foreground outline-none placeholder:text-placeholder focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50'
export const labelCls = 'block text-sm font-semibold text-foreground'
export const hintCls = 'text-footnote leading-normal text-muted-foreground'

/** An item's picture/clip in its TRUE shape (object-fit: cover only inside the square grid tile). */
export function ItemMedia({ item, controls = false, className = '', fit = 'cover' }) {
  const url = useObjectUrl(item?.file)
  if (!item || !url) return <span className="grid size-full min-h-11 place-items-center bg-muted text-muted-foreground [&_.ico]:size-5" aria-hidden="true"><Icon name={item?.mediaKind === 'VIDEO' ? 'video' : 'image'}/></span>
  return item.mediaKind === 'VIDEO'
    ? <video className={className} src={url} muted playsInline controls={controls} preload="metadata" style={{ objectFit: fit }} aria-label={item.name}/>
    : <img className={className} src={url} alt={item.alt || ''} style={{ objectFit: fit }}/>
}

/** Two columns from 900 px: `media` stays in view on the start side while the form scrolls on the end side. One column on phones. */
export function StepCols({ media, children, className }) {
  return (
    <div data-cf="body" className={cn('grid gap-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:items-start md:gap-8', className)}>
      <div className="flex min-w-0 flex-col gap-3 md:sticky md:top-24">{media}</div>
      <div className="flex min-w-0 flex-col gap-5">{children}</div>
    </div>
  )
}

/** One column, centred (steps with no media beside them). */
export function StepColumn({ children, className, ...rest }) {
  return <div data-cf="body" className={cn('mx-auto flex w-full max-w-[36rem] flex-col gap-5', className)} {...rest}>{children}</div>
}

export function Group({ title, hint, htmlFor, children, className }) {
  const Title = htmlFor ? 'label' : 'h3'
  return (
    <section className={cn('flex flex-col gap-2 border-t border-separator pt-4 first:border-t-0 first:pt-0', className)}>
      {title && <Title htmlFor={htmlFor} className={labelCls}>{title}</Title>}
      {hint && <p className={hintCls}>{hint}</p>}
      {children}
    </section>
  )
}

export function AudiencePicker({ options, value, onChange, name = 'aud', labels = AUDIENCE_LABEL, label }) {
  const { t, lang } = useCreateText()
  return (
    /* Radix writes its own dir on the group and assumes "ltr" unless told: without this the rows stayed left-to-right in
       Arabic and the selected dot sat off-centre. */
    <RadioGroup dir={isRtlLang(lang) ? 'rtl' : 'ltr'} data-cf="audience" name={name} value={value} onValueChange={onChange} aria-label={label || t('detailsAudience')} className="gap-0">
      {options.map(o => (
        <label key={o} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md py-1.5 text-callout text-foreground">
          <RadioGroupItem value={o} className="size-5 [&_svg]:size-2.5"/>
          <span>{t(labels[o])}</span>
        </label>
      ))}
    </RadioGroup>
  )
}

export function ToggleRow({ label, checked, onChange }) {
  return (
    <label data-cf="toggle" className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-callout text-foreground">
      <span>{label}</span>
      <Switch checked={!!checked} onCheckedChange={onChange}/>
    </label>
  )
}

export function Notice({ tone = 'info', role = 'status', className, children }) {
  return (
    <div role={role} data-cf="notice"
      className={cn('flex flex-col items-start gap-1 rounded-card px-3.5 py-3 text-sm leading-normal',
        tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-info-soft text-info', className)}>
      {children}
    </div>
  )
}

export function PillButton({ className, size = 'lg', ...rest }) {
  return <Button type="button" size={size} className={cn('h-11 cursor-pointer px-5 sm:h-10', className)} {...rest}/>
}

export function IconButton({ icon, label, className, iconClassName, ...rest }) {
  return (
    <Button type="button" variant="ghost" size="icon" aria-label={label} title={label}
      className={cn('size-11 cursor-pointer rounded-full text-foreground [&_.ico]:size-5', className)} {...rest}>
      <Icon name={icon} className={iconClassName}/>
    </Button>
  )
}

/** A link-like text button (dismiss, "more", "uploads →"). */
export function TextButton({ className, ...rest }) {
  return <button type="button" className={cn('inline-flex min-h-9 cursor-pointer items-center rounded-pill text-sm font-semibold text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring', className)} {...rest}/>
}

/** The dashed drop target. `over` paints the clear drop highlight; the drag handlers are the caller's (they exist today). */
export function DropZone({ icon = 'upload', title, note, over = false, compact = false, children, className, ...rest }) {
  return (
    <div data-cf="drop" data-over={over ? 'true' : undefined}
      className={cn('grid place-items-center gap-3 rounded-card border-2 border-dashed px-6 text-center transition-colors',
        compact ? 'min-h-36 py-6' : 'min-h-64 py-10 md:min-h-[26rem]',
        over ? 'border-primary bg-accent text-accent-foreground ring-4 ring-ring/25' : 'border-border bg-sunken text-muted-foreground', className)} {...rest}>
      <span className="grid size-14 place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-6"><Icon name={icon}/></span>
      {title && <strong className="text-lg font-semibold text-foreground">{title}</strong>}
      {children && <div className="flex flex-wrap justify-center gap-2">{children}</div>}
      {note && <small className={hintCls}>{note}</small>}
    </div>
  )
}

/** The dark stage a preview sits on: full width of its column, the media contained at its true shape. */
export function Stage({ portrait = false, label, className, children }) {
  return (
    <div data-cf="preview" aria-label={label}
      className={cn('relative grid place-items-center overflow-hidden bg-sunken text-foreground',
        portrait ? 'mx-auto aspect-[9/16] h-[min(68dvh,42rem)] max-w-full rounded-card' : 'max-h-[70dvh] min-h-48 w-full rounded-card',
        '[&>img]:max-h-[inherit] [&>img]:max-w-full [&>video]:max-h-[inherit] [&>video]:max-w-full', portrait && '[&>img]:size-full [&>video]:size-full', className)}>
      {children}
    </div>
  )
}

export function Tile({ active = false, missing = false, dragging = false, dropTarget = false, className, children, ...rest }) {
  return (
    <li data-cf="tile" data-active={active ? 'true' : undefined}
      className={cn('relative aspect-square overflow-hidden rounded-md bg-muted outline-offset-2 [&>img]:size-full [&>video]:size-full',
        active && 'outline-2 outline-primary', missing && 'outline-2 outline-dashed outline-danger', dragging && 'opacity-45', dropTarget && 'outline-2 outline-ring', className)} {...rest}>
      {children}
    </li>
  )
}
export const tileGridCls = 'grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2'
export const chipCls = 'inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-pill border border-border bg-background px-3.5 text-sm font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 max-sm:min-h-11'
export const badgeCls = 'absolute start-2 bottom-2 rounded-pill bg-scrim px-2.5 py-0.5 text-footnote font-semibold text-overlay-foreground'
