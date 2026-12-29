/* =========================================================
   Upload progress UI (Create-flow brief §5.5): progress bar + ring, the tracker card, the details sheet, the polite
   announcer and the finish/failure toasts. State comes from the JobManager (hooks/usePublish.js); every word comes from
   createStrings via lib/publish/jobText.js; nothing here invents a percentage.
   ========================================================= */
import { writeLayout } from '../../lib/postActions/layoutWrite.js'
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon, showToast } from '../ui.jsx'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { AppSheet } from '../AppSheet.jsx'
import MediaReviewNotice from '../MediaReviewNotice.jsx'
import { Notice, TextButton } from './stepParts.jsx'
import { useJobs, usePublisher } from '../../hooks/usePublish.js'
import { useJobThumb, useJobActions } from '../../hooks/useJobUi.js'
import { useCreateText } from '../../lib/createStrings.js'
import { actionsFor, isActive } from '../../lib/publish/states.js'
import { displayPercent } from '../../lib/publish/progress.js'
import { statusLine, kindName, problemText, stateText } from '../../lib/publish/jobText.js'
import { trimAdvice, getVideoMaxBytes } from '../../lib/videoLimit.js'
import { fmtBytes } from '../../lib/fileMeta.js'
import { startArrangementSync } from '../../lib/create/arrangementSync.js'
import { safeLocalKv } from '../../lib/publish/store.js'
import { http } from '../../api/http.js'
import { postFromResponse } from '../../api/adapters.js'

/* ---------------------------------------------------------------- bar + ring */
/* shadcn Progress. Its indicator moves with a physical translateX, so the whole bar is mirrored in RTL (it then fills from
   the start side). No known percentage → Radix marks it indeterminate and the sheet (nibras/create.css) slides it. */
const barTone = 'h-1.5 bg-muted rtl:-scale-x-100 [&_[data-slot=progress-indicator]]:rounded-full'
export function ProgressBar({ job, label }) {
  const pct = displayPercent(job.state, job.percent, job.mediaKind)
  const failed = job.state === 'FAILED_FINAL' || job.state === 'REJECTED' || job.state === 'FAILED_RETRYABLE'
  const frozen = job.state === 'PAUSED'
  const done = job.state === 'PUBLISHED'
  const determinate = pct != null || done || failed || frozen
  const width = done ? 100 : Math.max(0, Math.min(100, Math.round(job.percent || 0)))
  return (
    <Progress data-cj="bar" data-tone={failed ? 'failed' : done ? 'done' : frozen ? 'frozen' : 'active'} aria-label={label}
      value={determinate ? width : null} aria-valuenow={pct != null ? pct : undefined}
      className={cn(barTone, !determinate && 'nbc-indeterminate',
        failed ? '[&_[data-slot=progress-indicator]]:bg-danger' : done ? '[&_[data-slot=progress-indicator]]:bg-success' : frozen ? '[&_[data-slot=progress-indicator]]:bg-muted-foreground' : '[&_[data-slot=progress-indicator]]:bg-primary')}/>
  )
}

export function ProgressRing({ job, size = 44, label, onMedia = false }) {
  const pct = displayPercent(job.state, job.percent, job.mediaKind)
  const r = 15
  const c = 2 * Math.PI * r
  const val = pct != null ? pct : Math.max(0, Math.min(100, job.percent || 0))
  const spin = pct == null && isActive(job.state) && job.state !== 'PAUSED'
  return (
    <svg data-cj="ring" className="block" width={size} height={size} viewBox="0 0 36 36" role="img" aria-label={label}>
      <circle className={cn('fill-none stroke-[3]', onMedia ? 'stroke-overlay-foreground/50' : 'stroke-muted')} cx="18" cy="18" r={r}/>
      <circle className={cn('origin-center -rotate-90 fill-none stroke-[3] [stroke-linecap:round] transition-[stroke-dashoffset] duration-300', onMedia ? 'stroke-overlay-foreground' : 'stroke-primary', spin && 'nbc-ring-spin')}
        cx="18" cy="18" r={r} strokeDasharray={spin ? '28 100' : c} strokeDashoffset={spin ? undefined : c * (1 - val / 100)}/>
    </svg>
  )
}

const ACTION_KEY = { cancel: 'cancel', pause: 'pause', resume: 'resume', retry: 'retry', view: 'jobView', trim: 'trim', chooseAnother: 'chooseAnother', remove: 'deleteItem', seeReason: 'seeReason', appeal: 'appeal', continue: 'draftsContinue' }

const actVariant = (a) => (a === 'view' || a === 'retry' ? 'default' : 'outline')

