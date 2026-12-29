/* =========================================================
   Create hub (Create-flow brief §3.2): a compact chooser with at most four rows — Post, Reel, Story, and (only when one
   exists) Resume draft. It remembers nothing; it is only a chooser. Opened from anywhere with openCreateHub()
   (lib/openCreate.js): the shell's Create button, the "Your story" bubble, the profile +, empty states — and at /create.

   Shell: a shadcn Dialog from 600 px, a Drawer below (docs/web/PORT_GUIDE.md rule 8). Focus lands on the first row,
   Up/Down move between rows, Escape / the scrim / the Close button dismiss, focus returns to the opener.

   One flow at a time (§3.4 rule 4): when another flow is in progress, choosing a different one asks what to do with the
   first — continue it, keep it as a draft and start the new one, or discard it.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '../ui.jsx'
import { cn } from '@/lib/utils'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useMinWidth } from '../settings/dialogs.jsx'
import { TextButton } from './stepParts.jsx'
import { useCreateText } from '../../lib/createStrings.js'
import { useDraftCount, useJobs, usePublisher } from '../../hooks/usePublish.js'
import { flowRoute, firstStep } from '../../lib/create/flow.js'
import { OPEN_CREATE_EVENT, draftsChanged } from '../../lib/create/openCreate.js'
import { openCompose } from '../../lib/openCompose.js'
import { analytics } from '../../lib/publish/service.js'
import { isActive } from '../../lib/publish/states.js'

const ROWS = [
  { kind: 'POST', icon: 'image', title: 'createPost', help: 'createPostHelp' },
  { kind: 'REEL', icon: 'reels', title: 'createReel', help: 'createReelHelp' },
  { kind: 'STORY', icon: 'compose', title: 'createStory', help: 'createStoryHelp' },
]

/** Names only, never content — the same events the sheet version of the hub sent (lib/publish/service.js listens). */
const hubEvent = (type, detail) => { try { window.dispatchEvent(new CustomEvent('ika:sheet-event', { detail: { type, name: 'create_hub', ...detail } })) } catch { /* no window */ } }

function HubRow({ icon, title, help, onClick, badge }) {
  return (
    <li>
      <button type="button" data-hub-row onClick={onClick}
        className="flex min-h-[4.5rem] w-full cursor-pointer items-center gap-4 rounded-xl px-3 py-3 text-start outline-none transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
        <span className="grid size-12 flex-none place-items-center rounded-xl bg-accent text-accent-foreground [&_.ico]:size-6" aria-hidden="true"><Icon name={icon}/></span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b className="text-lg font-semibold leading-tight text-foreground">{title}</b>
          <small className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{help}</small>
        </span>
        {badge ? <span className="grid h-6 min-w-6 flex-none place-items-center rounded-pill bg-primary px-1.5 text-xs font-bold tabular-nums text-primary-foreground">{badge}</span> : null}
        <span className="flex-none text-muted-foreground rtl:-scale-x-100 [&_.ico]:size-4" aria-hidden="true"><Icon name="chevright"/></span>
      </button>
    </li>
  )
}

