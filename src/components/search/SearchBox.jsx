/* =========================================================
   SearchBox — the search field with live suggestions (a WAI-ARIA combobox).

   · ~150 ms debounce; every keystroke aborts the request still on the wire (AbortController); nothing is fetched
     while the field is unfocused. An empty field shows the reader's recent searches (and Remove / Clear).
   · Suggestions come from GET /api/v1/search/suggest: TAG (#x), PERSON (@x), QUERY (popular, k-anonymous) and RECENT,
     each with its own icon. `#x` asks for tags only, `@x` for people only (the server understands both).
   · Keyboard: ↓/↑ move, Enter picks (or searches the typed text), Esc closes, Home/End jump. aria-activedescendant
     keeps focus in the input. Right-to-left and mixed-script prefixes work as typed (the input is dir="auto").
   · Used on the Search page; the top-bar typeahead (SearchTypeahead.jsx) reuses `useSuggestions`.
   ========================================================= */
import React from 'react'
import { clsx as cn } from 'clsx'   // plain join: tailwind-merge would read the theme's text sizes (text-footnote …) as colours and drop one
import { Icon, Avatar, showToast } from '../ui.jsx'
import { assetUrl } from '../../api/config.js'
import { cleanQuery, formatCount } from '../../lib/searchText.js'
import { useSearchText } from '../../lib/searchStrings.js'
import { useSuggestions, useSuggestionActions } from './useSuggestions.js'

const ICON = { TAG: 'hash', PERSON: 'user', QUERY: 'search', RECENT: 'clock' }
const OPT_IC = 'grid size-8 flex-none place-items-center rounded-full bg-muted text-muted-foreground [&_.ico]:size-4'