/* ---------------------------------------------------------------- one tracker card */
export function JobCard({ job, onOpen }) {
  const { t } = useCreateText()
  const act = useJobActions()
  const thumb = useJobThumb(job)
  const kind = kindName(t, job)
  const failed = job.state === 'FAILED_FINAL' || job.state === 'FAILED_RETRYABLE' || job.state === 'REJECTED'
  const problem = problemText(t, job)
  const buttons = actionsFor(job.state, { failCode: job.failCode }).filter(a => a !== 'seeReason' && a !== 'appeal' && a !== 'remove')
  const quick = buttons.slice(0, 2)
  return (
    <div data-cj="card" data-state={job.state} role="group" aria-label={`${kind}: ${stateText(t, job)}`}
      className={cn('nb flex flex-wrap items-center gap-3 rounded-card border bg-card px-3 py-2.5 text-card-foreground shadow-sm', failed ? 'border-danger/40' : 'border-border')}>
      <button type="button" aria-label={t('trackerOpen')} onClick={() => onOpen(job.id)} style={thumb ? { backgroundImage: `url("${thumb}")` } : undefined}
        className={cn('relative grid size-11 flex-none cursor-pointer place-items-center overflow-hidden rounded-md bg-accent bg-cover bg-center text-accent-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-5')}>
        {!thumb && <Icon name={job.kind === 'REEL' ? 'reels' : job.kind === 'STORY' ? 'compose' : 'image'}/>}
      </button>
      <div className="flex min-w-40 flex-1 cursor-pointer flex-col gap-1.5" onClick={() => onOpen(job.id)} role="presentation">
        <div className="flex min-w-0 items-baseline gap-2">
          <b className="whitespace-nowrap text-callout font-semibold text-foreground">{kind}</b>
          <span className={cn('min-w-0 truncate text-footnote', failed ? 'font-medium text-danger' : 'text-muted-foreground')}>{statusLine(t, job)}</span>
        </div>
        <ProgressBar job={job} label={`${kind} ${stateText(t, job)}`}/>
        {failed && problem && (
          <div data-cj="problem" role="status" className="flex items-start gap-1.5 text-footnote text-danger [overflow-wrap:anywhere]">
            <span className="mt-0.5 grid size-3.5 flex-none place-items-center [&_.ico]:size-3.5" aria-hidden="true"><Icon name="info"/></span>{problem}
          </div>
        )}
        {job.state === 'MODERATION_PENDING' && <div data-cj="problem" className="text-footnote text-info [overflow-wrap:anywhere]">{t('jobReviewHint', { kind })}</div>}
        {isActive(job.state) && job.state !== 'MODERATION_PENDING' && <p className="text-footnote text-muted-foreground">{t('jobKeepOpenWeb')}</p>}
      </div>
      <div className="flex flex-none items-center gap-1.5">
        {quick.map(a => (
          <Button key={a} type="button" size="sm" variant={actVariant(a)} data-cj-act={a}
            className={cn('h-9 cursor-pointer max-sm:h-11', a === 'cancel' && 'text-danger hover:text-danger')} onClick={() => act(a, job)}>
            {a === 'retry' && <Icon name="refresh" className="sm"/>}{t(ACTION_KEY[a])}
          </Button>
        ))}
        {(job.state === 'FAILED_FINAL' || job.state === 'REJECTED' || job.state === 'PUBLISHED') && (
          <Button type="button" variant="ghost" size="icon" className="size-9 cursor-pointer rounded-full max-sm:size-11 [&_.ico]:size-4" aria-label={t('dismiss')} title={t('dismiss')} onClick={() => act('remove', job)}><Icon name="close"/></Button>
        )}
      </div>
    </div>
  )
}

/** The slim card(s) above the content: up to 3 jobs, then "+N more" (opens the uploads page). Finished jobs linger briefly. */
/* A published post's Columns / Rows arrangement is saved right after the job has a post id (PATCH …/layout, as the mobile
   composer does — lib/create/arrangementSync.js). The tracker is mounted app-wide, so this runs wherever the job finishes. */
function useArrangementSync() {
  const pub = usePublisher()
  React.useEffect(() => {
    if (!pub) return undefined
    return startArrangementSync({
      manager: pub.manager, kv: safeLocalKv(), userId: pub.userId,
      patch: (postId, body) => writeLayout({
        patch: (id, b, opts) => http.patch(`/api/v1/posts/${id}/layout`, b, opts),
        get: (id) => http.get(`/api/v1/posts/${id}`),
      }, postId, body),
      onSaved: (dto) => { try { window.dispatchEvent(new CustomEvent('ika:post-updated', { detail: postFromResponse(dto) })) } catch { /* the feed shows it on its next load */ } },
    })
  }, [pub])
}

