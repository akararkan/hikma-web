/* =========================================================
   GateHost — the sign-up gate (docs/guest/BRIEF.md 4.4) and the soft nudge (4.5). Mounted once by the guest shell.

   A visitor taps like, follow, comment… → lib/guest/requireAccount.js asks this host to open ONE sheet:
     · the text for the action, the one-line subtitle, then Create account (primary), Log in, Not now;
     · shadcn Dialog centred (max-w-sm) from 600 px up, shadcn Drawer below; dialog role, focus trap, the title is read first, focus goes
       back to the control that opened it, Esc / tap outside / Not now close it; buttons are 44 px or taller;
     · it never navigates on its own: Create account and Log in are the only ways out, and they write the intent first
       (guestStore.persistIntent → sessionStorage, 30 minutes). Closing any other way clears the intent.
   Everything is square (rounded-dialog is the token that says so) except the buttons. No yellow. Logical classes only.
   ========================================================= */
import React from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { Button } from '@/components/ui/button'
import { useIsMobile } from '@/hooks/use-mobile'
import { registerGateHost, gateClosed } from '../../lib/guest/requireAccount.js'
import { guestStore } from '../../lib/guest/guestStore.js'
import { reportLinkFor, isKind } from '../../lib/guest/reportForm.js'
import { useGuestText } from '../../lib/guestStrings.js'
import { useBusy } from '../../lib/update/useBusy.js'

export function GateHost() {
  const navigate = useNavigate()
  const { t } = useGuestText()
  const mobile = useIsMobile()
  const [request, setRequest] = React.useState(null)
  const [copy, setCopy] = React.useState('gate.generic')   // kept after close so the text does not blank while the sheet animates out
  const [reportTo, setReportTo] = React.useState(null)   // the "Report without an account" address, only for the report gate
  const requestRef = React.useRef(null)
  const openerRef = React.useRef(null)
  useBusy('gate', !!request)          // the guest sign-up sheet is open: no update prompt over it

  React.useEffect(() => registerGateHost({
    open: (r) => {
      /* The intent is built and held in memory the moment the sheet opens; the nudge has none. */
      if (r.action) guestStore.holdIntent(r.action, r.target, r.returnTo)
      openerRef.current = typeof document !== 'undefined' ? document.activeElement : null
      requestRef.current = r
      setCopy(r.copy)
      setReportTo(r.action === 'report' && isKind(r.target?.kind) ? reportLinkFor(r.target) : null)
      setRequest(r)
    },
  }), [])

  const finish = React.useCallback((keepIntent) => {
    const r = requestRef.current
    if (!r) return
    requestRef.current = null
    if (!keepIntent) guestStore.clearIntent()
    if (r.kind === 'nudge' && !keepIntent) guestStore.nudgeDismissed()
    setRequest(null)
    gateClosed(r)
  }, [])

  /* Esc, a tap outside, the close button and Not now all end here: nothing is remembered. */
  const dismiss = () => finish(false)
  const go = (to) => {
    /* Survives the code wait; "Log in" and "Create account" are the only ways it is kept. A tab or link that needs an account
       has no action to replay: only its way back is remembered. */
    if (requestRef.current?.kind === 'path') guestStore.saveReturn(requestRef.current.returnTo)
    else guestStore.persistIntent()
    finish(true)
    navigate(to)
  }

  const open = !!request
  /* Keep the last text while the sheet animates out, so it does not go blank before it is gone. */
  const text = t(copy)
  const actions = (
    <>
      <Button type="button" className="h-11 w-full cursor-pointer font-semibold" onClick={() => go('/signup')}>{t('gate.cta.signup')}</Button>
      <Button type="button" variant="secondary" className="h-11 w-full cursor-pointer font-semibold" onClick={() => go('/login')}>{t('gate.cta.login')}</Button>
      <Button type="button" variant="ghost" className="h-11 w-full cursor-pointer font-medium" onClick={dismiss}>{t('gate.cta.later')}</Button>
      {/* Report gate only: a plain link inside the sheet (D7). It never opens by itself; choosing it closes the sheet without keeping an intent. */}
      {copy === 'gate.report' && reportTo && (
        <Link to={reportTo} data-report-without-account="" className="flex min-h-11 items-center justify-center text-sm font-medium text-primary underline dark:text-foreground" onClick={dismiss}>{t('gate.reportAlt')}</Link>
      )}
    </>
  )
  const onOpenChange = (next) => { if (!next) dismiss() }
  /* Radix returns focus to whatever was focused when the sheet opened; the opener is also re-focused here in case that node was re-rendered. */
  const onCloseAutoFocus = (e) => {
    const el = openerRef.current
    if (el && typeof el.focus === 'function' && document.contains(el)) { e.preventDefault(); el.focus({ preventScroll: true }) }
  }

  if (mobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="nb" data-guest-gate="" onCloseAutoFocus={onCloseAutoFocus}>
          <DrawerHeader>
            <DrawerTitle className="text-lg">{text}</DrawerTitle>
            <DrawerDescription>{t('gate.title.sub')}</DrawerDescription>
          </DrawerHeader>
          <DrawerFooter className="pb-[max(1rem,env(safe-area-inset-bottom))]">{actions}</DrawerFooter>
        </DrawerContent>
      </Drawer>
    )
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="nb max-w-sm" data-guest-gate="" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle className="text-lg">{text}</DialogTitle>
          <DialogDescription>{t('gate.title.sub')}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-col gap-2 sm:flex-col sm:justify-stretch">{actions}</DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default GateHost