/** Asked when a different flow is already in progress. */
function ConflictDialog({ active, wanted, onContinue, onKeep, onDiscard, onClose }) {
  const { t } = useCreateText()
  const kindLabel = t(ROWS.find(r => r.kind === active.kind)?.title || 'createPost')
  return (
    <AlertDialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('continueDraftTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{t('flowBusy', { kind: kindLabel.toLowerCase() })}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="flex-col-reverse gap-2 sm:flex-row sm:flex-wrap">
          <AlertDialogCancel variant="ghost" className="text-danger hover:text-danger" onClick={onDiscard}>{t('discard')}</AlertDialogCancel>
          <AlertDialogCancel onClick={onKeep}>{t('saveDraft')} · {t(ROWS.find(r => r.kind === wanted)?.title || 'createPost')}</AlertDialogCancel>
          <AlertDialogAction onClick={onContinue}>{t('continueDraft')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** `leave()` closes the hub because a destination was chosen (no "dismissed" navigation). */
function Hub({ leave }) {
  const { t } = useCreateText()
  const nav = useNavigate()
  const pub = usePublisher()
  const drafts = useDraftCount()
  const jobs = useJobs()
  const [conflict, setConflict] = React.useState(null)

  React.useEffect(() => { analytics.track('create_hub_opened') }, [])

  const start = (kind) => {
    leave()
    analytics.track('create_flow_started', { kind })
    nav(flowRoute(kind, firstStep(kind)))
  }
  const choose = (kind) => {
    const act = pub?.drafts.activeFlow()
    if (act?.draftId && act.kind && pub.drafts.has(act.draftId) && act.kind !== kind) { setConflict({ active: act, wanted: kind }); return }
    // The same kind in progress simply continues.
    start(kind)
  }
  const resume = () => { leave(); nav('/create/drafts') }
  /* Up / Down (and Home / End) walk the rows; Tab still reaches everything. */
  const onKeyDown = (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const rows = [...e.currentTarget.querySelectorAll('[data-hub-row]')]
    const i = rows.indexOf(document.activeElement)
    if (i < 0) return
    e.preventDefault()
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
    rows[next]?.focus()
  }

  return (
    <>
      <ul className="flex flex-col gap-1" onKeyDown={onKeyDown}>
        {ROWS.map(r => <HubRow key={r.kind} icon={r.icon} title={t(r.title)} help={t(r.help)} onClick={() => choose(r.kind)}/>)}
        {drafts > 0 && <HubRow icon="clock" title={t('createResumeDraft')} help={t('createResumeDraftHelp', { n: drafts }, drafts)} badge={drafts} onClick={resume}/>}
      </ul>
      {/* Text posts, voice notes and questions keep the classic composer (they are not a media flow); a link, not a fifth row. */}
      <div className="mt-2 flex flex-col items-start gap-1 border-t border-separator px-3 pt-3">
        <TextButton data-hub-more className="min-h-11 gap-2 text-start" onClick={() => { leave(); openCompose('TEXT') }}>
          <span className="grid size-5 flex-none place-items-center [&_.ico]:size-4" aria-hidden="true"><Icon name="feather"/></span>{t('createMore')}
        </TextButton>
        {jobs.some(j => isActive(j.state)) && (
          <TextButton className="min-h-11 gap-2" onClick={() => { leave(); nav('/create/uploads') }}>
            <span className="grid size-5 flex-none place-items-center [&_.ico]:size-4" aria-hidden="true"><Icon name="upload"/></span>{t('createUploads')}
          </TextButton>
        )}
      </div>
      {conflict && (
        <ConflictDialog {...conflict} onClose={() => setConflict(null)}
          onContinue={() => { setConflict(null); leave(); nav(flowRoute(conflict.active.kind, firstStep(conflict.active.kind))) }}
          onKeep={() => { pub.drafts.clearActiveFlow(); draftsChanged(); setConflict(null); start(conflict.wanted) }}
          onDiscard={async () => { if (conflict.active.draftId) await pub.drafts.remove(conflict.active.draftId); pub.drafts.clearActiveFlow(); draftsChanged(); setConflict(null); start(conflict.wanted) }}/>
      )}
    </>
  )
}

/** `onClose` runs when the hub is DISMISSED (Escape, scrim, Close). `onPicked` runs when a row was chosen — it defaults to
 *  `onClose`; the /create route passes a no-op, because there the chosen row's navigation is what takes the hub away. */
export function CreateHub({ onClose, onPicked }) {
  const { t } = useCreateText()
  const wide = useMinWidth(600)
  const left = React.useRef(false)
  React.useEffect(() => { hubEvent('sheet_opened') }, [])
  const leave = () => { if (left.current) return; left.current = true; hubEvent('sheet_dismissed', { method: 'result' }); (onPicked || onClose)?.() }
  const onOpenChange = (o) => { if (o || left.current) return; left.current = true; hubEvent('sheet_dismissed', { method: 'close' }); onClose?.() }
  const firstRow = (e) => { e.preventDefault(); e.currentTarget.querySelector('[data-hub-row]')?.focus() }

  if (!wide) {
    return (
      <Drawer open onOpenChange={onOpenChange}>
        <DrawerContent data-create-hub onOpenAutoFocus={firstRow} className="rounded-t-dialog bg-popover text-popover-foreground">
          <div className="nb flex flex-col px-2 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <DrawerHeader className="px-3 text-start">
              <DrawerTitle data-hub-title className="text-xl font-bold">{t('createTitle')}</DrawerTitle>
              <DrawerDescription className="sr-only">{t('createTitle')}</DrawerDescription>
            </DrawerHeader>
            <Hub leave={leave}/>
          </div>
        </DrawerContent>
      </Drawer>
    )
  }
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent data-create-hub onOpenAutoFocus={firstRow} className={cn('gap-0 rounded-dialog bg-popover p-3 text-popover-foreground sm:max-w-[28rem]')}>
        <div className="nb flex flex-col">
          <DialogHeader className="px-3 pb-3 pt-2 text-start">
            <DialogTitle data-hub-title className="text-xl font-bold">{t('createTitle')}</DialogTitle>
            <DialogDescription className="sr-only">{t('createTitle')}</DialogDescription>
          </DialogHeader>
          <Hub leave={leave}/>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Mounted once in the shell: listens for openCreateHub() and shows the hub. */
export function CreateHubHost() {
  const [open, setOpen] = React.useState(false)
  React.useEffect(() => {
    const on = () => setOpen(true)
    window.addEventListener(OPEN_CREATE_EVENT, on)
    return () => window.removeEventListener(OPEN_CREATE_EVENT, on)
  }, [])
  return open ? <CreateHub onClose={() => setOpen(false)}/> : null
}
