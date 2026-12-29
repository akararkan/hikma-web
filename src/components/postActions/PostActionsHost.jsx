/* =========================================================
   The always-mounted host of the post actions (docs/post-actions): ONE shadcn AlertDialog (delete, discard, delete forever)
   whose focus starts on Cancel, ONE Sonner toaster for the Undo toast (its own id, so the update prompt's single-toast
   host and this one never fight), and the edit dialog (loaded when first needed). Mounted once in Layout.
   ========================================================= */
import React from 'react'
import { Toaster } from '@/components/ui/sonner'
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { getAlert, settleAlert, subscribeAlert } from '../../lib/postActions/alerts.js'
import { EDIT_EVENT, TOASTER_ID } from '../../lib/postActions/runtime.js'

const EditPostDialog = React.lazy(() => import('./EditPostDialog.jsx'))

function AlertHost() {
  const cur = React.useSyncExternalStore(subscribeAlert, getAlert, getAlert)
  const o = cur?.opts
  const settled = React.useRef(false)
  React.useEffect(() => { settled.current = false }, [cur])
  const done = (v) => { if (settled.current) return; settled.current = true; settleAlert(v) }
  return (
    <AlertDialog open={!!cur} onOpenChange={(open) => { if (!open) done(false) }}>
      {cur && (
        <AlertDialogContent className="rounded-dialog" data-post-alert
          onCloseAutoFocus={(e) => { const t = cur.opener; if (t && t.isConnected) { e.preventDefault(); t.focus() } }}>
          <AlertDialogHeader>
            <AlertDialogTitle>{o.title}</AlertDialogTitle>
            <AlertDialogDescription className={o.message ? undefined : 'sr-only'}>{o.message || o.title}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="cursor-pointer" data-alert-cancel>{o.cancelLabel || 'Cancel'}</AlertDialogCancel>
            <AlertDialogAction variant={o.danger ? 'destructive' : 'default'} className="cursor-pointer" data-alert-ok onClick={() => done(true)}>{o.confirmLabel || 'OK'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  )
}

export function PostActionsHost() {
  const [editing, setEditing] = React.useState(null)
  React.useEffect(() => {
    const h = (e) => { const p = e.detail?.post; if (p) setEditing(p) }
    window.addEventListener(EDIT_EVENT, h)
    return () => window.removeEventListener(EDIT_EVENT, h)
  }, [])
  return (
    <>
      <AlertHost/>
      <Toaster id={TOASTER_ID} position="bottom-center" visibleToasts={3} duration={10000}
        mobileOffset={{ bottom: 'calc(76px + env(safe-area-inset-bottom))' }}/>
      {editing && (
        <React.Suspense fallback={null}>
          <EditPostDialog seed={editing} onClose={() => setEditing(null)}/>
        </React.Suspense>
      )}
    </>
  )
}
