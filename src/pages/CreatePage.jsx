/* =========================================================
   /create — the Create hub route, the three step-by-step flows, the upload queue and drafts (Create-flow brief §3.3).

     /create                    the hub (a dialog; a drawer on phones) over a quiet page
     /create/post/pick|edit|layout|details
     /create/reel/record|edit|details
     /create/story/camera|edit|audience
     /create/uploads            the full upload queue
     /create/drafts             saved drafts

   The flow state lives above the step routes (FlowProvider), so Back keeps every choice; the step indicator runs
   right-to-left in RTL; Close at any step offers Save draft / Discard / Keep editing (nothing chosen → it just closes).
   ========================================================= */
import React from 'react'
import { Routes, Route, Navigate, useNavigate, useParams, useLocation } from 'react-router-dom'
import { showToast } from '../components/ui.jsx'
import { cn } from '@/lib/utils'
import { IconButton, PillButton } from '../components/create/stepParts.jsx'
import { api } from '../api/index.js'
import { Loader } from '../components/states.jsx'
import { AppSheet } from '../components/AppSheet.jsx'
import { CreateHub } from '../components/create/CreateHub.jsx'
import { FlowProvider } from '../components/create/FlowContext.jsx'
import { useFlow } from '../components/create/flowContext.js'
import { PickStep, EditStep, LayoutStep, DetailsStep } from '../components/create/postSteps.jsx'
import { ReelRecordStep, ReelEditStep, StoryCameraStep, StoryEditStep, StoryAudienceStep } from '../components/create/reelStorySteps.jsx'
import { UploadsPage } from './UploadsPage.jsx'
import { DraftsPage } from './DraftsPage.jsx'
import { useCreateText } from '../lib/createStrings.js'
import { STEPS, kindFromSlug, flowRoute, firstStep, nextStep, prevStep, stepIndex, stepCount, stepLabelKey, stepCheck, hasWork, makeItem } from '../lib/create/flow.js'
import { renderTextCard } from '../lib/create/textCard.js'
import { renderShareCard } from '../lib/create/shareCard.js'
import { analytics } from '../lib/publish/service.js'

const VIEW = {
  POST: { pick: PickStep, edit: EditStep, layout: LayoutStep, details: DetailsStep },
  REEL: { record: ReelRecordStep, edit: ReelEditStep, details: DetailsStep },
  STORY: { camera: StoryCameraStep, edit: StoryEditStep, audience: StoryAudienceStep },
}
const KIND_TITLE = { POST: 'createPost', REEL: 'createReel', STORY: 'createStory' }

function CloseSheet({ onKeep }) {
  const { t } = useCreateText()
  const { saveDraftAndLeave, discardAndLeave } = useFlow()
  return (
    <AppSheet name="create_close" title={t('discardTitle')} detents={['fit']} onClose={onKeep}
      footer={<>
        <button type="button" className="cf-btn primary" onClick={saveDraftAndLeave}>{t('saveDraft')}</button>
        <button type="button" className="cf-btn danger" onClick={discardAndLeave}>{t('discard')}</button>
        <button type="button" className="cf-btn" onClick={onKeep}>{t('keepEditing')}</button>
      </>}>
      <p className="nb text-callout leading-normal text-muted-foreground">{t('discardHelp')}</p>
    </AppSheet>
  )
}

/** The Create flow reads `location.state.share = { contentType, contentId }` (from the share sheet's "Add to story"): the item is
 *  fetched through its public link summary, drawn as a story card (lib/create/shareCard.js) and the flow jumps to the editor. */
function useShareToStory(kind, ready, flow, setItems, patch, go) {
  const loc = useLocation()
  const done = React.useRef(false)
  const st = loc.state?.share
  React.useEffect(() => {
    if (kind !== 'STORY' || !ready || !st || done.current || flow.items.length) return
    done.current = true
    ;(async () => {
      try {
        const link = await api.share.link(st.contentType, st.contentId)
        const r = link?.token ? await api.share.resolve(link.token) : null
        if (!r?.available) { showToast('This content can’t be added to a story', 'err'); return }
        const file = await renderShareCard({ typeLabel: st.contentType === 'REEL' ? 'Reel' : 'Post', author: r.summary?.authorFullName || '', caption: r.summary?.caption || '', thumbnailUrl: r.summary?.thumbnailUrl })
        setItems([makeItem(file, { width: 1080, height: 1920 })])
        patch({ caption: link.url || '' })
        go('edit')
      } catch { showToast('Could not add this to a story', 'err') }
    })()
  }, [kind, ready, st, flow.items.length, setItems, patch, go])
}

