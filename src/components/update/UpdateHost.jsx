/* =========================================================
   <UpdateHost/> — the web update prompt, mounted ONCE at the router root (App.jsx) so it covers the member shell, the
   guest shell and the sign-in / sign-up pages alike (docs/update/WEB.md).
   It owns no rules: the controller (lib/update/updateWeb.js) decides, this shows what it says:
     soft  → <UpdateToast/>   force → <ForceDialog/>   none → nothing.
   Busy signals it contributes itself: the sign-in / sign-up pages (by address) and a running upload (the publish queue).
   Others come from the components that own them (recording, camera, the create flows, the guest sign-up sheet) and from
   the page itself (an unsent text). Development builds never prompt: the controller never starts.
   ========================================================= */
import React from 'react'
import { useLocation } from 'react-router-dom'
import { webUpdater } from '../../lib/update/runtime.js'
import { installChunkGuard } from '../../lib/update/chunkGuard.js'
import { isAuthPath } from '../../lib/update/busy.js'
import { useBusy } from '../../lib/update/useBusy.js'
import { useJobs } from '../../hooks/usePublish.js'
import { isRunning } from '../../lib/publish/states.js'
import { ForceDialog } from './ForceDialog.jsx'
import { QuietBoundary } from './ChunkBoundary.jsx'

/* The toast (and Sonner with it) is loaded only when a soft prompt is actually due, so a page that is up to date pays nothing.
   The force dialog is NOT lazy on purpose: it is what must still work when a lazy file cannot be fetched. */
const UpdateToast = React.lazy(() => import('./UpdateToast.jsx').then(m => ({ default: m.UpdateToast })))

const RECHECK_MS = 10_000
const SERVER = { mode: 'none', reason: null, target: null }

export function UpdateHost() {
  const updater = webUpdater()
  const snap = React.useSyncExternalStore(updater.subscribe, updater.getSnapshot, () => SERVER)
  const { pathname } = useLocation()
  const uploading = useJobs().some(j => isRunning(j.state))

  useBusy('auth', isAuthPath(pathname))
  useBusy('uploading', uploading)

  React.useEffect(() => {
    updater.start()
    const stopGuard = installChunkGuard(() => updater.onChunkError())
    // The page can become "not busy" without any signal (a message sent, a text cleared): look again now and then.
    const id = setInterval(() => updater.recheck(), RECHECK_MS)
    return () => { clearInterval(id); stopGuard(); updater.stop() }
  }, [updater])

  React.useEffect(() => { updater.recheck() }, [updater, pathname, uploading])

  return (
    <>
      {snap.mode === 'soft' && (
        <QuietBoundary>
          <React.Suspense fallback={null}>
            <UpdateToast open onRefresh={updater.refresh} onLater={updater.later} />
          </React.Suspense>
        </QuietBoundary>
      )}
      {snap.mode === 'force' && <ForceDialog onRefresh={updater.refresh} />}
    </>
  )
}