export function JobTracker() {
  useArrangementSync()
  const jobs = useJobs()
  const { t } = useCreateText()
  const nav = useNavigate()
  const [openId, setOpenId] = React.useState(null)
  const [hidden, setHidden] = React.useState(() => new Set())
  const [mountedAt] = React.useState(() => Date.now())     // a job that published BEFORE this page opened is old news, not a card
  const visible = jobs.filter(j => !hidden.has(j.id) && (isActive(j.state) || j.state === 'FAILED_FINAL' || j.state === 'REJECTED' || (j.state === 'PUBLISHED' && (j.finishedAt || 0) >= mountedAt - 1000)))
  // A published card lingers briefly ("View"), then fades away on its own — one timer per job, set when it publishes.
  const timers = React.useRef(new Map())
  React.useEffect(() => {
    for (const j of jobs) {
      if (j.state === 'PUBLISHED' && !timers.current.has(j.id)) {
        timers.current.set(j.id, setTimeout(() => setHidden(prev => new Set([...prev, j.id])), 8000))
      }
    }
  }, [jobs])
  React.useEffect(() => { const m = timers.current; return () => { m.forEach(clearTimeout); m.clear() } }, [])
  if (!visible.length) return null
  const shown = visible.slice(0, 3)
  const more = visible.length - shown.length
  const open = jobs.find(j => j.id === openId) || null
  return (
    <section className="cj-tracker" role="region" aria-label={t('trackerRegion')}>
      {shown.map(j => <JobCard key={j.id} job={j} onOpen={setOpenId}/>)}
      {more > 0 && <TextButton className="nb self-start px-1" onClick={() => nav('/create/uploads')}>{t('trackerMore', { n: more })}</TextButton>}
      {open && <JobDetailsSheet job={open} onClose={() => setOpenId(null)}/>}
    </section>
  )
}

/* ---------------------------------------------------------------- details (an AppSheet) */
export function JobDetailsSheet({ job, onClose }) {
  const { t } = useCreateText()
  const act = useJobActions()
  const kind = kindName(t, job)
  const problem = problemText(t, job)
  const failed = job.state === 'FAILED_FINAL' || job.state === 'FAILED_RETRYABLE' || job.state === 'REJECTED'
  const acts = actionsFor(job.state, { failCode: job.failCode }).filter(a => a !== 'seeReason')
  const mediaId = job.items.find(i => i.mediaId)?.mediaId || null
  const fit = job.failCode === 'VIDEO_TOO_LARGE'
    ? trimAdvice(job.items.find(i => i.mediaKind === 'VIDEO')?.bytesTotal || 0, job.payload?.items?.find(i => i.mediaKind === 'VIDEO')?.durationMs || 0, getVideoMaxBytes())
    : null
  return (
    <AppSheet title={t('uploadsDetails')} detents={['half', 'full']} initialDetent="half" onClose={onClose}
      footer={acts.length ? acts.map(a => (
        <Button key={a} type="button" variant={actVariant(a)} data-cj-act={a}
          className={cn('h-11 cursor-pointer px-5 sm:h-10', (a === 'cancel' || a === 'remove') && 'text-danger hover:text-danger')}
          onClick={() => { act(a, job); if (a !== 'pause' && a !== 'resume') onClose?.() }}>{a === 'retry' && <Icon name="refresh" className="sm"/>}{t(ACTION_KEY[a] || 'dismiss')}</Button>
      )) : null}>
      <div data-cj="detail" className="nb flex flex-col gap-3">
        <div className="flex min-w-0 items-baseline gap-2">
          <b className="whitespace-nowrap text-lg font-semibold text-foreground">{kind}</b>
          <span className={cn('min-w-0 truncate text-sm', failed ? 'font-medium text-danger' : 'text-muted-foreground')}>{statusLine(t, job)}</span>
        </div>
        <ProgressBar job={job} label={`${kind} ${stateText(t, job)}`}/>
        {problem && <Notice tone={failed ? 'danger' : 'info'} role="status">{problem}</Notice>}
        {fit && <Notice>{fit}</Notice>}
        {job.state === 'MODERATION_PENDING' && <Notice>{t('jobReviewHint', { kind })}</Notice>}
        {job.state === 'REJECTED' && mediaId && <MediaReviewNotice assetId={mediaId} ownerOnly/>}
        {isActive(job.state) && job.state !== 'MODERATION_PENDING' && <p className="text-footnote text-muted-foreground">{t('jobKeepOpenWeb')}</p>}
        <h3 className="pt-1 text-sm font-semibold text-foreground">{t('uploadsItems')}</h3>
        <ul className="flex flex-col gap-2">
          {job.items.map(it => {
            const part = it.bytesTotal ? Math.round(Math.min(1, (it.bytesConfirmed || 0) / it.bytesTotal) * 100) : null
            return (
              <li key={it.id} className="flex flex-col gap-1.5 rounded-card bg-muted px-3 py-2.5">
                <div className="flex justify-between gap-3 text-sm">
                  <span dir="auto" className="min-w-0 truncate text-foreground">{it.name}</span>
                  <span className="flex-none tabular-nums text-muted-foreground">{t('uploadsSize', { done: fmtBytes(it.bytesConfirmed || 0), total: fmtBytes(it.bytesTotal || 0) })}</span>
                </div>
                <Progress aria-hidden="true" value={part} className={cn(barTone, 'bg-background', part == null && 'nbc-indeterminate')}/>
              </li>
            )
          })}
        </ul>
      </div>
    </AppSheet>
  )
}

