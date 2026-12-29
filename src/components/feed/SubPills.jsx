/* A small pair/trio of round choices under the feed tabs (Latest · Top, Everywhere · Your language).
   Quieter and smaller than the kit's Pills, which are the page's own tabs. */
import { cn } from '@/lib/utils'

export function SubPills({ items, value, onChange, label, className }) {
  return (
    <div role="group" aria-label={label} className={cn('flex gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none]', className)}>
      {items.map(it => {
        const on = it.value === value
        return (
          <button key={it.value} type="button" aria-pressed={on} title={it.hint} onClick={() => onChange(it.value)}
            className={cn('inline-flex h-11 flex-none items-center whitespace-nowrap rounded-pill border px-3.5 text-footnote font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:h-8',
              on ? 'border-transparent bg-accent text-accent-foreground' : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground')}>
            {it.label}
          </button>
        )
      })}
    </div>
  )
}

export default SubPills
