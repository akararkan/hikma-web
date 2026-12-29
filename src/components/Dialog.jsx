/* =========================================================
   Dialog — the in-app replacement for window.prompt / window.confirm. Promise-based, so any handler can:
     const url = await uiPrompt({ title, label, initial })
     const ok  = await uiConfirm({ title, message, danger })
   The <DialogHost/> at app root listens for open requests and stacks dialogs (several can be queued; Esc dismisses
   the top one).

   Built on the shadcn / Radix dialog parts: a centred dialog from 600 px, a bottom drawer below (the old one was a
   sheet on phones too). Radix gives the focus trap, focus return to the opener, Escape and the title / description
   wiring; the backdrop closes as before (so a confirm is a Dialog with role="alertdialog", not an AlertDialog,
   which would refuse the backdrop).

   Two things are kept from the old host on purpose, because other code relies on them:
     · the scrim still carries the class `dlg-overlay` — FollowListModal and the Create page look for it to know a
       confirm is open — and with it the old layer (--z-modal + 10), so a confirm raised from an AppSheet, the
       story viewer or a lightbox still lands on top of it;
     · the answers: prompt → string | null, confirm → true | false; Esc / backdrop / Cancel / ✕ all answer "cancel".

   <ModalShell/> is the same frame for other app-wide dialogs (feed/FeedDialogs.jsx).
   ========================================================= */
/* eslint-disable react-refresh/only-export-components */
import React from 'react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { Drawer as DrawerPrimitive } from 'vaul'
import { Icon } from './ui.jsx'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'

/* Module-level "openFn" is set by the DialogHost when mounted.
   The helpers below dispatch through it. If no host is mounted
   they fall back to the native dialogs so we never wedge a flow. */
let openFn = null
let seq = 0

export function uiPrompt(opts = {}) {
  return new Promise(resolve => {
    if (openFn) openFn({ id: ++seq, type: 'prompt', resolve, ...opts })
    else resolve(window.prompt(opts.title || opts.label || '', opts.initial || ''))
  })
}

export function uiConfirm(opts = {}) {
  return new Promise(resolve => {
    if (openFn) openFn({ id: ++seq, type: 'confirm', resolve, ...opts })
    else resolve(window.confirm(opts.message || opts.title || 'Are you sure?'))
  })
}

export function DialogHost() {
  const [stack, setStack] = React.useState([])

  React.useEffect(() => {
    openFn = (dlg) => setStack(s => [...s, dlg])
    return () => { openFn = null }
  }, [])

  if (!stack.length) return null
  const top = stack[stack.length - 1]
  const close = (result) => {
    setStack(s => s.filter(d => d.id !== top.id))
    top.resolve(result)
  }
  return <DialogModal key={top.id} dlg={top} onClose={close}/>
}

/* ---------- the frame ---------- */

