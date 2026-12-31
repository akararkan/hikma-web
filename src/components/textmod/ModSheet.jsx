/* =========================================================
   ModSheet — the one shell the text-moderation sheets share (nudge, appeal, care card).

     · shadcn Dialog, centred, from 600 px up; shadcn Drawer from the bottom below it (the GateHost pattern);
     · role="alertdialog" when asked (the nudge): focus moves to the TITLE (tabIndex -1), not to a button, so a screen reader reads it
       first and "Edit" is the first thing Tab reaches; Esc and a tap outside close it the SAFE way (the caller maps close to Edit);
     · on a phone the sheet is lifted above the on-screen keyboard (visualViewport), so the composer text stays visible behind it;
     · radius is the 6 px dialog token (rounded-dialog), buttons are the round pill of the app, logical (start/end) classes only;
     · no slide when the reader asked for reduced motion (globals.css already zeroes every animation; the classes below say it too);
     · useBusy('moderation') keeps the app-update prompt away while it is open.
   Focus goes back to whatever was focused when it opened (the composer's text field), so the keyboard comes back with it.
   ========================================================= */
import React from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { useIsMobile } from '@/hooks/use-mobile'
import { useBusy } from '../../lib/update/useBusy.js'
import { useKeyboardInset } from '../../lib/textmod/useKeyboardInset.js'
import { cn } from '@/lib/utils'

/* Above the compose modal (plain overlay at --z-modal 1300) and the toasts (1400): a shadcn dialog's own z-50 left "Ask for a review"
   hidden UNDER the composer that raised it. */
const LIFT = 'z-[1510]'
const LIFT_OVERLAY = 'z-[1500]'

const MOTION = 'motion-reduce:animate-none motion-reduce:transition-none motion-reduce:duration-0'

export function ModSheet({ open, onOpenChange, title, description, children, alert = false, name, className = '' }) {
  const mobile = useIsMobile()
  const openerRef = React.useRef(null)
  const titleRef = React.useRef(null)
  const inset = useKeyboardInset(open && mobile)
  useBusy('moderation', open)
  /* A layout effect runs before Radix's focus scope (a passive effect) moves focus into the sheet, so this still sees the composer. */
  React.useLayoutEffect(() => { if (open) openerRef.current = document.activeElement }, [open])

  const onOpenAutoFocus = (e) => { e.preventDefault(); titleRef.current?.focus({ preventScroll: true }) }
  const onCloseAutoFocus = (e) => {
    const el = openerRef.current
    openerRef.current = null
    if (el && typeof el.focus === 'function' && document.contains(el)) { e.preventDefault(); el.focus({ preventScroll: true }) }
  }
  const common = { 'data-textmod-sheet': name || '', onOpenAutoFocus, onCloseAutoFocus, ...(alert ? { role: 'alertdialog' } : {}) }

  if (mobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent data-textmod-sheet overlayClassName={LIFT_OVERLAY} className={cn('nb', MOTION, LIFT, className)} style={inset ? { bottom: inset } : undefined} {...common}>
          <DrawerHeader className="pb-2">
            <DrawerTitle ref={titleRef} tabIndex={-1} className="text-[17px] leading-snug outline-none">{title}</DrawerTitle>
            {description ? <DrawerDescription className="text-[15px]">{description}</DrawerDescription> : <DrawerDescription className="sr-only">{title}</DrawerDescription>}
          </DrawerHeader>
          <div className="flex flex-col gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] overflow-y-auto">{children}</div>
        </DrawerContent>
      </Drawer>
    )
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} overlayClassName={LIFT_OVERLAY} className={cn('nb max-w-sm', MOTION, LIFT, className)} {...common}>
        <DialogHeader>
          <DialogTitle ref={titleRef} tabIndex={-1} className="text-[17px] leading-snug outline-none">{title}</DialogTitle>
          {description ? <DialogDescription className="text-[15px]">{description}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
        </DialogHeader>
        <div className="flex flex-col gap-2">{children}</div>
      </DialogContent>
    </Dialog>
  )
}
