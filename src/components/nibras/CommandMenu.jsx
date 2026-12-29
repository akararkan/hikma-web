/* ⌘K / Ctrl+K / "/" — the command menu (brief §9): jump to a page or hand the typed words to the search page.
   It never fetches by itself; real results live on /search, which owns the query life-cycle. Also hosts the "?" shortcut list. */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Icon } from '../ui.jsx'
import { useShellText } from '../../lib/shellStrings.js'

const typing = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))

/* J / K: move through the posts of whatever list is on screen (feed rows, question rows, paper rows). */
function stepPost(dir) {
  const rows = [...document.querySelectorAll('#nb-main article, #nb-main [data-nb-row]')].filter(n => n.offsetParent !== null)
  if (!rows.length) return
  const mid = window.innerHeight * 0.3
  let at = rows.findIndex(n => n === document.activeElement || n.contains(document.activeElement))
  if (at < 0) at = rows.findIndex(n => n.getBoundingClientRect().bottom > mid) - (dir > 0 ? 1 : 0)
  const next = rows[Math.max(0, Math.min(rows.length - 1, at + dir))]
  if (!next) return
  if (!next.hasAttribute('tabindex')) next.setAttribute('tabindex', '-1')
  next.focus({ preventScroll: true })
  next.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
}

export function CommandMenu({ open, onOpenChange, pages, onCreate }) {
  const { t } = useShellText()
  const navigate = useNavigate()
  const [q, setQ] = React.useState('')
  const [keys, setKeys] = React.useState(false)
  const pending = React.useRef(null)                 // "g" then a letter

  React.useEffect(() => { if (!open) setQ('') }, [open])

  React.useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); onOpenChange(!open); return }
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e.target) || document.querySelector('[role="dialog"],[role="alertdialog"]')) return
      if (e.key === '/') { e.preventDefault(); onOpenChange(true); return }
      if (e.key === '?') { e.preventDefault(); setKeys(true); return }
      const k = e.key.toLowerCase()
      if (pending.current === 'g') {
        pending.current = null
        const to = { h: '/', e: '/explore', m: '/chat', n: '/notifications' }[k]
        if (to) { e.preventDefault(); navigate(to) }
        return
      }
      if (k === 'g') { pending.current = 'g'; setTimeout(() => { pending.current = null }, 1200); return }
      if (k === 'j') { e.preventDefault(); stepPost(1) }
      else if (k === 'k') { e.preventDefault(); stepPost(-1) }
      else if (k === 'n') { e.preventDefault(); onCreate() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange, navigate, onCreate])

  const go = (to) => { onOpenChange(false); navigate(to) }
  const term = q.trim()
  const rows = [
    ['kSearch', ['⌘', 'K']], ['kSlash', ['/']], ['kNext', ['J']], ['kPrev', ['K']], ['kHome', ['G', 'H']], ['kExplore', ['G', 'E']],
    ['kChat', ['G', 'M']], ['kNotif', ['G', 'N']], ['kNew', ['N']], ['kHelp', ['?']], ['kClose', ['Esc']],
  ]

  return (
    <>
      <CommandDialog open={open} onOpenChange={onOpenChange} title={t('search')} description={t('cmdEmpty')}>
        <CommandInput value={q} onValueChange={setQ} placeholder={t('cmdPlaceholder')}/>
        <CommandList>
          <CommandEmpty>{t('cmdEmpty')}</CommandEmpty>
          {term && (
            <CommandGroup forceMount>
              <CommandItem forceMount value={'search ' + term} onSelect={() => go('/search?q=' + encodeURIComponent(term))}>
                <Icon name="search"/><span className="truncate"><bdi>{t('cmdSearchFor', { q: term })}</bdi></span>
              </CommandItem>
            </CommandGroup>
          )}
          <CommandGroup heading={t('cmdGo')}>
            {pages.map(p => (
              <CommandItem key={p.to} value={p.label} onSelect={() => go(p.to)}><Icon name={p.icon}/><span>{p.label}</span></CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator/>
          <CommandGroup heading={t('cmdActions')}>
            <CommandItem value={t('cmdNewPost')} onSelect={() => { onOpenChange(false); onCreate() }}><Icon name="compose"/><span>{t('cmdNewPost')}</span><CommandShortcut>N</CommandShortcut></CommandItem>
            <CommandItem value={t('cmdShortcuts')} onSelect={() => { onOpenChange(false); setKeys(true) }}><Icon name="settings"/><span>{t('cmdShortcuts')}</span><CommandShortcut>?</CommandShortcut></CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>

      <Dialog open={keys} onOpenChange={setKeys}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t('keysTitle')}</DialogTitle><DialogDescription>{t('keysSub')}</DialogDescription></DialogHeader>
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2.5 text-sm">
            {rows.map(([k, combo]) => (
              <React.Fragment key={k}>
                <dt className="text-foreground">{t(k)}</dt>
                <dd className="flex gap-1" dir="ltr">{combo.map(c => <kbd key={c} className="min-w-6 rounded-sm border border-border bg-muted px-1.5 py-0.5 text-center font-sans text-xs font-medium text-muted-foreground">{c}</kbd>)}</dd>
              </React.Fragment>
            ))}
          </dl>
        </DialogContent>
      </Dialog>
    </>
  )
}
