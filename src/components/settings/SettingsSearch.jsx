/* =========================================================
   Settings search — find a control by its name, not its tab.
   ---------------------------------------------------------
   Twenty tabs is more than anyone can hold in their head, and
   the things people come looking for ("dark mode", "quiet
   hours", "delete my account") sit in cards whose titles don't
   contain those words. This searches SETTINGS_INDEX (title,
   card and the words people actually type) and navigates to
   /settings/{tab}#{anchor}, which the shell then scrolls,
   focuses and flashes.

   Keyboard: ↑/↓ move, Enter opens, Escape closes then clears.
   (⌘K / Ctrl-K belongs to the app-wide command menu now, so this
   field no longer claims it.)
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../ui.jsx'
import { searchSettings } from './index.data.js'
import { cn } from '@/lib/utils'

export function SettingsSearch() {
  const navigate = useNavigate()
  const [q, setQ] = React.useState('')
  const [open, setOpen] = React.useState(false)
  const [active, setActive] = React.useState(0)
  const inputRef = React.useRef(null)
  const wrapRef = React.useRef(null)
  const listId = React.useId()

  const hits = React.useMemo(() => (q.trim() ? searchSettings(q) : []), [q])

  /* Click-away closes the popover but keeps the query, so returning to the
     field re-opens the same result list. */
  React.useEffect(() => {
    if (!open) return
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const go = (row) => {
    if (!row) return
    setOpen(false)
    setQ('')
    inputRef.current?.blur()
    navigate(`/settings/${row.tab}#${row.anchor}`)
  }

  const onKeyDown = (e) => {
    if (e.key === 'Escape') { if (open) setOpen(false); else setQ(''); return }
    if (!hits.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(i => (i + 1) % hits.length) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); setActive(i => (i - 1 + hits.length) % hits.length) }
    else if (e.key === 'Enter') { e.preventDefault(); go(hits[active]) }
  }

  const showPop = open && !!q.trim()

  return (
    <div className="relative w-full min-w-0" ref={wrapRef}>
      <div className="flex h-10 items-center gap-2 rounded-pill bg-muted px-3 transition-shadow focus-within:ring-2 focus-within:ring-ring max-sm:h-11 [&_.ico]:size-4 [&_.ico]:flex-none [&_.ico]:text-muted-foreground">
        <Icon name="search"/>
        <input
          ref={inputRef}
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-placeholder max-sm:text-base [&::-webkit-search-cancel-button]:appearance-none"
          type="search"
          role="combobox"
          aria-expanded={showPop}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showPop && hits[active] ? `${listId}-${active}` : undefined}
          aria-label="Search settings"
          placeholder="Search settings"
          value={q}
          onChange={(e) => { setQ(e.target.value); setActive(0); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
      </div>

      {showPop && (
        <div id={listId} role="listbox" aria-label="Settings results"
          className="absolute inset-x-0 top-[calc(100%+0.375rem)] z-30 max-h-[min(58dvh,26rem)] overflow-y-auto rounded-card border border-border bg-popover p-1.5 text-popover-foreground shadow-lg">
          {hits.length ? hits.map((row, i) => (
            <button
              key={`${row.tab}-${row.anchor}-${row.title}`}
              type="button"
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cn('flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-start outline-none [&_.ico]:size-4 [&_.ico]:flex-none [&_.ico]:text-muted-foreground rtl:[&_.ico]:-scale-x-100',
                i === active && 'bg-accent text-accent-foreground')}
              onMouseEnter={() => setActive(i)}
              onClick={() => go(row)}
            >
              <Icon name="chevright"/>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium leading-snug">{row.title}</span>
                <span className="block truncate text-xs text-muted-foreground">{row.card}</span>
              </span>
            </button>
          )) : (
            <p className="px-3 py-4 text-center text-sm text-muted-foreground">Nothing matches “{q.trim()}”.</p>
          )}
        </div>
      )}
    </div>
  )
}
