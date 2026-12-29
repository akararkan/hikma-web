/* =========================================================
   CommentSort — the one order control for comments and answers.

   A small round pill at the end of the heading row ("Comments 12 ……… Most relevant ▾") that opens a menu with
   Most relevant / Newest / Oldest; the current one carries the check mark. Used by the post page, the question
   page (answers), the research page and the reels comments panel. The order model, what each server is asked
   for and the remembered choice live in lib/commentSort.js.

   · 44 px tall on phones, 36 px from 600 px; a real button, so Enter / Space / ArrowDown open it, the arrows
     move, Enter picks, Escape closes (Radix menu). `aria-label` says what it sorts and the current order.
   · Logical sides only, theme colours only: right-to-left, light and dark need nothing extra.
   · Labels are English for now (owner, 2026-12-26: no translation yet).
   ========================================================= */
import { ArrowDownWideNarrow, Check, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { COMMENT_ORDERS, COMMENT_ORDER_LABELS, normalizeCommentOrder } from '../../lib/commentSort.js'

export function CommentSort({ value, onChange, label = 'Sort comments', disabled = false, className, ...rest }) {
  const current = normalizeCommentOrder(value)
  /* Radix places and mirrors the menu by its own `dir`; the app sets the direction on <html>. */
  const dir = typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr'
  return (
    <DropdownMenu dir={dir}>
      <DropdownMenuTrigger asChild>
        <button type="button" disabled={disabled} data-comment-sort={current}
          aria-label={`${label}: ${COMMENT_ORDER_LABELS[current]}`}
          className={cn(
            'inline-flex h-11 flex-none cursor-pointer items-center gap-1.5 rounded-pill bg-muted ps-3 pe-2.5 text-sm font-medium whitespace-nowrap text-foreground outline-none transition-colors sm:h-9',
            'hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent data-[state=open]:text-accent-foreground',
            'disabled:cursor-default disabled:opacity-50 [&_svg]:size-4 [&_svg]:flex-none',
            className,
          )} {...rest}>
          <ArrowDownWideNarrow aria-hidden="true" className="text-muted-foreground"/>
          <span>{COMMENT_ORDER_LABELS[current]}</span>
          <ChevronDown aria-hidden="true" className="text-muted-foreground"/>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} className="min-w-44 rounded-card p-1.5">
        <DropdownMenuRadioGroup value={current} onValueChange={v => { if (v !== current) onChange?.(normalizeCommentOrder(v)) }}>
          {COMMENT_ORDERS.map(o => (
            <DropdownMenuRadioItem key={o} value={o} data-comment-sort-item={o}
              className="min-h-11 cursor-pointer rounded-md ps-3 pe-9 text-sm sm:min-h-9 [&>span:first-child]:hidden">
              {COMMENT_ORDER_LABELS[o]}
              {o === current && <Check aria-hidden="true" className="absolute end-2.5 size-4 text-link"/>}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
