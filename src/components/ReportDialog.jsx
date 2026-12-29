/* =========================================================
   ReportDialog — the platform-wide "report this" flow.
   Promise-based like Dialog.jsx: any handler can do
     const filed = await openReport({ targetType, targetId, targetLabel, subject })
   The <ReportHost/> at app root (next to <DialogHost/>) listens
   for open requests and stacks them; Esc or the overlay cancels.

   Wire: POST /api/v1/safety/reports — no envelope, 20/hour.
   Dedup trap: ReportService.submit groups on (targetId + reason)
   ONLY — targetType is not part of the key — and an already-open
   report (SUBMITTED/TRIAGED) is handed BACK with a plain 200 and
   its original id/state/createdAt. Nothing in the response says
   "this is a duplicate", so we infer it from an id we have
   already filed this session, from a state past SUBMITTED, or
   from a createdAt that is not fresh — and then say so instead
   of thanking the user for nothing.

   Look: Tailwind + shadcn parts (round radios, the details field, pill
   buttons) inside the ONE AppSheet, which stays the host on purpose — it
   pauses whatever plays under it (`pauseHost`: reels, stories), owns the
   browser Back button and stacks above the viewers. AppSheet decides the
   shape: a bottom sheet on phones, a centred panel on wide screens.
   ========================================================= */
/* eslint-disable react-refresh/only-export-components */
import React from 'react'
import { Link } from 'react-router-dom'
import { Icon, showToast } from './ui.jsx'
import { api, REPORT_REASONS, REPORT_TARGET_TYPES } from '../api/index.js'
import { session } from '../api/config.js'
import { requireAccount } from '../lib/guest/requireAccount.js'
import { parseServerDate } from './settings/shared.jsx'
import { AppSheet } from './AppSheet.jsx'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'

/* Friendly stand-ins when the caller passes no targetLabel.
   One entry per ReportTargetType the backend accepts
   (settings/safety/enums/ReportTargetType.java) — a missing entry would
   read as "this content", which is true but useless in the title. */
const TARGET_LABELS = {
  USER: 'this account', POST: 'this post', COMMENT: 'this comment',
  RESEARCH: 'this paper', QUESTION: 'this question', ANSWER: 'this answer',
  MESSAGE: 'this message', STORY: 'this story',
}
/* Icon for the subject plate — same eight keys. */
const TARGET_ICONS = {
  USER: 'user', POST: 'doc', COMMENT: 'comment',
  RESEARCH: 'book', QUESTION: 'help', ANSWER: 'comment',
  MESSAGE: 'message', STORY: 'image',
}
const friendlyTarget = (t) =>
  (REPORT_TARGET_TYPES.includes(t) && TARGET_LABELS[t]) || 'this content'

const DETAILS_MAX = 1000
const DETAILS_COUNTER_AT = 800
const SUBJECT_MAX = 160        // the plate is a reminder, never the whole message
/* A report handed back from the dedup path was created earlier; anything
   older than this is treated as "already reported". Server clock, so keep
   the window generous — the session id-set below is the exact tell. */
const FRESH_MS = 60_000

/* Report ids this tab has already filed. The dedup path returns the SAME row,
   so a second submit that lands on a known id is a duplicate however fresh
   its createdAt looks. Cleared on reload; the createdAt test covers that. */
const filedIds = new Set()

/* Module-level "openFn" is set by the ReportHost when mounted. With no host
   there is nowhere to render, so the request resolves as a cancellation. */
let openFn = null
let seq = 0

/**
 * Open the report dialog — the ONLY entry point report affordances should use.
 *
 * @param {object}  opts
 * @param {string}  opts.targetType   ReportTargetType: 'USER' | 'POST' | 'COMMENT' |
 *                                    'RESEARCH' | 'QUESTION' | 'ANSWER' | 'MESSAGE' |
 *                                    'STORY'. Anything else is refused.
 * @param {string}  opts.targetId     UUID of the thing being reported (required).
 * @param {string} [opts.targetLabel] Grammatical phrase for the title — "this comment",
 *                                    "@amina". Defaults to a per-type stand-in.
 * @param {string} [opts.subject]     Optional excerpt/name of the actual item (comment
 *                                    text, message preview). Shown on a
 *                                    plate so the reporter can see WHAT they are filing
 *                                    about; trimmed to 160 chars, never sent to the API.
 * @returns {Promise<boolean>} true when a report is on file (including the case where
 *   an identical open report already existed), false when the viewer cancelled, when no
 *   host is mounted, or when the arguments were refused. A rate-limited submit keeps the
 *   dialog open (the cooldown is toasted globally), so it resolves only once the viewer
 *   gives up. Callers may ignore it — the dialog reports its own outcome — but it never
 *   rejects.
 */