export function SearchBox({ value, onChange, onSubmit, autoFocus = false, onRemoveRecent, onClearRecent, id = 'sr-box' }) {
  const { t, lang } = useSearchText()
  const [open, setOpen] = React.useState(false)
  const [active, setActive] = React.useState(-1)
  const boxRef = React.useRef(null)
  const term = cleanQuery(value)
  const { items: fetched, busy } = useSuggestions(term, open)
  /* Entries the reader removed this session disappear at once; the server delete runs in the background. */
  const [gone, setGone] = React.useState(() => new Set())
  const items = React.useMemo(() => fetched.filter(s => !(s.type === 'RECENT' && gone.has(s.text))), [fetched, gone])
  const act = useSuggestionActions()
  const listId = `${id}-list`

  /* Rows: the typed text first (when there is some), then the suggestions. */
  const rows = React.useMemo(() => {
    const out = []
    if (term) out.push({ type: 'SEARCH', text: term })
    for (const s of items) out.push(s)
    return out
  }, [term, items])

  React.useEffect(() => { setActive(-1) }, [items, term])
  React.useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => { if (!boxRef.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const submit = (text) => { setOpen(false); onSubmit(cleanQuery(text)) }
  const pick = (row) => {
    if (!row) return submit(value)
    if (row.type === 'SEARCH') return submit(row.text)
    setOpen(false)
    act(row, { search: (q) => { onChange(q); onSubmit(q) } })
  }

  const onKey = (e) => {
    if (e.key === 'Escape') { if (open) { e.preventDefault(); setOpen(false) } return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(i => Math.min(i + 1, rows.length - 1)); return }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, -1)); return }
    if (e.key === 'Home' && open && rows.length) { e.preventDefault(); setActive(0); return }
    if (e.key === 'End' && open && rows.length) { e.preventDefault(); setActive(rows.length - 1); return }
    if (e.key === 'Enter') { e.preventDefault(); if (open && active >= 0) pick(rows[active]); else submit(value) }
  }

  const clearAllRecent = async () => {
    setGone(g => new Set([...g, ...items.filter(s => s.type === 'RECENT').map(s => s.text)]))
    try { await onClearRecent?.() } catch { showToast(t('error.search.generic')) }
  }
  const removeRecent = (text) => {
    setGone(g => new Set(g).add(text))
    Promise.resolve(onRemoveRecent?.(text)).catch(() => {})
  }

  const showEmptyHeader = open && !term && items.some(s => s.type === 'RECENT')

  return (
    <div className="nb relative" ref={boxRef} role="search">
      <div className="flex h-11 items-center gap-2 rounded-pill bg-muted ps-4 pe-1.5 text-foreground transition-shadow focus-within:bg-background focus-within:ring-2 focus-within:ring-ring">
        <span className="flex-none text-muted-foreground [&_.ico]:size-5"><Icon name="search"/></span>
        <input
          id={id}
          type="search"
          dir="auto"
          value={value}
          autoFocus={autoFocus}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          maxLength={200}
          placeholder={t('search.placeholder')}
          aria-label={t('search.placeholder')}
          role="combobox"
          aria-expanded={open && rows.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${id}-opt-${active}` : undefined}
          onChange={e => { onChange(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-base text-foreground outline-none placeholder:text-placeholder [&::-webkit-search-cancel-button]:hidden"
        />
        {value && (
          <button type="button" aria-label="Clear" onClick={() => { onChange(''); setOpen(true) }}
            className="grid size-8 flex-none place-items-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-4">
            <Icon name="close"/>
          </button>
        )}
      </div>
      {open && (rows.length > 0 || busy) && (
        <ul id={listId} role="listbox" aria-label={t('search.suggest.label')}
          className="absolute inset-x-0 top-full z-50 mt-2 max-h-[min(70dvh,28rem)] overflow-auto rounded-card border border-border bg-popover p-1.5 text-popover-foreground shadow-lg">
          {showEmptyHeader && (
            <li className="flex items-center justify-between px-3 pb-1 pt-1.5 text-footnote font-semibold text-muted-foreground" role="presentation">
              <span>{t('search.recent')}</span>
              <button type="button" className="rounded-pill px-2 py-1 font-semibold text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                onMouseDown={e => e.preventDefault()} onClick={clearAllRecent}>{t('search.clear_history')}</button>
            </li>
          )}
          {rows.map((row, i) => (
            <li
              key={`${row.type}:${row.key || row.text}:${i}`}
              id={`${id}-opt-${i}`}
              role="option"
              aria-selected={active === i}
              className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 py-1.5', active === i && 'bg-accent')}
              onMouseDown={e => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(row)}
            >
              {row.type === 'SEARCH'
                ? (<><span className={OPT_IC}><Icon name="search"/></span><span className="min-w-0 flex-1 truncate text-callout font-semibold" dir="auto">{t('search.suggest.search_for', { query: row.text })}</span></>)
                : (
                  <>
                    <span className={OPT_IC}>
                      {row.type === 'PERSON' && row.avatarUrl
                        ? <Avatar size={32} src={assetUrl(row.avatarUrl)} initials={(row.text || '?').slice(0, 1)}/>
                        : <Icon name={ICON[row.type] || 'search'}/>}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-callout font-semibold" dir="auto">{row.text}</span>
                      {(row.subtitle || row.count > 0) && (
                        <span className="truncate text-footnote text-muted-foreground" dir="auto">{row.subtitle || t('search.suggest.posts_count', { count: row.count, countText: formatCount(row.count, lang) })}</span>
                      )}
                    </span>
                    <span className="flex-none text-xs text-muted-foreground">{t(`search.suggest.${row.type.toLowerCase()}`)}</span>
                    {row.type === 'RECENT' && onRemoveRecent && (
                      <button type="button" aria-label={t('search.remove_recent', { query: row.text })}
                        className="grid size-8 flex-none place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-3.5"
                        onMouseDown={e => e.preventDefault()}
                        onClick={(e) => { e.stopPropagation(); removeRecent(row.text) }}><Icon name="close"/></button>
                    )}
                  </>
                )}
            </li>
          ))}
          {busy && <li className="mx-2 my-1 h-0.5 overflow-hidden rounded-full bg-muted" role="presentation" aria-hidden="true"><i className="block h-full w-2/5 animate-pulse rounded-full bg-primary"/></li>}
          {!busy && term && items.length === 0 && <li className="px-3 py-2.5 text-sm text-muted-foreground" role="presentation">{t('search.suggest.none')}</li>}
        </ul>
      )}
    </div>
  )
}
