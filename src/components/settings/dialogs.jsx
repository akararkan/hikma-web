/* =========================================================
   Settings dialogs — the confirm and the prompt of the settings area, on shadcn.
   Same promise contract as components/Dialog.jsx, so a handler does not change:
     const ok = await uiConfirm({ title, message, confirmLabel, danger, icon })   → true | false
     const v  = await uiPrompt({ title, message, label, placeholder, inputType, initial, multiline })  → string | null
   · confirm  → AlertDialog (a destructive one opens with focus on Cancel)
   · prompt   → Dialog from 600 px, Drawer below
   <SettingsDialogHost/> is mounted by SettingsPage. When it is not on screen (a settings helper called from
   another page) both helpers hand over to the app-wide dialog, so no flow is ever left without an answer.
   A typed value lives in this component's state only and is dropped when the dialog closes; nothing is logged.
   ========================================================= */
/* eslint-disable react-refresh/only-export-components */
import React from 'react'
import { uiConfirm as appConfirm, uiPrompt as appPrompt } from '../Dialog.jsx'
import { Icon } from '../ui.jsx'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'

let openFn = null
let seq = 0

export function uiConfirm(opts = {}) {
  if (!openFn) return appConfirm(opts)
  return new Promise(resolve => openFn({ id: ++seq, type: 'confirm', resolve, ...opts }))
}

export function uiPrompt(opts = {}) {
  if (!openFn) return appPrompt(opts)
  return new Promise(resolve => openFn({ id: ++seq, type: 'prompt', resolve, ...opts }))
}

/** True from 600 px (the `sm` breakpoint): a centred dialog; below it a bottom drawer. */
export function useMinWidth(px) {
  const query = `(min-width: ${px / 16}rem)`
  const [on, setOn] = React.useState(() => typeof window === 'undefined' || window.matchMedia(query).matches)
  React.useEffect(() => {
    const mq = window.matchMedia(query)
    const sync = () => setOn(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [query])
  return on
}

function HeadIcon({ name, danger }) {
  return (
    <span className={cn('grid size-10 flex-none place-items-center rounded-full [&_.ico]:size-5',
      danger ? 'bg-danger-soft text-danger' : 'bg-accent text-accent-foreground')}>
      <Icon name={name}/>
    </span>
  )
}

function ConfirmDialog({ dlg, onClose }) {
  const { title, message, confirmLabel, cancelLabel, danger, icon } = dlg
  /* The answer is given the moment a button is pressed; the host then unmounts this dialog. */
  const finish = onClose
  return (
    <AlertDialog open onOpenChange={(o) => { if (!o) finish(false) }}>
      <AlertDialogContent
        onOpenAutoFocus={(e) => {
          /* A destructive confirm starts on Cancel (the AlertDialog default); a plain one starts on its action. */
          if (danger) return
          e.preventDefault()
          e.currentTarget.querySelector('[data-nbs-ok]')?.focus()
        }}>
        <AlertDialogHeader>
          <div className="flex items-start gap-3 text-start">
            <HeadIcon name={icon || (danger ? 'flag' : 'check')} danger={danger}/>
            <div className="min-w-0 flex-1 pt-1">
              <AlertDialogTitle>{title || 'Confirm'}</AlertDialogTitle>
              {message
                ? <AlertDialogDescription className="mt-1.5">{message}</AlertDialogDescription>
                : <AlertDialogDescription className="sr-only">{title || 'Confirm'}</AlertDialogDescription>}
            </div>
          </div>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => finish(false)}>{cancelLabel || 'Cancel'}</AlertDialogCancel>
          <AlertDialogAction data-nbs-ok variant={danger ? 'destructive' : 'default'} onClick={() => finish(true)}>
            {confirmLabel || 'Confirm'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function PromptDialog({ dlg, onClose }) {
  const { title, message, label, initial, confirmLabel, cancelLabel, danger, icon, placeholder, multiline, inputType } = dlg
  const wide = useMinWidth(600)
  const [value, setValue] = React.useState(initial != null ? String(initial) : '')
  const fid = React.useId()
  const disabled = !value.trim() && initial == null
  const finish = onClose
  const submit = (e) => { e.preventDefault(); if (!disabled) finish(value) }
  const heading = title || 'Enter a value'

  const field = (
    <div className="flex flex-col gap-1.5">
      {label && <Label htmlFor={fid}>{label}</Label>}
      {multiline ? (
        <Textarea id={fid} autoFocus className="min-h-28" value={value} placeholder={placeholder || ''}
          aria-label={label ? undefined : heading}
          onChange={e => setValue(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); finish(value) } }}/>
      ) : (
        <Input id={fid} autoFocus className="h-11" type={inputType || 'text'} value={value} placeholder={placeholder || ''}
          aria-label={label ? undefined : heading}
          autoComplete={inputType === 'password' ? 'current-password' : 'off'}
          onChange={e => setValue(e.target.value)}/>
      )}
    </div>
  )
  const actions = (
    <>
      <Button type="button" variant="outline" onClick={() => finish(null)}>{cancelLabel || 'Cancel'}</Button>
      <Button type="submit" variant={danger ? 'destructive' : 'default'} disabled={disabled}>{confirmLabel || 'OK'}</Button>
    </>
  )
  const onOpenChange = (o) => { if (!o) finish(null) }

  if (!wide) {
    return (
      <Drawer open onOpenChange={onOpenChange}>
        <DrawerContent>
          <form onSubmit={submit} className="nb flex flex-col">
            <DrawerHeader className="text-start">
              <DrawerTitle>{heading}</DrawerTitle>
              {message ? <DrawerDescription>{message}</DrawerDescription> : <DrawerDescription className="sr-only">{heading}</DrawerDescription>}
            </DrawerHeader>
            <div className="px-4">{field}</div>
            <DrawerFooter className="flex-row justify-end">{actions}</DrawerFooter>
          </form>
        </DrawerContent>
      </Drawer>
    )
  }
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="nb flex flex-col gap-4">
          <DialogHeader>
            <div className="flex items-start gap-3 text-start">
              <HeadIcon name={icon || (danger ? 'flag' : 'compose')} danger={danger}/>
              <div className="min-w-0 flex-1 pt-1">
                <DialogTitle>{heading}</DialogTitle>
                {message
                  ? <DialogDescription className="mt-1.5">{message}</DialogDescription>
                  : <DialogDescription className="sr-only">{heading}</DialogDescription>}
              </div>
            </div>
          </DialogHeader>
          {field}
          <DialogFooter>{actions}</DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function SettingsDialogHost() {
  const [stack, setStack] = React.useState([])
  const stackRef = React.useRef(stack)
  React.useEffect(() => { stackRef.current = stack }, [stack])

  React.useEffect(() => {
    openFn = (dlg) => setStack(s => [...s, dlg])
    return () => {
      openFn = null
      /* Leaving Settings with a dialog open: answer "cancelled" so no handler waits for ever. */
      stackRef.current.forEach(d => d.resolve(d.type === 'prompt' ? null : false))
    }
  }, [])

  if (!stack.length) return null
  const top = stack[stack.length - 1]
  const close = (result) => {
    setStack(s => s.filter(d => d.id !== top.id))
    top.resolve(result)
  }
  return top.type === 'prompt'
    ? <PromptDialog key={top.id} dlg={top} onClose={close}/>
    : <ConfirmDialog key={top.id} dlg={top} onClose={close}/>
}
