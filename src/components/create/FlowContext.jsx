/* =========================================================
   Flow state for one create flow (post / reel / story). Lives ABOVE the step routes, so "Back" keeps every choice
   (spec §3.3), and mirrors itself into a draft (autosave) so a reload, a closed tab or an app kill offers "Continue your
   draft" (§3.4 rule 3). Pure rules live in lib/create/flow.js; this file is the React glue.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { showToast } from '../ui.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { usePublisher } from '../../hooks/usePublish.js'
import { useCreateText, ct } from '../../lib/createStrings.js'
import { getVideoMaxBytes } from '../../lib/videoLimit.js'
import { probeFile } from '../../lib/create/probe.js'
import { analytics } from '../../lib/publish/service.js'
import { draftsChanged } from '../../lib/create/openCreate.js'
import {
  emptyFlow, validatePicked, makeItem, hasWork, shareCheck, buildJobSpec, idempotencyKeyFor, flowRoute, firstStep, LIMITS, isStep,
} from '../../lib/create/flow.js'

import { FlowCtx } from './flowContext.js'
import { useBusy, useDraftSaver } from '../../lib/update/useBusy.js'

const AUTOSAVE_MS = 800
const newNonce = () => globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

export function FlowProvider({ kind, step, children }) {
  const pub = usePublisher()
  const nav = useNavigate()
  const { user } = useAuth()
  const { t } = useCreateText()
  const [flow, setFlow] = React.useState(() => emptyFlow(kind))
  const [ready, setReady] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [notices, setNotices] = React.useState([])
  const nonce = React.useRef(newNonce())
  const flowRef = React.useRef(flow)
  const sharing = React.useRef(false)
  React.useEffect(() => { flowRef.current = flow }, [flow])

  /* The update prompt (docs/update/WEB.md): a flow with something in it is "composing" (no prompt over it), and a Refresh saves
     the draft first, the same way the autosave below does. */
  useBusy('composing', ready && hasWork(flow))
  useDraftSaver(async () => {
    const cur = flowRef.current
    if (!pub || !hasWork(cur) || sharing.current) return
    const saved = await pub.drafts.save(cur)
    pub.drafts.setActiveFlow(kind, saved.draftId)
  })

  /* ---- restore: an active draft of this kind comes back with its files ---- */
  React.useEffect(() => {
    let alive = true
    ;(async () => {
      const act = pub?.drafts.activeFlow()
      if (act?.kind === kind && act.draftId && pub.drafts.has(act.draftId)) {
        const restored = await pub.drafts.load(act.draftId)
        if (alive && restored) {
          setFlow({ ...restored, kind, step: restored.step || firstStep(kind), dirty: false })
          if (restored.missingCount) showToast(t('draftsMissing', { n: restored.missingCount }, restored.missingCount), 'warn')
          else showToast(t('draftRestored'))
        }
      }
      if (alive) setReady(true)
    })()
    return () => { alive = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pub, kind])

  /* ---- the URL step is the truth for "where am I"; deep links into a later step with nothing chosen go back to the start ---- */
  React.useEffect(() => {
    if (!ready) return
    if (!isStep(kind, step)) { nav(flowRoute(kind, firstStep(kind)), { replace: true }); return }
    if (step !== firstStep(kind) && !hasWork(flow)) nav(flowRoute(kind, firstStep(kind)), { replace: true })
    else if (flow.step !== step) setFlow(f => ({ ...f, step }))
  }, [ready, step, kind]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- autosave (debounced) once there is something worth keeping ---- */
  React.useEffect(() => {
    if (!ready || !pub || !flow.dirty || !hasWork(flow) || sharing.current) return undefined
    const id = setTimeout(async () => {
      const saved = await pub.drafts.save(flowRef.current)
      pub.drafts.setActiveFlow(kind, saved.draftId)
      // keep the draft id + stored blob keys, but do not re-mark dirty
      setFlow(f => (f.draftId === saved.draftId || !f.draftId) ? { ...f, draftId: saved.draftId, items: f.items.map(it => saved.items.find(s => s.id === it.id)?.blobKey ? { ...it, blobKey: saved.items.find(s => s.id === it.id).blobKey } : it), dirty: false } : f)
      draftsChanged()
    }, AUTOSAVE_MS)
    return () => clearTimeout(id)
  }, [flow, ready, pub, kind])

  const patch = React.useCallback((p) => setFlow(f => ({ ...f, ...(typeof p === 'function' ? p(f) : p), dirty: true })), [])
  const setItems = React.useCallback((updater) => setFlow(f => ({ ...f, items: typeof updater === 'function' ? updater(f.items) : updater, layoutResult: null, dirty: true })), [])
  const patchItem = React.useCallback((id, p) => setFlow(f => ({ ...f, items: f.items.map(i => (i.id === id ? { ...i, ...p } : i)), dirty: true })), [])

  /** Add files from the picker / drop / camera: validated, probed for their real shape, skipped ones named. */
  const addFiles = React.useCallback(async (picked) => {
    const cur = flowRef.current
    const max = kind === 'POST' ? LIMITS.maxItems : 1
    const existing = kind === 'POST' ? cur.items : []
    const { accepted, skipped, warnings } = validatePicked(existing, Array.from(picked || []), { max, videoMaxBytes: getVideoMaxBytes() })
    const msgs = []
    for (const s of skipped) {
      const why = s.reason === 'LIMIT' ? t('pickMax', { n: max }) : s.reason === 'EMPTY' ? t('pickBroken') : s.reason === 'UNSUPPORTED' ? t('pickUnsupported') : t('pickBroken')
      msgs.push(t('pickSkipped', { name: s.file?.name || '?', reason: why }))
    }
    for (const w of warnings) if (w.kind === 'COMPRESS') msgs.push(`${w.file.name}: ${t('pickTooLong')}`)
    setNotices(msgs)
    if (!accepted.length) return
    const items = await Promise.all(accepted.map(async (file) => {
      const meta = await probeFile(file)
      return makeItem(file, meta ? { width: meta.width, height: meta.height, durationMs: meta.durationMs } : {})
    }))
    setFlow(f => {
      const base = kind === 'POST' ? f.items : []
      return { ...f, items: [...base, ...items].map((i, idx) => ({ ...i, position: idx })), layoutResult: null, dirty: true }
    })
  }, [kind, t])

  /* ---- navigation ---- */
  const close = React.useCallback(() => { pub?.drafts.clearActiveFlow(); nav('/', { replace: true }) }, [pub, nav])
  const saveDraftAndLeave = React.useCallback(async () => {
    if (!pub) return
    const saved = await pub.drafts.save(flowRef.current)
    pub.drafts.clearActiveFlow()
    draftsChanged()
    analytics.track('create_flow_abandoned', { kind, step: flowRef.current.step, saved: true })
    showToast(ct('draftSaved'))
    nav('/', { replace: true })
    return saved
  }, [pub, kind, nav])
  const discardAndLeave = React.useCallback(async () => {
    const id = flowRef.current.draftId
    if (id && pub) await pub.drafts.remove(id)
    pub?.drafts.clearActiveFlow()
    draftsChanged()
    analytics.track('create_flow_abandoned', { kind, step: flowRef.current.step, saved: false })
    showToast(ct('draftDiscarded'))
    nav('/', { replace: true })
  }, [pub, kind, nav])

  /* ---- Share: enqueue and return to the app at once (the tracker takes over) ---- */
  const check = shareCheck(flow, { busy, videoMaxBytes: getVideoMaxBytes() })
  const share = React.useCallback(async (prepare) => {
    if (sharing.current || !pub || !shareCheck(flowRef.current, { videoMaxBytes: getVideoMaxBytes() }).ok) return null
    // `prepare` may finish the flow's content first (a story's text card is drawn to an image here).
    const cur = prepare ? await prepare(flowRef.current) : flowRef.current
    if (sharing.current) return null
    sharing.current = true                       // duplicate taps: one job (the idempotency key is per Share press, per flow)
    setBusy(true)
    try {
      const spec = buildJobSpec(cur, idempotencyKeyFor(cur, user?.id, nonce.current))
      const job = pub.manager.enqueue(spec)
      analytics.track('create_step_completed', { kind, step: 'share' })
      nav('/', { replace: true })
      // The job now owns the files; the draft is no longer needed.
      if (cur.draftId) pub.drafts.remove(cur.draftId).then(draftsChanged)
      pub.drafts.clearActiveFlow()
      return job
    } finally { setBusy(false) }
  }, [pub, user?.id, kind, nav])

  const value = React.useMemo(() => ({
    kind, step, flow, ready, busy, notices, patch, setItems, patchItem, addFiles, check, share, close, saveDraftAndLeave, discardAndLeave,
    dismissNotices: () => setNotices([]),
  }), [kind, step, flow, ready, busy, notices, patch, setItems, patchItem, addFiles, check, share, close, saveDraftAndLeave, discardAndLeave])

  return <FlowCtx.Provider value={value}>{children}</FlowCtx.Provider>
}
