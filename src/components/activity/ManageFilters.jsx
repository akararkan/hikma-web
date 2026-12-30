/* =========================================================
   Your activity: Sort, Type and Dates (docs/activity-manage BRIEF 4.1, 4.2) and the removable chips under them.
   Sort and Type are shadcn DropdownMenus with a radio group (arrow keys, Escape, focus return are Radix's); Dates is a
   shadcn Popover with a radio list and, for a custom range, two date fields and Apply. Round chips, no yellow.
   ========================================================= */
import React from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@/components/ui/dropdown-menu'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Icon } from '../ui.jsx'
import { useActivityText } from '../../lib/activityManageStrings.js'
import { TYPE_OPTIONS, customRangeError, hasRange, removeChip, clearFilters, activeChips } from '../../lib/activityManage/filters.js'
import { typeLabel, chipLabel } from '../../lib/activityManage/labels.js'

const CHIP = 'inline-flex h-11 flex-none cursor-pointer items-center gap-1.5 rounded-pill bg-muted px-4 text-sm font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent sm:h-9 sm:px-3.5'
const CHIP_ON = 'bg-primary text-primary-foreground hover:bg-primary/90 data-[state=open]:bg-primary/90'
const locale = () => (typeof document !== 'undefined' && document.documentElement.lang) || undefined

function MenuChip({ label, valueLabel, shown, active, children, value, onChange }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={cn(CHIP, active && CHIP_ON)} aria-label={`${label}: ${valueLabel}`}>
          <span>{shown}</span>
          <Icon name="chevdown" className="xs"/>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-44 rounded-card p-1.5">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>{children}</DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function SortMenu({ value, onChange }) {
  const t = useActivityText()
  const cur = value === 'asc' ? t('activity.sortOldest') : t('activity.sortNewest')
  return (
    <MenuChip label={t('activity.sort')} valueLabel={cur} shown={cur} value={value} onChange={onChange}>
      <DropdownMenuRadioItem value="desc" className="min-h-11 cursor-pointer sm:min-h-9">{t('activity.sortNewest')}</DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="asc" className="min-h-11 cursor-pointer sm:min-h-9">{t('activity.sortOldest')}</DropdownMenuRadioItem>
    </MenuChip>
  )
}

export function TypeMenu({ tab, value, onChange }) {
  const t = useActivityText()
  return (
    <MenuChip label={t('activity.filterType')} valueLabel={typeLabel(value, t)} shown={value === 'all' ? t('activity.filterType') : typeLabel(value, t)} active={value !== 'all'} value={value} onChange={onChange}>
      {TYPE_OPTIONS[tab].map(v => <DropdownMenuRadioItem key={v} value={v} className="min-h-11 cursor-pointer sm:min-h-9">{typeLabel(v, t)}</DropdownMenuRadioItem>)}
    </MenuChip>
  )
}

const RANGE_CHOICES = [['any', 'activity.anyTime'], ['7d', 'activity.last7'], ['30d', 'activity.last30'], ['year', 'activity.thisYear'], ['custom', 'activity.custom']]

export function DatesMenu({ range, onChange }) {
  const t = useActivityText()
  const uid = React.useId()
  const [open, setOpen] = React.useState(false)
  const [choice, setChoice] = React.useState(range.preset || 'any')
  const [start, setStart] = React.useState(range.start || '')
  const [end, setEnd] = React.useState(range.end || '')
  React.useEffect(() => { if (open) { setChoice(range.preset || 'any'); setStart(range.start || ''); setEnd(range.end || '') } }, [open, range.preset, range.start, range.end])
  const draft = { preset: 'custom', start, end }
  const err = choice === 'custom' ? customRangeError(draft) : null
  const active = hasRange(range)
  const pick = (v) => {
    setChoice(v)
    if (v === 'custom') return
    onChange(v === 'any' ? { preset: null, start: '', end: '' } : { preset: v, start: '', end: '' })
    setOpen(false)
  }
  const apply = () => { if (err) return; onChange({ preset: 'custom', start, end }); setOpen(false) }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={cn(CHIP, active && CHIP_ON)} aria-label={t('activity.filterDates')}>
          <span>{t('activity.filterDates')}</span>
          <Icon name="chevdown" className="xs"/>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-3">
        <RadioGroup value={choice} onValueChange={pick} aria-label={t('activity.filterDates')} className="gap-1">
          {RANGE_CHOICES.map(([v, key]) => (
            <Label key={v} htmlFor={`${uid}-${v}`} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-2 text-sm font-normal hover:bg-accent sm:min-h-9">
              <RadioGroupItem id={`${uid}-${v}`} value={v}/>{t(key)}
            </Label>
          ))}
        </RadioGroup>
        {choice === 'custom' && (
          <div className="mt-3 grid gap-3 border-t border-border pt-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label htmlFor={`${uid}-from`}>{t('activity.from')}</Label><Input id={`${uid}-from`} type="date" value={start} max={end || undefined} onChange={(e) => setStart(e.target.value)} aria-invalid={err === 'order' || undefined}/></div>
              <div className="grid gap-1.5"><Label htmlFor={`${uid}-to`}>{t('activity.to')}</Label><Input id={`${uid}-to`} type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} aria-invalid={err === 'order' || undefined}/></div>
            </div>
            {err === 'order' && <p role="alert" className="text-sm text-destructive">{t('activity.rangeInvalid')}</p>}
            <Button type="button" className="h-10 cursor-pointer" disabled={!!err} onClick={apply}>{t('activity.apply')}</Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

/** The chips of what is filtered, each removable on its own, plus "Clear filters". Draws nothing when nothing is filtered. */
export function FilterChips({ tab, filters, onChange }) {
  const t = useActivityText()
  const chips = activeChips(tab, filters)
  if (!chips.length) return null
  return (
    <ul aria-label={t('activity.activeFilters')} className="m-0 flex list-none flex-wrap items-center gap-2 p-0 px-4 pb-2 sm:px-0">
      {chips.map(c => {
        const name = chipLabel(c, tab, t, locale())
        return (
          <li key={c.id}>
            <span data-filter-chip={c.id} className="inline-flex h-9 items-center gap-1 rounded-pill bg-accent ps-3.5 pe-1 text-sm font-medium text-accent-foreground">
              {name}
              <button type="button" aria-label={t('activity.removeFilter', { name })} onClick={() => onChange(removeChip(filters, c.id))}
                className="grid size-9 cursor-pointer place-items-center rounded-full outline-none hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring sm:size-7 [&_.ico]:size-3.5"><Icon name="close"/></button>
            </span>
          </li>
        )
      })}
      <li><Button type="button" variant="ghost" size="sm" className="h-9 cursor-pointer text-muted-foreground" onClick={() => onChange(clearFilters(filters))}>{t('activity.clearFilters')}</Button></li>
    </ul>
  )
}