export function openReport(opts = {}) {
  const { targetType, targetId } = opts
  /* Fail loudly at the call site rather than sending a 400: an unknown type or a
     missing id means the entry point wired the wrong field. */
  if (!REPORT_TARGET_TYPES.includes(targetType) || !targetId) {
    showToast('Nothing to report here', 'err')
    return Promise.resolve(false)
  }
  /* GUEST MODE: a visitor cannot report (the server needs an account to attribute it). Every report affordance ends here, so this is the
     one place that opens the gate for it; the answer is "nothing filed". */
  if (!session.isAuthed()) {
    const kind = { POST: 'post', COMMENT: 'comment', USER: 'profile' }[targetType]
    if (kind) requireAccount('report', { kind, id: String(targetId) })
    return Promise.resolve(false)
  }
  return new Promise(resolve => {
    if (openFn) openFn({ id: ++seq, resolve, ...opts })
    else resolve(false)
  })
}

export function ReportHost() {
  const [stack, setStack] = React.useState([])

  React.useEffect(() => {
    openFn = (req) => setStack(s => [...s, req])
    return () => { openFn = null }
  }, [])

  if (!stack.length) return null
  const top = stack[stack.length - 1]
  const close = (result) => {
    setStack(s => s.filter(r => r.id !== top.id))
    top.resolve(result)
  }
  return <ReportModal key={top.id} req={top} onClose={close}/>
}