/* ---------------------------------------------------------------- polite announcements + toasts (mounted once in the shell) */
export function JobAnnouncer() {
  const jobs = useJobs()
  const pub = usePublisher()
  const { t } = useCreateText()
  const [msg, setMsg] = React.useState('')
  const prevStates = React.useRef(new Map())
  React.useEffect(() => {
    if (!pub) return
    for (const j of jobs) {
      const kind = kindName(t, j)
      const was = prevStates.current.get(j.id)
      if (pub.manager.shouldAnnounce(j)) {
        const pct = displayPercent(j.state, j.percent, j.mediaKind)
        setMsg(pct != null ? t('trackerProgress', { kind, percent: pct }) : t('trackerAnnounce', { kind, state: stateText(t, j) }))
      }
      if (was && was !== j.state) {
        if (j.state === 'PUBLISHED') showToast(t('jobToastPublished', { kind }), 'ok')
        else if (j.state === 'MODERATION_PENDING') showToast(t('jobReviewHint', { kind }), 'warn')
        else if (j.state === 'REJECTED') showToast(problemText(t, j), 'warn')
        else if (j.state === 'FAILED_FINAL' || j.state === 'FAILED_RETRYABLE') showToast(problemText(t, j) || t('jobErrGeneric'), 'warn')
      }
      prevStates.current.set(j.id, j.state)
    }
  }, [jobs, pub, t])
  return <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{msg}</div>
}

/* ---------------------------------------------------------------- where else progress appears (brief §5.5) */

/** A progress ring laid over the "Create story" plate while a story is publishing; nothing while idle. */
export function StoryRingProgress() {
  const jobs = useJobs()
  const { t } = useCreateText()
  const job = jobs.find(j => j.kind === 'STORY' && (isActive(j.state) && j.state !== 'MODERATION_PENDING'))
  if (!job) return null
  return (
    <span data-cj="ring-over" className="pointer-events-none absolute inset-0 grid place-items-center rounded-[inherit] bg-scrim [&>svg]:size-3/5" role="img" aria-label={`${kindName(t, job)}: ${statusLine(t, job)}`}>
      <ProgressRing job={job} size={64} label={statusLine(t, job)} onMedia/>
    </span>
  )
}

/** Ghost tile(s) at the top of the own-profile lists: the new post/reel with a progress ring until it is real. */
export function ProfileGhosts({ kinds }) {
  const jobs = useJobs()
  const { t } = useCreateText()
  const mine = jobs.filter(j => kinds.includes(j.kind) && isActive(j.state))
  if (!mine.length) return null
  return (
    <div data-cj="ghosts" className="nb mb-3 grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2.5" role="list" aria-label={t('trackerRegion')}>
      {mine.map(j => <GhostTile key={j.id} job={j} t={t}/>)}
    </div>
  )
}

function GhostTile({ job, t }) {
  const thumb = useJobThumb(job)
  const kind = kindName(t, job)
  return (
    <div role="listitem" style={thumb ? { backgroundImage: `url("${thumb}")` } : undefined} aria-label={`${kind}: ${statusLine(t, job)}`}
      className="relative grid aspect-[3/4] place-items-center overflow-hidden rounded-md border border-dashed border-border bg-muted bg-cover bg-center">
      <span className="grid size-14 place-items-center rounded-full bg-scrim"><ProgressRing job={job} size={44} label={statusLine(t, job)} onMedia/></span>
      <span className="absolute inset-x-0 bottom-0 bg-scrim px-2 py-1.5 text-center text-xs text-overlay-foreground">{stateText(t, job)}</span>
    </div>
  )
}