function FlowShell() {
  const { t } = useCreateText()
  const nav = useNavigate()
  const { kind, step, flow, ready, check, share, close, setItems, patch } = useFlow()
  const [confirmClose, setConfirmClose] = React.useState(false)
  const idx = stepIndex(kind, step)
  const View = VIEW[kind][step]
  const total = stepCount(kind)
  const last = nextStep(kind, step) == null
  const prev = prevStep(kind, step)
  const gate = stepCheck(flow, step)
  const blocked = last ? check : gate

  const requestClose = React.useCallback(() => { if (hasWork(flow)) setConfirmClose(true); else close() }, [flow, close])
  // Escape closes the flow, unless a sheet or dialog is open on top of it (they own Escape then).
  React.useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('[data-appsheet], .dlg-overlay, .overlay.open')) return
      requestClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [requestClose])

  const go = React.useCallback((to) => nav(flowRoute(kind, to)), [nav, kind])
  // A new step starts at its top (the page kept the previous step's scroll position, so Details opened half-way down on a phone).
  React.useEffect(() => { try { window.scrollTo(0, 0) } catch { /* no window */ } }, [step])
  useShareToStory(kind, ready, flow, setItems, patch, go)
  const onNext = () => { analytics.track('create_step_completed', { kind, step }); go(nextStep(kind, step)) }
  const onShare = () => share(kind === 'STORY'
    ? async (cur) => {
      if (cur.items.length || !cur.storyText.trim()) return cur
      const file = await renderTextCard(cur.storyText, cur.storyBg || undefined)
      return { ...cur, items: [makeItem(file, { width: 1080, height: 1920 })], caption: cur.storyText }
    }
    : undefined)

  if (!View) return <Navigate to={flowRoute(kind, firstStep(kind))} replace/>
  if (!ready) return <div className="nb mx-auto w-full max-w-[72rem] px-4 py-10 sm:px-6"><Loader label={t('draftRestored')}/></div>
  return (
    <div data-cf="flow" className="nb mx-auto flex min-h-[calc(100dvh-7.25rem)] w-full max-w-[72rem] flex-col sm:min-h-dvh sm:px-6">
      <header data-cf="bar" className="sticky top-14 z-20 bg-background/90 px-2 backdrop-blur sm:top-0 sm:px-0">
        <div className="flex min-h-16 items-center gap-1 py-2">
          <IconButton icon="chevleft" iconClassName="rtl:-scale-x-100" data-cf="back" label={t('back')} onClick={() => (prev ? go(prev) : requestClose())}/>
          <div data-cf="title" className="flex min-w-0 flex-1 flex-col px-1">
            <h1 className="truncate text-xl font-bold leading-tight text-foreground">{t(KIND_TITLE[kind])}</h1>
            <small className="truncate text-footnote text-muted-foreground">{t('stepOf', { n: idx + 1, total })} · {t(stepLabelKey(step))}</small>
          </div>
          <IconButton icon="close" data-cf="close" label={t('closeFlow')} onClick={requestClose}/>
        </div>
        {/* The step indicator: plain flex, so it runs right-to-left in RTL; the current step is the wide one (as on mobile). */}
        <ol data-cf="steps" aria-hidden="true" className="flex items-center gap-1.5 px-2 pb-3 sm:px-0">
          {STEPS[kind].map((s, i) => (
            <li key={s} data-state={i < idx ? 'done' : i === idx ? 'current' : 'todo'}
              className={cn('h-1 rounded-pill transition-all', i === idx ? 'flex-[2] bg-primary' : 'flex-1', i < idx && 'bg-primary/55', i > idx && 'bg-border')}/>
          ))}
        </ol>
      </header>

      <div className="flex-1 px-4 pb-6 pt-2 sm:px-0"><View/></div>

      <footer data-cf="foot" className="sticky bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-20 flex flex-col gap-2 border-t border-separator bg-background/95 px-4 py-3 backdrop-blur sm:bottom-0 sm:px-0">
        {!blocked.ok && <p data-cf="reason" role="status" className="text-center text-footnote text-muted-foreground sm:text-end">{t(blocked.reasonKey, blocked.vars || {})}</p>}
        <div className="flex items-center justify-between gap-2">
          {prev ? <PillButton variant="outline" data-cf="prev" className="min-w-24" onClick={() => go(prev)}>{t('back')}</PillButton> : <span/>}
          {last
            ? <PillButton data-cf="primary" className="min-w-32 max-sm:flex-1" disabled={!check.ok} onClick={onShare}>{t('share')}</PillButton>
            : <PillButton data-cf="primary" className="min-w-32 max-sm:flex-1" disabled={!gate.ok} onClick={onNext}>{t('next')}</PillButton>}
        </div>
      </footer>
      {confirmClose && <CloseSheet onKeep={() => setConfirmClose(false)}/>}
    </div>
  )
}

function FlowRoute() {
  const { kind: slug, step } = useParams()
  const kind = kindFromSlug(slug)
  if (!kind) return <Navigate to="/create" replace/>
  return <FlowProvider key={kind} kind={kind} step={step}><FlowShell/></FlowProvider>
}

/** /create → the hub sheet over a quiet page; closing it returns to where the user was. */
function HubRoute() {
  const nav = useNavigate()
  const loc = useLocation()
  // Opened by a direct link (no previous page in this app): close to the home page instead of leaving the app.
  // A chosen row navigates by itself (onPicked is a no-op): only a dismissal goes back.
  return <CreateHub onPicked={() => {}} onClose={() => (loc.key === 'default' ? nav('/', { replace: true }) : nav(-1))}/>
}

function KindRedirect() {
  const { kind: slug } = useParams()
  const kind = kindFromSlug(slug)
  const loc = useLocation()
  return <Navigate to={kind ? flowRoute(kind, firstStep(kind)) : '/create'} replace state={loc.state}/>      // keep the share state (Add to story)
}

/* The uploads and drafts pages keep the single-column page frame; the step flows are wide (two columns from 900 px). */
const Framed = ({ children }) => <div className="main center"><div className="col-main">{children}</div></div>

export function CreatePage() {
  return (
    <Routes>
      <Route index element={<HubRoute/>}/>
      <Route path="uploads" element={<Framed><UploadsPage/></Framed>}/>
      <Route path="drafts" element={<Framed><DraftsPage/></Framed>}/>
      <Route path=":kind" element={<KindRedirect/>}/>
      <Route path=":kind/:step" element={<FlowRoute/>}/>
      <Route path="*" element={<Navigate to="/create" replace/>}/>
    </Routes>
  )
}

export default CreatePage