function ReportModal({ req, onClose }) {
  const { targetType, targetId, targetLabel, subject } = req
  const [reason, setReason] = React.useState('')
  const [details, setDetails] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [sent, setSent] = React.useState(null)          // null | 'new' | 'duplicate'
  const firstRef = React.useRef(null)
  const doneRef = React.useRef(null)
  const busyRef = React.useRef(false)
  const rid = React.useId()

  /* Once a report is on file the flow can only end one way — Esc and the
     overlay must not report it as a cancellation. */
  const dismiss = React.useCallback(() => {
    if (busyRef.current) return
    onClose(!!sent)
  }, [onClose, sent])

  /* The sheet owns Escape / scrim / swipe / Back (AppSheet) and the focus trap; this only moves focus to the first
     choice (or "Done" once the report is on file) a frame after the content settles. */
  React.useEffect(() => {
    const raf = requestAnimationFrame(() => (sent ? doneRef : firstRef).current?.focus())
    return () => cancelAnimationFrame(raf)
  }, [sent])

  const submit = async () => {
    if (!reason || busy) return
    setBusy(true); busyRef.current = true
    try {
      const res = await api.settings.safety.report({
        targetType, targetId, reason, details: details.trim(),
      })
      /* Three tells, most certain first: an id this tab already filed; a state
         past SUBMITTED (a brand-new row is always SUBMITTED, so TRIAGED can
         only be a row that was already in the queue); and last a createdAt
         that is not fresh, which survives a reload but leans on the client
         clock being roughly right. */
      const known = res?.id && filedIds.has(res.id)
      const moved = !!res?.state && res.state !== 'SUBMITTED'
      const made = parseServerDate(res?.createdAt)
      const stale = made && Date.now() - made.getTime() > FRESH_MS
      if (res?.id) filedIds.add(res.id)
      busyRef.current = false
      setBusy(false)
      setSent(known || moved || stale ? 'duplicate' : 'new')
    } catch (e) {
      busyRef.current = false
      setBusy(false)
      /* 429 is already toasted globally (http.js) with the cooldown. Keep the
         dialog open — closing it would throw away the reason and details the
         user typed, which is the only part they cannot get back. */
      if (e?.status === 429) return
      showToast('Could not submit the report', 'err')
    }
  }

  const label = targetLabel || friendlyTarget(targetType)
  const excerpt = typeof subject === 'string' ? subject.trim().slice(0, SUBJECT_MAX) : ''
  const duplicate = sent === 'duplicate'

  const footer = sent ? (
    <Button type="button" ref={doneRef} className="max-sm:h-11 max-sm:flex-1" onClick={() => onClose(true)}>Done</Button>
  ) : (
    <>
      <Button type="button" variant="outline" className="max-sm:h-11 max-sm:flex-1" onClick={dismiss} disabled={busy}>Cancel</Button>
      <Button type="button" className="max-sm:h-11 max-sm:flex-1" disabled={busy || !reason} onClick={submit}>
        {busy ? 'Submitting…' : 'Submit report'}
      </Button>
    </>
  )

  return (
    <AppSheet
      name="report"
      title={sent ? 'Report received' : `Report ${label}`}
      detents={['half', 'full']}
      initialDetent="half"
      modal
      pauseHost
      dismissible={!busy}
      onClose={dismiss}
      footer={<div className="nb flex items-center justify-end gap-2">{footer}</div>}
    >
    {sent ? (
      <div className="nb flex flex-col gap-3 text-start">
        {/* role=status: the outcome replaces the body in place and focus
            only moves to "Done", which on its own announces nothing. */}
        <div role="status"
          className={cn('flex items-start gap-2.5 rounded-card p-3 text-sm leading-relaxed text-foreground [&_.ico]:mt-0.5 [&_.ico]:size-[1.125rem] [&_.ico]:flex-none',
            duplicate ? 'bg-info-soft [&_.ico]:text-info' : 'bg-success-soft [&_.ico]:text-success')}>
          <Icon name={duplicate ? 'info' : 'check'}/>
          <span>
            {duplicate
              ? 'You already reported this for the same reason — that report is still under review, so we have not filed a second one.'
              : 'Thank you. Moderators review every report; your name is never shown to the person you reported.'}
          </span>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          You can follow this report, and appeal a decision once it is made, in{' '}
          {/* Coloured AND underlined, never colour alone. */}
          <Link to="/settings/safety#reports" className="font-medium text-link underline" onClick={() => onClose(true)}>
            Settings → Safety Center
          </Link>.
        </p>
      </div>
    ) : (
      <div className="nb flex flex-col gap-4 text-start">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Reports are reviewed by moderators. Your name is never shown to the person you report.
        </p>

        {excerpt && (
          /* min-w-0 / overflow-wrap: the excerpt is raw user text, and a
             single 160-character token (a pasted URL) in a flex child
             would otherwise widen the whole dialog. */
          <div className="flex items-start gap-2.5 rounded-card bg-muted p-3 text-muted-foreground [&_.ico]:mt-0.5 [&_.ico]:size-4 [&_.ico]:flex-none">
            <Icon name={TARGET_ICONS[targetType] || 'flag'}/>
            <span className="min-w-0 flex-1 text-sm leading-normal text-foreground [overflow-wrap:anywhere]" dir="auto">
              {excerpt}
            </span>
          </div>
        )}

        <div className="flex flex-col gap-1">
          {/* Not a <label>: it names a radiogroup, not a control, and an
              orphan label element is a click target that focuses nothing. */}
          <div className="pb-1 text-sm font-semibold text-foreground" id={`${rid}-reason`}>Reason</div>
          <RadioGroup aria-labelledby={`${rid}-reason`} className="gap-0" value={reason} disabled={busy} onValueChange={setReason}
            /* Radix writes its own `dir` on the group (ltr unless told): follow the page, or the rows read backwards in Arabic. */
            dir={typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr'}>
            {REPORT_REASONS.map(([value, text], i) => (
              <label key={value} htmlFor={`${rid}-r-${value}`}
                className={cn('-mx-2 flex min-h-11 items-center gap-3 rounded-lg px-2 py-1.5 text-callout text-foreground transition-colors',
                  busy ? 'cursor-default opacity-60' : 'cursor-pointer hover:bg-accent', reason === value && 'bg-accent')}>
                <RadioGroupItem id={`${rid}-r-${value}`} value={value} ref={i === 0 ? firstRef : null} className="size-5 [&_svg]:size-2.5"/>
                <span className="min-w-0 flex-1">{text}</span>
              </label>
            ))}
          </RadioGroup>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-semibold text-foreground" htmlFor={`${rid}-details`}>Details (optional)</label>
          <Textarea
            id={`${rid}-details`}
            className="min-h-24 rounded-lg max-sm:text-base"
            value={details}
            disabled={busy}
            placeholder="Add anything the moderators should know (optional)"
            onChange={e => setDetails(e.target.value.slice(0, DETAILS_MAX))}
          />
          {details.length > DETAILS_COUNTER_AT && (
            <div className="text-end text-xs tabular-nums text-muted-foreground">
              {details.length} / {DETAILS_MAX}
            </div>
          )}
        </div>
      </div>
    )}
    </AppSheet>
  )
}