/** True from 600 px (the `sm` breakpoint): a centred dialog; below it a bottom drawer. */
function useWide() {
  const query = '(min-width: 37.5rem)'
  const [on, setOn] = React.useState(() => typeof window === 'undefined' || window.matchMedia(query).matches)
  React.useEffect(() => {
    const mq = window.matchMedia(query)
    const sync = () => setOn(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])
  return on
}

/* Above the scrim, which sits on the old dialog layer (see the header note). */
const LAYER = 'z-[calc(var(--z-modal,1300)+11)]'
const SCRIM = 'dlg-overlay'

/**
 * The shared dialog frame: icon, title, optional description, scrolling body, optional footer.
 *
 * @param {object}   p
 * @param {string}   p.title
 * @param {React.ReactNode} [p.description]  wired as the dialog's description; without it the title stands in (screen readers only)
 * @param {string}  [p.icon]          an Icon name for the round badge beside the title
 * @param {boolean} [p.danger]        marks a destructive dialog (red badge)
 * @param {boolean} [p.alert]         role="alertdialog" — a question that needs an answer
 * @param {string}  [p.initialFocus]  selector inside the dialog to focus on open; without it the dialog itself takes focus
 * @param {React.ReactNode} [p.footer]
 * @param {() => void} p.onClose      Escape, the backdrop, the ✕ and a drawer swipe
 * @param {string}  [p.className]     extra classes for the dialog box (width)
 */
export function ModalShell({ title, description, icon, danger, alert, initialFocus, footer, onClose, className, children }) {
  const wide = useWide()
  const P = wide ? DialogPrimitive : DrawerPrimitive
  const onOpenChange = (o) => { if (!o) onClose() }
  const focusIn = (e) => {
    e.preventDefault()
    const box = e.currentTarget
    const target = (initialFocus && box.querySelector(initialFocus)) || box
    target.focus?.()
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') target.select?.()
  }

  const inner = (
    <>
      <div className="flex flex-none items-start gap-3 px-5 pt-5 text-start">
        {icon && (
          <span aria-hidden="true" className={cn('grid size-10 flex-none place-items-center rounded-full [&_.ico]:size-5',
            danger ? 'bg-danger-soft text-danger' : 'bg-accent text-accent-foreground')}>
            <Icon name={icon}/>
          </span>
        )}
        <div className={cn('min-w-0 flex-1', icon && 'pt-1.5')}>
          <P.Title className="text-lg font-semibold leading-snug text-foreground [overflow-wrap:anywhere]">{title}</P.Title>
          {description
            ? <P.Description className="mt-1.5 text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{description}</P.Description>
            : <P.Description className="sr-only">{title}</P.Description>}
        </div>
        {wide && (
          <P.Close aria-label="Close"
            className="-me-1.5 -mt-1 grid size-9 flex-none cursor-pointer place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-4">
            <Icon name="close"/>
          </P.Close>
        )}
      </div>
      {children != null && children !== false && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-1 pt-4">{children}</div>
      )}
      {footer
        ? <div className="flex flex-none items-center justify-end gap-2 px-5 pb-5 pt-4 max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))] max-sm:[&>button]:h-11 max-sm:[&>button]:flex-1">{footer}</div>
        : <div className="h-5 flex-none max-sm:h-[calc(1.25rem+env(safe-area-inset-bottom))]"/>}
    </>
  )

  if (!wide) {
    return (
      <DrawerPrimitive.Root open onOpenChange={onOpenChange}>
        <DrawerPrimitive.Portal>
          <DrawerPrimitive.Overlay className={SCRIM}/>
          <DrawerPrimitive.Content role={alert ? 'alertdialog' : 'dialog'} onOpenAutoFocus={focusIn}
            className={cn('nb nb-dialog fixed inset-x-0 bottom-0 flex max-h-[92dvh] flex-col rounded-t-dialog border-t border-border bg-popover text-popover-foreground shadow-lg outline-none', LAYER, className)}>
            <div aria-hidden="true" className="mx-auto mt-2.5 h-1 w-10 flex-none rounded-full bg-border"/>
            {inner}
          </DrawerPrimitive.Content>
        </DrawerPrimitive.Portal>
      </DrawerPrimitive.Root>
    )
  }
  return (
    <DialogPrimitive.Root open onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={SCRIM}/>
        <DialogPrimitive.Content role={alert ? 'alertdialog' : 'dialog'} onOpenAutoFocus={focusIn}
          className={cn('nb nb-dialog fixed start-[50%] top-[50%] flex max-h-[calc(100dvh-2.5rem)] w-full max-w-[min(28rem,calc(100%-2rem))] translate-x-[-50%] translate-y-[-50%] flex-col rounded-dialog border border-border bg-popover text-popover-foreground shadow-lg outline-none duration-200 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 rtl:-translate-x-[-50%]', LAYER, className)}>
          {inner}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

/* ---------- confirm / prompt ---------- */

function DialogModal({ dlg, onClose }) {
  const { type, title, message, label, initial, confirmLabel, cancelLabel, danger, icon, placeholder, multiline, inputType } = dlg
  const [value, setValue] = React.useState(initial != null ? String(initial) : '')
  const fid = React.useId()

  const prompt = type === 'prompt'
  const cancelResult = prompt ? null : false
  const confirmResult = prompt ? value : true
  const heading = title || (prompt ? 'Enter a value' : 'Confirm')
  const headIcon = icon || (danger ? 'flag' : prompt ? 'compose' : 'check')
  const submitDisabled = prompt && !value.trim() && initial == null

  return (
    <ModalShell
      title={heading}
      description={message}
      icon={headIcon}
      danger={danger}
      alert={!prompt}
      /* A prompt starts in its field. A danger confirm starts on CANCEL so a stray Enter can't perform the
         destructive act; a plain confirm starts on OK. */
      initialFocus={prompt ? '[data-dlg-field]' : danger ? '[data-dlg-cancel]' : '[data-dlg-ok]'}
      onClose={() => onClose(cancelResult)}
      footer={
        <>
          <Button type="button" variant="outline" data-dlg-cancel onClick={() => onClose(cancelResult)}>
            {cancelLabel || 'Cancel'}
          </Button>
          <Button type="button" variant={danger ? 'destructive' : 'default'} data-dlg-ok disabled={submitDisabled}
            onClick={() => onClose(confirmResult)}>
            {confirmLabel || (prompt ? 'OK' : 'Confirm')}
          </Button>
        </>
      }>
      {prompt && (
        <div className="flex flex-col gap-2 pb-1">
          {label && <Label htmlFor={fid}>{label}</Label>}
          {multiline ? (
            <Textarea
              id={fid}
              data-dlg-field
              className="min-h-28 max-sm:text-base"
              value={value}
              aria-label={label ? undefined : heading}
              onChange={e => setValue(e.target.value)}
              placeholder={placeholder || ''}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onClose(value) } }}
            />
          ) : (
            <Input
              id={fid}
              data-dlg-field
              className="h-11 max-sm:text-base"
              type={inputType || 'text'}
              value={value}
              aria-label={label ? undefined : heading}
              onChange={e => setValue(e.target.value)}
              placeholder={placeholder || ''}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); onClose(value) } }}
            />
          )}
        </div>
      )}
    </ModalShell>
  )
}
