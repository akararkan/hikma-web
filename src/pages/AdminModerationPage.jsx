/* =========================================================
   Admin — the automated-moderation console
   /admin/moderation   (route, sidebar entry and stylesheet are already wired;
   the route is gated to PLATFORM_ADMIN_ROLES in App.jsx, which is NARROWER than
   the backend's ADMIN|MODERATOR|ANALYST — this app has no moderator shell yet.)

   THE STAFF HALF OF THE CONTRACT. Everything in src/lib/moderation.js exists to
   keep a label and a score away from an AUTHOR, because a precise refusal is a
   working oracle for probing the classifier until something gets through. None
   of that applies on this screen: a moderator is *supposed* to see the head, the
   score and the band it was measured against. That is the whole point of the
   page — a queue that only said "risky" would turn every case into a coin flip.

   Four tabs. Two are rendered here (the queue and the ops board); Policy and
   Model are self-contained panels imported below, because threshold tuning and
   the classifier's lifecycle are their own screens with their own step-up dance.

   The wire truths that shape this file — all of them from src/api/moderation.js,
   which was probed against the Java source rather than the published docs:

     1. The three queue filters are NOT composable. The controller is an
        if/else-if chain and `slaBreached` wins, so the entity-type select is
        DISABLED while it is on rather than lying about what the server did.
     2. `counts` is table-wide, not a count of the filtered page. It is labelled
        as such; a filtered view claiming "412 in review" over nine rows reads
        like the console is hiding something.
     3. `preview` is built from an unordered field fetch, so the previewed field
        is arbitrary. It is a hint, never "the body" — every scored field lives
        one click away in the evidence panel.
     4. `fields[].scores` is `{}` (not absent) when the stored blob could not be
        read, and an individual head can be missing from a populated map. An
        absent score means "we don't know", NOT "zero", so it renders as an
        em dash and no bar — six confident 0.00 bars would be a lie.
     5. Chat bodies are withheld from staff BY POLICY. The case
        still carries scores, labels and thresholds, so a decision is still
        possible without reading a private message — and `teachModel` is a
        silent no-op for those cases, so the checkbox is disabled rather
        than promising a training row that will never appear.

   LAYOUT (Tailwind + shadcn/ui, docs/web/PORT_GUIDE.md). A desktop-first
   console inside the app shell: page header with the four tabs as round pills,
   the queue as a table from 900 px and stacked rows below it, filters as round
   pills/selects, a per-row menu, the evidence in a side sheet, confirmations
   as alert dialogs. Presentation only — every call below is the one that was
   always made.

   Single decisions deliberately need NO step-up (per the controller's own design
   note: they are the everyday act). Bulk does, so it runs through the same
   challenge dialog the settings panels use.
   ========================================================= */
import React from 'react'
import { Icon, MediaImage, showToast } from '../components/ui.jsx'
import { runStepUp, parseServerDate, fmtWhen, humanEnum, copyText, Pick } from '../components/settings/shared.jsx'
/* The settings confirm/prompt pair: same promise contract as components/Dialog.jsx, drawn as a shadcn
   AlertDialog (confirm) and Dialog/Drawer (the step-up prompt). The host is mounted at the end of the page. */
import { uiConfirm, SettingsDialogHost, useMinWidth } from '../components/settings/dialogs.jsx'
import {
  api, MODERATION_STATUSES, MODERATED_ENTITY_TYPES, MODERATION_LABELS,
  entityTypeName, isRedactedText, isRedactedType, isImageCase,
} from '../api/index.js'
import { ENTITY_LABEL } from '../lib/moderation.js'
/* Written against the agreed names/paths. Both panels are self-contained and
   take no props — thresholds and the model registry own their own loading,
   error and step-up handling, exactly as this page owns the queue's. */
import { ModerationPolicyPanel } from '../components/admin/ModerationPolicyPanel.jsx'
import { ModerationModelPanel } from '../components/admin/ModerationModelPanel.jsx'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Page, PageHeader, Pills, EmptyState } from '../components/nibras/kit.jsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/admin/table.jsx'
import {
  Panel, SubTitle, Chip, Note, Hint, Kpis, Kpi, Bars, Bar, ScoreMeter, Tick, PickBox, Toolbar, Spacer, TogglePill,
  StoredText, Mono, EmptyLine, RefusedCard, FailCard as KitFailCard, TableSkeleton, PanelSkeleton, FOCUS, INPUT_H,
} from '../components/admin/kit.jsx'

/* ---------------------------------------------------------
   Formatters. Deliberately tiny and local: every one of them
   encodes a fact about this wire, not a general-purpose need.
   --------------------------------------------------------- */

/** Scores are 0..1 doubles. Two decimals is the resolution a human can act on;
 *  the float tail (0.8300000000000001) is noise from the JSON round-trip. */
const score2 = (v) => (Number(v) || 0).toFixed(2)

/** 0..1 → a CSS width, clamped so a malformed score cannot overflow its track
 *  and rounded so the float tail (87.33999999999999%) stays out of the DOM. */
const pctW = (v) => `${(Math.max(0, Math.min(1, Number(v) || 0)) * 100).toFixed(1)}%`

/** Exact counts, never abbreviated — `fmt()` would turn a 12,431-row backlog
 *  into "12.4k", and the whole reason to show a queue depth is the real number. */
const count = (n) => Number(n || 0).toLocaleString()

/** A percentage the server already computed. It arrives as a double like
 *  93.75; one decimal is honest without implying more precision than a small
 *  window can carry. */
const pct1 = (v) => `${(Number(v) || 0).toFixed(1)}%`

/** ms → the coarsest unit that still reads precisely. Case ages run from a few
 *  hundred milliseconds (an inline clear) to days (a forgotten backlog). */
function fmtDur(ms) {
  const s = Math.max(0, Math.round(Math.abs(Number(ms) || 0) / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ${m % 60}m`
  const d = Math.floor(h / 24)
  return `${d}d ${h % 24}h`
}

/** The uppercase enum name → the noun the server uses in its own notification
 *  bodies, so the console and the author's bell never disagree about what was
 *  held. `entityLabel` on the row says the same thing; this is the fallback for
 *  a type the wire names but ENTITY_LABEL has not been taught yet. */
const kindOf = (type, fallback) => fallback || ENTITY_LABEL[entityTypeName(type)] || 'content'

/* Chip tones. Nothing here is a value judgement about the AUTHOR — it is the
   state of the CASE, which is what a moderator triages on. */
const STATUS_TONE = { IN_REVIEW: 'warn', PENDING: 'info', APPROVED: 'ok', REJECTED: 'err' }
const VERDICT_TONE = { APPROVE: 'ok', REVIEW: 'warn', REJECT: 'err' }
const REASON_TONE = {
  BLOCKLIST: 'err', SLA_BREACH: 'warn', INFERENCE_UNAVAILABLE: 'warn',
  MODEL: 'info', ADMIN: 'plain', DISABLED: 'plain', NO_TEXT: 'plain',
  /* The image gate's fail-open marker: the scorer was down, this image
     published UNSCORED (maxScore 0.0 means "never scored", not "clean"). */
  MODEL_UNAVAILABLE: 'warn',
}

/** A coarse read of the list's single `maxScore`. The queue rows carry NO
 *  bands — those arrive with the case detail — so this cannot be the verdict
 *  and must not pretend to be: it is a "look here first" tint, and the real
 *  band comparison happens per label in the evidence panel. */
const listFill = (s) => (s >= 0.8 ? 'hi' : s < 0.3 ? 'lo' : '')

/* 401/403 are one situation to the reader: the signed-in account cannot do
   this, and the likeliest cause is a stale session rather than a real demotion.
   STEP_UP_REQUIRED is carved out — it is also a 403, but it means "confirm it's
   you", and runStepUp() already answers it with the challenge dialog. */
const isDenied = (e) => (e?.status === 401 || e?.status === 403) && e?.code !== 'STEP_UP_REQUIRED'
const errorCopy = (e) => (isDenied(e) ? 'This account may no longer have moderator rights — the server refused with 401/403.' : (e?.message || e?.code || 'The request failed.'))

/** The in-page rights refusal. The route is already gated, so reaching this
 *  means the SESSION went stale (or the role changed underneath the tab) —
 *  which is a different fix from "you are on the wrong page", and worth saying. */
function DeniedCard({ error }) {
  return (
    <RefusedCard>
      <p>
        The moderation endpoints answered <b>HTTP {error?.status || '403'}</b>. This route is gated to platform
        administrators, so the usual cause is a session that expired or an account whose role changed since this tab
        was opened — not a bad request.
      </p>
      <p>Sign in again and reload. Nothing was decided, re-scored or written.</p>
    </RefusedCard>
  )
}

/** A failure that is NOT a rights problem. The reader is a moderator debugging
 *  their own queue, so the server's own message and code stay visible. */
function FailCard({ error, onRetry }) {
  return <KitFailCard message={errorCopy(error)} status={error?.status} code={error?.code} onRetry={onRetry}/>
}

/* =========================================================
   QUEUE — one row
   The same parts are laid out twice: as table cells from 900 px and as a
   stacked row below it. Only one of the two is ever mounted.
   ========================================================= */

/** The chips that say what the case is and why it exists. */
function RowChips({ row, filterStatus }) {
  return (
    <>
      <span className="text-xs font-bold uppercase text-link">{kindOf(row.entityType, row.entityLabel)}</span>
      {/* Only shown when it disagrees with the active filter — which is
          exactly what happens the moment you decide a case without
          re-reading the list, and the row would otherwise look untouched. */}
      {row.status && row.status !== filterStatus && (
        <Chip tone={STATUS_TONE[row.status] || 'plain'}>{humanEnum(row.status)}</Chip>
      )}
      {row.reasonCode && <Chip tone={REASON_TONE[row.reasonCode] || 'plain'}>{humanEnum(row.reasonCode)}</Chip>}
      {row.slaBreached && <Chip tone="err" icon="clock">SLA</Chip>}
      {row.blocklistHit && <Chip tone="err" className="max-w-48 truncate">“{row.blocklistHit}”</Chip>}
    </>
  )
}

/** User text, so dir="auto" — a queue is the one place an Arabic body and
 *  a Latin one sit in the same column. An IMAGE case's preview is the
 *  image URL itself, so show the picture: this queue exists to put eyes
 *  on it. A dead thumbnail is a verdict hint, not a failure — the asset
 *  was already deleted, and the right decision is a no-op approve. */
function RowPreview({ row }) {
  const redacted = isRedactedText(row.preview) || isRedactedType(row.entityType)
  if (isImageCase(row.entityType)) {
    return (
      <span className="mt-1.5 block">
        <MediaImage src={row.preview} alt="" loading="lazy" deadLabel="Image gone — already deleted"
          className="h-14 max-w-32 rounded-sm object-cover"/>
      </span>
    )
  }
  return (
    <span dir="auto" className={cn('mt-1 line-clamp-2 block text-sm leading-normal [overflow-wrap:anywhere]', redacted ? 'italic text-muted-foreground' : 'text-foreground')}>
      {row.preview || 'No stored preview for this case.'}
    </span>
  )
}

function RowAge({ row, now, className }) {
  const waited = parseServerDate(row.submittedAt)
  const due = parseServerDate(row.holdDeadline)
  const overdue = due ? now - due.getTime() : null
  return (
    <span className={cn('flex flex-wrap gap-x-2.5 gap-y-0.5 text-footnote text-muted-foreground', className)}>
      {waited && <span title={fmtWhen(row.submittedAt)}>waiting {fmtDur(now - waited.getTime())}</span>}
      {overdue != null && (
        overdue > 0
          ? <span className="font-medium text-danger">hold ended {fmtDur(overdue)} ago</span>
          : <span>hold ends in {fmtDur(-overdue)}</span>
      )}
    </span>
  )
}

function RowFacts({ row, className }) {
  if (!(row.authorPriorRejections > 0) && !row.modelVersion && !row.entityRef) return null
  return (
    <span className={cn('flex flex-wrap gap-x-2.5 gap-y-0.5 text-footnote text-muted-foreground', className)}>
      {row.authorPriorRejections > 0 && (
        <span>author has {count(row.authorPriorRejections)} prior rejection{row.authorPriorRejections === 1 ? '' : 's'}</span>
      )}
      {row.modelVersion && <span>{row.modelVersion}</span>}
      {row.entityRef && <span title={row.entityRef}>ref {String(row.entityRef).slice(0, 8)}</span>}
    </span>
  )
}

function RowScore({ row }) {
  const topScore = Number(row.topScore || 0)
  return (
    <ScoreMeter value={score2(topScore)} width={pctW(topScore)} tone={listFill(topScore) || 'band'}
      title={`Highest score across every scored field: ${topScore}`}/>
  )
}

/** The row's own menu. It carries no decision: a single decision is taken in
 *  the evidence panel, where the reason and the training flag live. */
function RowMenu({ row, picked, onOpen, onPick }) {
  const kind = kindOf(row.entityType, row.entityLabel)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="max-md:size-11 [&_.ico]:size-5"
          aria-label={`More actions for this ${kind} case`}>
          <Icon name="more"/>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuItem className="max-md:min-h-11" onSelect={() => onOpen(row.caseId)}>
          <Icon name="doc"/>Open the evidence
        </DropdownMenuItem>
        <DropdownMenuItem className="max-md:min-h-11" onSelect={() => onPick(row.caseId, !picked)}>
          <Icon name={picked ? 'close' : 'check'}/>{picked ? 'Remove from the selection' : 'Select for a bulk decision'}
        </DropdownMenuItem>
        <DropdownMenuSeparator/>
        <DropdownMenuItem className="max-md:min-h-11" onSelect={() => copyText(String(row.caseId), 'Case id copied')}>
          <Icon name="copy"/>Copy the case id
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * The row is NOT one big button: it has to hold a real checkbox for bulk
 * selection and a menu, and a control inside a button is invalid HTML that
 * browsers resolve by swallowing the click. So the checkbox and the menu are
 * their own controls and the case column is the button that opens the case.
 */
const OPEN_BTN = cn('block w-full min-w-0 rounded-sm text-start', FOCUS)

function QueueTableRow({ row, now, selected, picked, onOpen, onPick, filterStatus }) {
  const kind = kindOf(row.entityType, row.entityLabel)
  return (
    <TableRow data-nb-row="" tabIndex={-1} data-state={selected ? 'selected' : undefined} className="outline-none focus-visible:bg-muted/50">
      <TableCell className="w-12 px-1.5 align-top">
        <PickBox checked={picked} onChange={(on) => onPick(row.caseId, on)} label={`Select this ${kind} case for a bulk decision`}/>
      </TableCell>
      <TableCell className="align-top">
        <button type="button" className={OPEN_BTN} onClick={() => onOpen(row.caseId)}
          aria-current={selected ? 'true' : undefined} aria-label={`Open the evidence for this ${kind} case`}>
          <span className="flex flex-wrap items-center gap-2"><RowChips row={row} filterStatus={filterStatus}/></span>
          <RowPreview row={row}/>
          <RowFacts row={row} className="mt-1"/>
        </button>
      </TableCell>
      <TableCell className="w-44 align-top"><RowAge row={row} now={now} className="flex-col pt-0.5"/></TableCell>
      <TableCell className="w-40 align-top">
        <span className="flex flex-col items-start gap-1.5 pt-0.5">
          <RowScore row={row}/>
          {row.topLabel && <Chip>{row.topLabel}</Chip>}
        </span>
      </TableCell>
      <TableCell className="w-12 px-1.5 align-top"><RowMenu row={row} picked={picked} onOpen={onOpen} onPick={onPick}/></TableCell>
    </TableRow>
  )
}

function QueueStackedRow({ row, now, selected, picked, onOpen, onPick, filterStatus }) {
  const kind = kindOf(row.entityType, row.entityLabel)
  return (
    <li data-nb-row="" tabIndex={-1}
      className={cn('flex items-start gap-1 border-b border-separator px-1 py-2 outline-none last:border-b-0 focus-visible:bg-muted/50', selected && 'bg-accent/60')}>
      <PickBox checked={picked} onChange={(on) => onPick(row.caseId, on)} label={`Select this ${kind} case for a bulk decision`}/>
      <button type="button" className={cn(OPEN_BTN, 'flex-1 py-1.5')} onClick={() => onOpen(row.caseId)}
        aria-current={selected ? 'true' : undefined} aria-label={`Open the evidence for this ${kind} case`}>
        <span className="flex flex-wrap items-center gap-2"><RowChips row={row} filterStatus={filterStatus}/></span>
        <RowPreview row={row}/>
        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <RowScore row={row}/>
          {row.topLabel && <Chip>{row.topLabel}</Chip>}
        </span>
        <RowAge row={row} now={now} className="mt-1.5"/>
        <RowFacts row={row} className="mt-0.5"/>
      </button>
      <RowMenu row={row} picked={picked} onOpen={onOpen} onPick={onPick}/>
    </li>
  )
}

/* =========================================================
   QUEUE — the evidence panel (the content of the side sheet)
   The reason this screen exists: every scored FIELD, every head, against the
   band that actually applied to this entity type.
   ========================================================= */
const FIELD = 'flex flex-col gap-2 border-t border-separator pt-3'

function CaseDetail({ caseId, onDecided }) {
  const [data, setData] = React.useState(null)
  const [error, setError] = React.useState(null)
  const [busy, setBusy] = React.useState('')
  const [reason, setReason] = React.useState('')
  const [teach, setTeach] = React.useState(false)
  const [rescored, setRescored] = React.useState(null)
  const [tick, setTick] = React.useState(0)

  React.useEffect(() => {
    let alive = true
    setData(null); setError(null)
    api.moderation.review.get(caseId)
      .then(d => { if (alive) setData(d) })
      .catch(e => { if (alive) setError(e) })
    return () => { alive = false }
  }, [caseId, tick])

  /* Keyed on caseId ALONE, not on the reload tick. A re-score bumps the tick to
     pull fresh evidence, and clearing the outcome here would erase the very
     sentence that explains why the panel just reloaded. A fresh CASE, though,
     gets a fresh decision: carrying a reason typed for the previous one into
     this one would attach the wrong sentence to a permanent record. */
  React.useEffect(() => { setReason(''); setTeach(false); setRescored(null) }, [caseId])

  const summary = data?.summary
  const th = data?.thresholds
  const bands = th?.bands || {}
  /* Decided off the entity TYPE, not off the text: it has to be known before any
     field arrives, and a chat case whose fields failed to load is still redacted. */
  const redacted = isRedactedType(summary?.entityType)
  /* MEDIA_IMAGE breaks the text mold everywhere it matters — see isImageCase()
     in api/moderation.js for the five wire truths this panel honors below. */
  const imageCase = isImageCase(summary?.entityType)

  const decide = async (action) => {
    setBusy(action)
    try {
      const row = await api.moderation.review.decide(caseId, {
        action,
        reason: reason.trim() || undefined,
        /* Never sent for a chat case OR an image case: the server accepts it,
           returns outcome "ok", and quietly does nothing (an image case holds a
           URL, and a URL must never enter the text training set). */
        teachModel: teach && !redacted && !imageCase,
      })
      setData(d => (d && row ? { ...d, summary: row } : d))
      onDecided?.(row)
      showToast(action === 'APPROVE' ? 'Case approved' : 'Case rejected', action === 'APPROVE' ? 'ok' : 'warn')
    } catch (e) {
      showToast(errorCopy(e), 'err')
    } finally {
      setBusy('')
    }
  }

  const rescore = async () => {
    setBusy('rescore')
    try {
      const res = await api.moderation.review.rescore(caseId)
      const status = res?.status
      /* `GONE` is a SYNTHETIC value, not a ModerationStatus — the case row no
         longer exists. It must never reach a status formatter that assumes the
         enum, so it gets its own branch and its own sentence. */
      if (status === 'GONE') {
        setRescored({ gone: true })
        showToast('That case no longer exists', 'warn')
      } else {
        setRescored({ status })
        setTick(t => t + 1)               // re-read: the verdict and the fields may have moved
        showToast(`Re-scored — ${humanEnum(status) || 'unchanged'}`)
      }
    } catch (e) {
      showToast(errorCopy(e), 'err')
    } finally {
      setBusy('')
    }
  }

  const teachTitle = imageCase
    ? 'The server ignores teachModel for image cases — there is no image retraining loop, and a URL must never enter the text training set.'
    : redacted ? 'The server ignores teachModel for chat cases.' : 'Promote this text into the labelled training set.'

  return (
    <>
      <SheetHeader className="flex-row items-center gap-2 border-b border-separator py-2 ps-4 pe-2">
        <span className="grid size-5 flex-none place-items-center text-muted-foreground [&_.ico]:size-[1.125rem]"><Icon name="doc"/></span>
        <SheetTitle className="min-w-0 flex-1 truncate text-lg first-letter:uppercase">
          {summary ? kindOf(summary.entityType, summary.entityLabel) : 'Case'}
        </SheetTitle>
        {summary?.status && <Chip tone={STATUS_TONE[summary.status] || 'plain'}>{humanEnum(summary.status)}</Chip>}
        <SheetClose asChild>
          <Button type="button" variant="ghost" size="icon-lg" className="size-11 flex-none [&_.ico]:size-5" aria-label="Close the evidence panel">
            <Icon name="close"/>
          </Button>
        </SheetClose>
      </SheetHeader>
      <SheetDescription className="sr-only">Every scored field of this case, each classifier head against its band, and the decision.</SheetDescription>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
        {/* A missing case is 400 MODERATION_CASE_NOT_FOUND, never a 404 — so the
            "it's gone" branch has to live in the error handler, not in a status
            check. It is a routine outcome here: a case can be deleted with its
            content while the list page is still on screen. */}
        {error && (error.code === 'MODERATION_CASE_NOT_FOUND'
          ? <Note tone="warn">This case no longer exists — it was decided and cleaned up, or its content was deleted. Refresh the queue.</Note>
          : isDenied(error) ? <DeniedCard error={error}/> : <FailCard error={error} onRetry={() => setTick(t => t + 1)}/>)}

        {!data && !error && (
          <div role="status" aria-label="Loading the evidence…" aria-busy="true" className="flex flex-col gap-3">
            <Skeleton className="h-3.5 w-3/5"/>
            <Skeleton className="h-3.5 w-11/12"/>
            <Skeleton className="mt-2 h-20 rounded-md"/>
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-3"/>)}
          </div>
        )}

        {data && (
          <>
            {/* The band that applied, stated before any bar is drawn — a score
                means nothing without it. Note the casing asymmetry in one payload:
                summary.entityType is UPPERCASE, thresholds.entityType is the
                lowercase key(). Both are shown as the plain noun instead. */}
            <Hint as="div" className="flex flex-wrap gap-x-3 gap-y-0.5">
              {/* The payload ships the six TEXT bands even for an image case
                  (thresholdView is generic) — but they never applied to it, so
                  naming them here would be a lie about how it was decided. */}
              {!imageCase && <span>bands for <b>{kindOf(th?.entityType)}</b></span>}
              {th?.holdMs != null && !imageCase && <span>hold ceiling {fmtDur(th.holdMs)}</span>}
              {th?.fallback && <span>fallback {humanEnum(th.fallback)}</span>}
              {summary?.submittedAt && <span>submitted {fmtWhen(summary.submittedAt)}</span>}
              {summary?.decidedAt && <span>decided {fmtWhen(summary.decidedAt)}</span>}
            </Hint>
            {imageCase ? (
              <Hint>
                An image case: it scored inside the <b>image.review–image.block</b> band (Policy tab), published
                immediately, and is live right now. <b>Approve</b> closes the case and changes nothing.{' '}
                <b>Reject deletes the whole media asset — every rendition, irreversibly</b> — and notifies the author;
                the post or story that embedded it keeps its text.
              </Hint>
            ) : (
              <Hint>
                A head at or above its <b>low</b> edge sends the field to review (blue); at or above <b>high</b> it is a
                reject (red). Everything below both is inside the band and reads as approve.
              </Hint>
            )}

            {redacted && (
              <Note tone="info" icon="eyeoff" role="note">
                Message bodies are withheld from staff by design. The scores, labels and thresholds below are the whole
                evidence for this case — that is deliberate, so a private message can be judged without being read.
              </Note>
            )}

            {rescored && (
              <Note tone={rescored.gone ? 'warn' : 'info'} icon="refresh">
                {rescored.gone
                  ? 'Re-score found no case row — it has already been removed.'
                  : <>Re-scored against the current thresholds: <b>{humanEnum(rescored.status) || 'unchanged'}</b>. A case still inside its hold window comes back <b>Pending</b> unchanged — that is not a failure.</>}
              </Note>
            )}

            {(data.fields || []).length === 0 && (
              <EmptyLine>This case has no stored fields. Nothing was scored — decide on the summary alone.</EmptyLine>
            )}

            {(data.fields || []).map((f, i) => {
              /* IMAGE case: one field named `image` whose `text` is the asset URL
                 and whose scores are keyed `nsfw`/`normal` — none of the six text
                 labels below apply, so it gets its own renderer. `scores` is {}
                 exactly when the scorer was down (reasonCode MODEL_UNAVAILABLE):
                 this image is live and NO model ever saw it. */
              if (imageCase) {
                const iScores = f.scores || {}
                const unscored = Object.keys(iScores).length === 0
                const url = /^(https?:)?\//i.test(String(f.text || '')) ? f.text : null
                return (
                  <div className={FIELD} key={f.fieldName ? `${f.fieldName}-${i}` : i}>
                    <div className="flex flex-wrap items-center gap-2">
                      <Mono>{f.fieldName || 'image'}</Mono>
                      {f.verdict && <Chip tone={VERDICT_TONE[f.verdict] || 'plain'}>{humanEnum(f.verdict)}</Chip>}
                      {f.topLabel && !unscored && <Chip>{f.topLabel} {score2(f.topScore)}</Chip>}
                    </div>
                    <MediaImage src={url} alt="The image under review" deadLabel="This image no longer loads"
                      className="max-h-80 max-w-full self-start rounded-md"/>
                    {url && (
                      <Hint>
                        <a href={url} target="_blank" rel="noreferrer" className={cn('rounded-sm font-semibold text-link hover:underline', FOCUS)}>Open full size in a new tab</a> — the case stores
                        this URL, not a copy. A dead link means the asset was already deleted; approve it as a no-op.
                      </Hint>
                    )}
                    {unscored ? (
                      <Hint>
                        <Icon name="alert"/>No scores exist for this image — the scorer was unreachable
                        and the fail-open policy published it unscreened. Your eyes are the first check it has had.
                      </Hint>
                    ) : (
                      <Bars>
                        {['nsfw', 'normal'].map(label => {
                          const raw = iScores[label]
                          const known = raw != null
                          const v = known ? Number(raw) : 0
                          /* No band tint: the image cut points are settings
                             keys the payload does not carry, and tinting
                             against a guessed 0.60 would misstate a retuned
                             gate. The row is here BECAUSE it was in-band. */
                          return (
                            <Bar key={label} label={label} width={known ? pctW(v) : null}>
                              <b>{known ? score2(v) : '—'}</b>
                            </Bar>
                          )
                        })}
                      </Bars>
                    )}
                  </div>
                )
              }
              const isRedacted = isRedactedText(f.text)
              const scores = f.scores || {}
              const unreadable = Object.keys(scores).length === 0
              /* Which heads actually crossed, spelled out — the band is the point
                 of the screen and a colour alone is not a record of a decision. */
              const crossed = MODERATION_LABELS
                .map(label => {
                  const raw = scores[label]
                  if (raw == null) return null
                  const v = Number(raw)
                  const b = bands[label] || {}
                  const high = Number(b.high), low = Number(b.low)
                  if (Number.isFinite(high) && v >= high) return `${label} ${score2(v)} ≥ high ${score2(high)}`
                  if (Number.isFinite(low) && v >= low) return `${label} ${score2(v)} ≥ low ${score2(low)}`
                  return null
                })
                .filter(Boolean)

              return (
                <div className={FIELD} key={f.fieldName ? `${f.fieldName}-${i}` : i}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Mono>{f.fieldName || 'field'}</Mono>
                    {f.verdict && <Chip tone={VERDICT_TONE[f.verdict] || 'plain'}>{humanEnum(f.verdict)}</Chip>}
                    {f.blocklistHit && <Chip tone="err">blocklist “{f.blocklistHit}”</Chip>}
                    {f.topLabel && <Chip>{f.topLabel} {score2(f.topScore)}</Chip>}
                  </div>

                  <StoredText redacted={isRedacted}>{f.text || '(empty)'}</StoredText>

                  {unreadable ? (
                    <Hint>
                      <Icon name="alert"/>The stored score blob for this field was missing or malformed.
                      An empty map means <b>we could not read it</b> — not that every head scored zero.
                    </Hint>
                  ) : (
                    <>
                      <Bars>
                        {MODERATION_LABELS.map(label => {
                          const raw = scores[label]
                          const known = raw != null
                          const v = known ? Number(raw) : 0
                          const b = bands[label] || {}
                          const low = Number(b.low), high = Number(b.high)
                          const over = known && Number.isFinite(high) && v >= high
                          const inBand = known && !over && Number.isFinite(low) && v >= low
                          return (
                            <Bar key={label} label={label} width={known ? pctW(v) : null} tone={over ? 'over' : inBand ? 'band' : ''}>
                              {/* An absent head is not a zero — the model did not
                                  report it, so it renders as an em dash. */}
                              <b>{known ? score2(v) : '—'}</b>{' '}
                              <span className="text-muted-foreground">
                                / {Number.isFinite(low) ? score2(low) : '—'}–{Number.isFinite(high) ? score2(high) : '—'}
                              </span>
                            </Bar>
                          )
                        })}
                      </Bars>
                      <Hint>
                        {crossed.length
                          ? <>Crossed: {crossed.join(' · ')}</>
                          : 'No head reached its review edge on this field.'}
                      </Hint>
                    </>
                  )}
                </div>
              )
            })}

            <div className="border-t border-separator pt-3">
              {imageCase ? (
                <Hint>
                  <b>Reject is irreversible for an image</b>: the whole media asset — original and every rendition — goes
                  to the delete queue, and no re-decision can bring the bytes back. Approve is always safe (the image is
                  already public), including on a dead link, where it is the correct no-op close.
                </Hint>
              ) : (
                <Hint>
                  A decision really applies: rejecting un-publishes the content and approving re-publishes it, because the
                  server clears the applied/notified stamps and re-runs the applier. Deciding an already-decided case is
                  allowed and silent, so a mistake here is fixed by deciding again — not by an undo.
                  {redacted && ' Training promotion is off for chat cases: the server accepts the flag and ignores it.'}
                </Hint>
              )}
            </div>
          </>
        )}
      </div>

      {/* ---------- the decision ---------- */}
      {data && (
        <div className="flex flex-none flex-col gap-2 border-t border-border bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Input className={INPUT_H} maxLength={500}
            placeholder="Reason (optional, 500 characters)" aria-label="Reason for this decision"
            value={reason} onChange={e => setReason(e.target.value)}/>
          <Toolbar>
            <Tick label="Teach the model" title={teachTitle}
              checked={teach && !redacted && !imageCase} disabled={redacted || imageCase} onChange={setTeach}/>
            <Spacer/>
            {/* Disabled, not hidden, for image cases: the endpoint answers but
                deliberately returns the status unchanged (re-scoring would push
                the URL through the TEXT model, which would score it clean and
                quietly auto-approve a flagged image). */}
            <Button type="button" variant="outline" className="max-sm:h-11" disabled={!!busy || imageCase} onClick={rescore}
              title={imageCase ? 'Image cases cannot be re-scored — only a human decides them.' : undefined}>
              <Icon name="refresh"/>{busy === 'rescore' ? 'Re-scoring…' : 'Re-score'}
            </Button>
          </Toolbar>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" className="h-11 sm:h-10" disabled={!!busy} onClick={() => decide('APPROVE')}>
              <Icon name="check"/>{busy === 'APPROVE' ? 'Approving…' : 'Approve'}
            </Button>
            <Button type="button" variant="destructive" className="h-11 sm:h-10" disabled={!!busy} onClick={() => decide('REJECT')}>
              <Icon name="close"/>{busy === 'REJECT' ? 'Rejecting…' : 'Reject'}
            </Button>
          </div>
        </div>
      )}
    </>
  )
}

/* =========================================================
   QUEUE tab
   ========================================================= */
const PILL_SELECT = 'w-auto rounded-pill'

function QueueTab({ filters, setFilters, onCounts }) {
  const [data, setData] = React.useState(null)
  const [error, setError] = React.useState(null)
  const [loading, setLoading] = React.useState(true)
  const [selected, setSelected] = React.useState(null)
  const [picked, setPicked] = React.useState(() => new Set())
  const [bulkReason, setBulkReason] = React.useState('')
  const [bulkTeach, setBulkTeach] = React.useState(false)
  const [bulkBusy, setBulkBusy] = React.useState(false)
  const [bulkErrors, setBulkErrors] = React.useState(null)
  const [now, setNow] = React.useState(() => Date.now())
  /* A table from 900 px, stacked rows below it. Decided in script, not in CSS,
     so a hundred-row page is not mounted twice (thumbnails included). */
  const asTable = useMinWidth(900)

  /* Filter changes are fast and the responses are not ordered, so a stale
     answer can land after a newer one. The sequence number is a ref because it
     has to be written synchronously at call time, before any await. */
  const seq = React.useRef(0)

  const load = React.useCallback(async () => {
    const mine = ++seq.current
    setLoading(true); setError(null)
    try {
      const res = await api.moderation.review.list(filters)
      if (seq.current !== mine) return
      setData(res)
      onCounts(res.counts)
    } catch (e) {
      if (seq.current !== mine) return
      setError(e); setData(null)
    } finally {
      if (seq.current === mine) setLoading(false)
    }
  }, [filters, onCounts])

  React.useEffect(() => { load() }, [load])

  /* Ages are the triage signal, so they cannot silently freeze. The clock is
     STATE read in an effect, not `Date.now()` read during render: a render must
     stay pure, and a row's age is derived from it on every pass. Half a minute
     is well under the coarsest unit fmtDur prints, and the timer only exists
     while rows are on screen — an empty queue must not hold one open. */
  const items = data?.items
  React.useEffect(() => {
    if (!items?.length) return undefined
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(t)
  }, [items])

  const rows = items || []
  const counts = data?.counts

  const patch = (next) => setFilters(f => ({ ...f, ...next, page: next.page ?? 0 }))

  const pick = (id, on) => setPicked(prev => {
    const s = new Set(prev)
    if (on) s.add(id); else s.delete(id)
    return s
  })
  const pageIds = rows.map(r => r.caseId)
  const allPicked = pageIds.length > 0 && pageIds.every(id => picked.has(id))
  const togglePage = () => setPicked(prev => {
    const s = new Set(prev)
    if (allPicked) pageIds.forEach(id => s.delete(id))
    else pageIds.forEach(id => s.add(id))
    return s
  })

  /* A decided row is patched in place rather than dropped. Removing it would
     yank the row out from under the cursor and silently renumber the page; the
     status chip appearing on it says what happened, and Refresh re-reads. */
  const patchRow = React.useCallback((row) => {
    if (!row?.caseId) return
    setData(d => (d ? { ...d, items: d.items.map(it => (it.caseId === row.caseId ? row : it)) } : d))
  }, [])

  /* Only rows on THIS page can be inspected — a selection may span pages and
     the list carries no memory of the rows it has scrolled past. So the warning
     below says "on this page" rather than claiming a count it cannot know. */
  const redactedPicks = rows.filter(r => picked.has(r.caseId) && isRedactedType(r.entityType)).length
  const imagePicks = rows.filter(r => picked.has(r.caseId) && isImageCase(r.entityType)).length

  const bulk = async (action) => {
    const ids = [...picked]
    if (!ids.length) return
    if (ids.length > 100) { showToast('Bulk decisions are limited to 100 cases', 'err'); return }
    const ok = await uiConfirm({
      title: `${action === 'APPROVE' ? 'Approve' : 'Reject'} ${ids.length} case${ids.length === 1 ? '' : 's'}?`,
      message: action === 'REJECT'
        ? `${ids.length} pieces of content will be un-published and their authors notified. Each case is decided independently — a failure on one does not stop the rest.`
        : `${ids.length} pieces of content will be published. Each case is decided independently — a failure on one does not stop the rest.`,
      confirmLabel: action === 'APPROVE' ? 'Approve all' : 'Reject all',
      danger: action === 'REJECT',
      icon: 'shield',
    })
    if (!ok) return

    setBulkBusy(true); setBulkErrors(null)
    try {
      /* The ONE step-up on this tab. Single decisions are deliberately
         unguarded server-side; a hundred at once is not, so one challenge
         covers the batch (see REQUIRES_STEP_UP in api/moderation.js). */
      const res = await runStepUp(() => api.moderation.review.bulk({
        action, caseIds: ids,
        reason: bulkReason.trim() || undefined,
        teachModel: bulkTeach,
      }))
      if (res === undefined) return                       // cancelled at the challenge; already toasted
      const results = Array.isArray(res) ? res : []
      const failed = results.filter(r => r.outcome !== 'ok')
      /* Per-item failures come back INSIDE a 200 as raw exception messages, not
         error codes — so they are rendered as text and never mapped to copy. */
      if (failed.length) setBulkErrors(failed)
      showToast(
        failed.length
          ? `${results.length - failed.length} of ${results.length} decided — ${failed.length} failed`
          : `${results.length} case${results.length === 1 ? '' : 's'} ${action === 'APPROVE' ? 'approved' : 'rejected'}`,
        failed.length ? 'warn' : 'ok',
      )
      setPicked(new Set())
      setSelected(null)
      load()                                              // a batch moves too many rows to patch by hand
    } catch (e) {
      showToast(errorCopy(e), 'err')
    } finally {
      setBulkBusy(false)
    }
  }

  const totalPages = data?.totalPages || 0
  const page = data?.page ?? filters.page
  const rowProps = (row) => ({
    row, now, filterStatus: filters.status,
    selected: selected === row.caseId, picked: picked.has(row.caseId),
    onOpen: setSelected, onPick: pick,
  })

  return (
    <div className="flex flex-col gap-3">
      {/* ---------- filters ---------- */}
      <Pills label="Case status" className="px-0 pb-0" value={filters.status} onChange={(status) => patch({ status })}
        items={MODERATION_STATUSES.map(s => ({ value: s, label: humanEnum(s) }))}/>

      <Toolbar>
        {/* Disabled, not merely ignored: the server's filter chain drops
            entityType whenever slaBreached is set, and a select that still
            looked active would be describing a query that never ran. */}
        <Pick ariaLabel="Content type" className={PILL_SELECT} value={filters.entityType} disabled={filters.slaBreached}
          onChange={(entityType) => patch({ entityType })}
          options={[['', 'All content types'], ...MODERATED_ENTITY_TYPES.map(t => [t, ENTITY_LABEL[t] || t])]}/>

        <TogglePill pressed={filters.slaBreached} onChange={(slaBreached) => patch({ slaBreached })} icon="clock">
          Past the hold ceiling
        </TogglePill>

        <Pick ariaLabel="Sort order" className={PILL_SELECT} value={filters.sort} onChange={(sort) => patch({ sort })}
          options={[['risk', 'Highest score first'], ['oldest', 'Oldest first']]}/>

        <Pick ariaLabel="Cases per page" className={PILL_SELECT} value={filters.pageSize}
          onChange={(v) => patch({ pageSize: Number(v) })}
          options={[25, 50, 100].map(n => [n, `${n} per page`])}/>

        <Spacer/>
        <Button type="button" variant="outline" className="max-sm:h-11" onClick={load} disabled={loading}>
          <Icon name="refresh"/>{loading ? 'Loading…' : 'Refresh'}
        </Button>
      </Toolbar>

      {filters.slaBreached && (
        <Hint>
          The breach filter is not composable with the content type — the server drops the type whenever it is set, so
          this view is <b>every</b> type that ran past its hold ceiling.
        </Hint>
      )}

      {counts && (
        <Hint>
          Table-wide totals (not this filter): <b>{count(counts.inReview)}</b> in review ·{' '}
          <b>{count(counts.pending)}</b> pending · <b>{count(counts.slaBreached)}</b> past the ceiling.
        </Hint>
      )}

      {/* ---------- bulk bar ---------- */}
      {picked.size > 0 && (
        <div role="group" aria-label="Bulk decision" className="flex flex-col gap-2 rounded-card border border-border bg-accent/40 p-3">
          <Toolbar>
            <b className="text-sm font-semibold text-foreground">{picked.size} selected</b>
            <Input className={cn(INPUT_H, 'min-w-44 flex-1 bg-background')} maxLength={500}
              placeholder="Reason for all (optional)" aria-label="Reason for the bulk decision"
              value={bulkReason} onChange={e => setBulkReason(e.target.value)}/>
            <Tick label="Teach the model" checked={bulkTeach} onChange={setBulkTeach}/>
          </Toolbar>
          <Toolbar>
            <Button type="button" className="max-sm:h-11" disabled={bulkBusy || picked.size > 100} onClick={() => bulk('APPROVE')}>
              <Icon name="check"/>Approve
            </Button>
            <Button type="button" variant="destructive" className="max-sm:h-11" disabled={bulkBusy || picked.size > 100} onClick={() => bulk('REJECT')}>
              <Icon name="close"/>Reject
            </Button>
            <Button type="button" variant="ghost" className="max-sm:h-11" disabled={bulkBusy} onClick={() => setPicked(new Set())}>Clear</Button>
            <Spacer/>
            <Hint as="span"><Icon name="shield"/>Bulk decisions ask for your password.</Hint>
          </Toolbar>
        </div>
      )}

      {picked.size > 100 && (
        <Note tone="warn">
          The server takes at most 100 case ids in one batch. Deselect {picked.size - 100} before deciding.
        </Note>
      )}
      {picked.size > 0 && bulkTeach && redactedPicks > 0 && (
        <Note tone="info" icon="eyeoff">
          {redactedPicks} selected case{redactedPicks === 1 ? '' : 's'} on this page {redactedPicks === 1 ? 'is a chat case' : 'are chat cases'} —
          the server ignores training promotion for those and still reports success.
        </Note>
      )}
      {picked.size > 0 && imagePicks > 0 && (
        <Note tone="err" icon="image">
          {imagePicks} selected case{imagePicks === 1 ? ' is an image' : 's are images'} on this page. Rejecting an
          image case <b>permanently deletes the media asset</b> — there is no un-reject that restores the bytes
          {bulkTeach ? ' — and training promotion is silently skipped for image cases' : ''}.
        </Note>
      )}
      {bulkErrors && (
        <Note tone="err">
          {bulkErrors.length} case{bulkErrors.length === 1 ? '' : 's'} could not be decided. The server sends these as
          raw exception messages, not error codes, so they are shown as written:
          {bulkErrors.map(r => (
            <div key={r.caseId}>{String(r.caseId).slice(0, 8)} — {r.error || 'no message'}</div>
          ))}
        </Note>
      )}

      {/* ---------- list ---------- */}
      {isDenied(error) && <DeniedCard error={error}/>}
      {error && !isDenied(error) && <FailCard error={error} onRetry={load}/>}

      {/* With nothing loaded and an error on screen, an empty "0 cases" frame under it would only be noise. */}
      {!(error && !rows.length) && (
      <section aria-label="Cases" aria-busy={loading || undefined} className="min-w-0 overflow-hidden rounded-card border border-border bg-card text-card-foreground">
        <div className="flex min-h-12 items-center gap-1 border-b border-separator ps-1.5 pe-4">
          <PickBox checked={allPicked} disabled={!rows.length} onChange={togglePage} label="Select every case on this page"/>
          <span className="text-sm text-foreground">Select page</span>
          <Spacer/>
          <Hint as="span">{count(data?.totalElements)} case{data?.totalElements === 1 ? '' : 's'} match this filter</Hint>
        </div>

        {loading && !rows.length && <TableSkeleton rows={6} label="Reading the queue…"/>}

        {!loading && !rows.length && !error && (
          <EmptyState icon="checks" className="py-12"
            title={`Nothing ${filters.status === 'IN_REVIEW' ? 'is waiting for a human' : `is ${humanEnum(filters.status).toLowerCase()}`}${
              filters.slaBreached ? ' past its hold ceiling' : ''}${
              filters.entityType && !filters.slaBreached ? ` under ${ENTITY_LABEL[filters.entityType] || filters.entityType}` : ''}.`}
            text="An empty queue is the normal state — almost everything clears automatically in under a second."/>
        )}

        {rows.length > 0 && (asTable ? (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="w-12 px-1.5"><span className="sr-only">Select</span></TableHead>
                <TableHead>Case</TableHead>
                <TableHead className="w-44">Waiting</TableHead>
                <TableHead className="w-40">Top score</TableHead>
                <TableHead className="w-12 px-1.5"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(row => <QueueTableRow key={row.caseId} {...rowProps(row)}/>)}
            </TableBody>
          </Table>
        ) : (
          <ul>
            {rows.map(row => <QueueStackedRow key={row.caseId} {...rowProps(row)}/>)}
          </ul>
        ))}

        {totalPages > 1 && (
          <nav aria-label="Queue pages" className="flex items-center justify-between gap-2 border-t border-separator px-3 py-2">
            <Button type="button" variant="outline" className="max-sm:h-11 rtl:[&_.ico]:-scale-x-100" disabled={page <= 0 || loading}
              onClick={() => setFilters(f => ({ ...f, page: Math.max(0, page - 1) }))}>
              <Icon name="chevleft"/>Previous
            </Button>
            <Hint as="span">Page {page + 1} of {totalPages}</Hint>
            <Button type="button" variant="outline" className="max-sm:h-11 rtl:[&_.ico]:-scale-x-100" disabled={page + 1 >= totalPages || loading}
              onClick={() => setFilters(f => ({ ...f, page: page + 1 }))}>
              Next<Icon name="chevright"/>
            </Button>
          </nav>
        )}
      </section>
      )}

      {/* ---------- evidence, in a side sheet ---------- */}
      <Sheet open={!!selected} onOpenChange={(open) => { if (!open) setSelected(null) }}>
        <SheetContent side="right" showCloseButton={false} className="w-full gap-0 sm:max-w-xl">
          {selected && <CaseDetail key={selected} caseId={selected} onDecided={patchRow}/>}
        </SheetContent>
      </Sheet>
    </div>
  )
}

/* =========================================================
   METRICS tab — the ops board
   Roles widen here (ANALYST is admitted), which is a hint about what it is for:
   it is the only read on this console that answers "is the machine healthy",
   not "is this piece of content allowed".
   ========================================================= */
const WINDOWS = [[1, 'Last hour'], [6, 'Last 6 hours'], [24, 'Last 24 hours'], [168, 'Last 7 days'], [720, 'Last 30 days']]

function MetricsTab() {
  const [win, setWin] = React.useState(24)
  const [m, setM] = React.useState(null)
  const [error, setError] = React.useState(null)
  const [loading, setLoading] = React.useState(true)
  const [tick, setTick] = React.useState(0)

  React.useEffect(() => {
    let alive = true
    setLoading(true); setError(null)
    api.moderation.review.metrics({ windowHours: win })
      .then(r => { if (alive) { setM(r); setError(null) } })
      .catch(e => { if (alive) { setError(e); setM(null) } })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [win, tick])

  if (isDenied(error)) return <DeniedCard error={error}/>
  if (error) return <FailCard error={error} onRetry={() => setTick(t => t + 1)}/>
  if (loading && !m) return <div className="flex flex-col gap-4"><PanelSkeleton label="Reading the ops board…"/><PanelSkeleton/></div>
  if (!m) return null

  const queue = m.queue || {}
  const volume = m.volume || {}
  const bands = m.bands || {}
  const model = m.model || {}
  const dataset = m.dataset || {}
  const labels = m.labels || []
  const sla = m.sla || []
  const byType = Object.entries(volume.byEntityType || {}).filter(([, statuses]) => Object.keys(statuses || {}).length > 0)
  const idleTypes = Object.keys(volume.byEntityType || {}).length - byType.length
  /* The status columns of the volume table: the enum's order first, then
     anything the wire names that the enum has not been taught yet. */
  const seenStatuses = new Set(byType.flatMap(([, statuses]) => Object.keys(statuses)))
  const statusCols = [...MODERATION_STATUSES.filter(s => seenStatuses.has(s)), ...[...seenStatuses].filter(s => !MODERATION_STATUSES.includes(s))]

  return (
    <div className="flex flex-col gap-4">
      <Toolbar>
        <Pick ariaLabel="Reporting window" className={PILL_SELECT} value={win} onChange={(v) => setWin(Number(v))} options={WINDOWS}/>
        <Spacer/>
        <Button type="button" variant="outline" className="max-sm:h-11" onClick={() => setTick(t => t + 1)} disabled={loading}>
          <Icon name="refresh"/>{loading ? 'Loading…' : 'Refresh'}
        </Button>
      </Toolbar>

      {/* The server's own switch, surfaced rather than smoothed over: with
          moderation off, every tile below is a record of a machine that is not
          running. */}
      {m.enabled === false && (
        <Note tone="warn">
          <b>Automated moderation is switched off.</b> Nothing is being scored — only the keyword blocklist is
          enforced. Every number below is history from before it was disabled.
        </Note>
      )}

      <Panel icon="hourglass" title="Queue">
        <Kpis>
          <Kpi value={count(queue.inReview)} label="Waiting for a human" tone={queue.inReview > 0 ? 'warn' : 'good'}/>
          <Kpi value={count(queue.pending)} label="Still being scored"/>
          <Kpi value={count(queue.slaBreached)} label="Past the hold ceiling" tone={queue.slaBreached > 0 ? 'bad' : 'good'}/>
          <Kpi value={count(volume.submitted)} label="Submitted in this window"/>
        </Kpis>
        <Hint>
          The three queue tiles are <b>live table-wide counts</b> and ignore the window — only “submitted” is windowed.
        </Hint>
      </Panel>

      <Panel icon="trending" title="Where the decisions came from">
        <Kpis>
          <Kpi value={pct1(bands.autoDecidedPercent)} label="Decided without a human"
            tone={Number(bands.autoDecidedPercent) >= 95 ? 'good' : Number(bands.autoDecidedPercent) >= 80 ? '' : 'warn'}/>
          <Kpi value={count(bands.autoApproved)} label="Auto-approved"/>
          <Kpi value={count(bands.autoRejected)} label="Auto-rejected"/>
          <Kpi value={count(bands.sentToReview)} label="Sent to review"/>
          <Kpi value={count(bands.decidedByHuman)} label="Decided by a human"/>
        </Kpis>
        <Hint>
          These count outcomes inside the window, so a quiet hour makes the percentage swing on a handful of cases.
          Read it next to the volume, never on its own.
        </Hint>
      </Panel>

      <Panel icon="sparkle" title="Model">
        <Toolbar>
          <Chip tone={model.inferenceUp ? 'ok' : 'err'} icon={model.inferenceUp ? 'check' : 'close'}>
            {model.inferenceUp ? 'Inference up' : 'Inference down'}
          </Chip>
          <Chip tone={model.circuit === 'OPEN' ? 'err' : 'ok'}>Circuit {humanEnum(model.circuit) || 'unknown'}</Chip>
          <Chip tone={model.trainingUp ? 'ok' : 'plain'}>{model.trainingUp ? 'Training service up' : 'Training service unreachable'}</Chip>
          {model.registryInSync === false && <Chip tone="warn">Registry out of sync</Chip>}
        </Toolbar>

        <Kpis>
          {/* residentVersion is dropped from the payload when null, so an absent
              key means "the container never told us", not "version none". */}
          <Kpi value={model.residentVersion || '—'} label="Version the container is serving"
            tone={model.residentVersion ? '' : 'warn'}
            title={model.residentVersion ? undefined : 'The inference container did not report a version.'}/>
          {/* activeVersion is only added to the payload when an ACTIVE row
              exists, so its absence is a fact worth showing, not a blank. */}
          <Kpi value={model.activeVersion?.version || '—'} label="ACTIVE in the registry"
            tone={model.activeVersion ? '' : 'warn'}
            title={model.activeVersion ? undefined : 'No version is marked ACTIVE in the registry.'}/>
          <Kpi value={count(model.calls)} label="Inference calls"/>
          <Kpi value={count(model.failures)} label="Failures" tone={model.failures > 0 ? 'warn' : 'good'}/>
          <Kpi value={`${count(model.avgLatencyMs)} ms`} label="Average latency"/>
        </Kpis>

        {model.registryInSync === false && (
          <Note tone="warn">
            The container is serving a different model than the registry's ACTIVE row. Until they agree, the scores on
            this board and the version stamped on new cases describe two different classifiers.
          </Note>
        )}
        {/* Server text, shown verbatim — the reader is debugging a container. */}
        {model.inferenceError && <Note tone="err">{model.inferenceError}</Note>}
        {model.lastError && model.lastError !== model.inferenceError && (
          <Note tone="warn" icon="clock">Last error seen: {model.lastError}</Note>
        )}
        {model.activeVersion && (
          <Hint>
            ACTIVE <b>{model.activeVersion.version}</b> · macro-F1 {model.activeVersion.macroF1 == null ? '—' : Number(model.activeVersion.macroF1).toFixed(3)} ·
            trained on {count(model.activeVersion.trainingExamples)} examples · promoted {fmtWhen(model.activeVersion.promotedAt)}
          </Hint>
        )}

        {/* ---- the IMAGE scorer, riding the same model block ----
            `imageInferenceUp` is present whenever the backend runs the image
            gate; an absent key means an older backend, and the section simply
            doesn't render rather than claiming an outage. Down ≠ blocked
            uploads: under the default FAIL_OPEN_SHADOW they publish unscreened
            and pile into the queue flagged MODEL_UNAVAILABLE. */}
        {model.imageInferenceUp !== undefined && (
          <>
            <SubTitle>Image screening</SubTitle>
            <Toolbar>
              <Chip tone={model.imageInferenceUp ? 'ok' : 'err'} icon={model.imageInferenceUp ? 'check' : 'close'}>
                {model.imageInferenceUp ? 'Scorer up' : 'Scorer down'}
              </Chip>
              <Chip tone={model.imageCircuit === 'OPEN' ? 'err' : 'ok'}>Circuit {humanEnum(model.imageCircuit) || 'unknown'}</Chip>
              {model.imageModelVersion && <Chip>{model.imageModelVersion}</Chip>}
            </Toolbar>
            <Kpis>
              <Kpi value={count(model.imageCalls)} label="Images scored"/>
              <Kpi value={count(model.imageFailures)} label="Failures" tone={model.imageFailures > 0 ? 'warn' : 'good'}/>
              <Kpi value={`${count(model.imageAvgLatencyMs)} ms`} label="Average latency"/>
            </Kpis>
            {model.imageInferenceError && <Note tone="err">{model.imageInferenceError}</Note>}
            {!model.imageInferenceUp && (
              <Hint>
                While the scorer is down, uploads follow the <code>image.fallback</code> policy — the default publishes
                them unscreened and files queue cases flagged <b>MODEL_UNAVAILABLE</b>. Work that backlog newest-first
                once the container is back.
              </Hint>
            )}
          </>
        )}
      </Panel>

      <Panel icon="book" title="Training data">
        <Kpis>
          <Kpi value={count(dataset.examples)} label="Labelled examples"/>
          <Kpi value={count(dataset.untrained)} label="Not yet in a trained version" tone={dataset.untrained > 0 ? 'warn' : ''}/>
          <Kpi value={count(dataset.goldenCases)} label="Golden regression cases"/>
        </Kpis>
        <Hint>
          Examples only reach the classifier through a retrain — adding one changes nothing until then. The Model tab
          is where a run is started; the blocklist is the instant lever.
        </Hint>
      </Panel>

      {labels.length > 0 && (
        <Panel icon="filter" title="What the classifier is flagging">
          <Bars>
            {labels.map(l => (
              <Bar key={l.label} label={l.label} width={pctW(l.avgScore)}>
                <b>{score2(l.avgScore)}</b> <span className="text-muted-foreground">avg · {count(l.count)}</span>
              </Bar>
            ))}
          </Bars>
          <Hint>Average top score per head, over cases in this window.</Hint>
        </Panel>
      )}

      {sla.length > 0 && (
        <Panel icon="clock" title="Held past the ceiling, by content type">
          <Bars>
            {sla.map(s => {
              const ratio = s.total ? (Number(s.breached) || 0) / Number(s.total) : 0
              return (
                <Bar key={s.entityType} label={kindOf(s.entityType)} width={pctW(ratio)} tone={ratio > 0 ? 'over' : ''}>
                  <b>{count(s.breached)}</b> <span className="text-muted-foreground">of {count(s.total)} · {pct1(s.withinSlaPercent)} within</span>
                </Bar>
              )
            })}
          </Bars>
        </Panel>
      )}

      <Panel icon="list" title="Volume by content type">
        {byType.length === 0 ? (
          <EmptyLine>Nothing was submitted for scoring in this window.</EmptyLine>
        ) : (
          <>
            <Table containerClassName="-mx-1 w-auto">
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="max-sm:px-1.5">Content type</TableHead>
                  {statusCols.map(s => <TableHead key={s} className="text-end max-sm:px-1.5">{humanEnum(s)}</TableHead>)}
                </TableRow>
              </TableHeader>
              <TableBody>
                {byType.map(([key, statuses]) => (
                  <TableRow key={key}>
                    <TableCell className="font-medium text-foreground first-letter:uppercase max-sm:px-1.5">{kindOf(key)}</TableCell>
                    {/* A status the server did not name for this type is "not
                        reported", never zero — so it is an em dash. */}
                    {statusCols.map(s => (
                      <TableCell key={s} className="text-end tabular-nums max-sm:px-1.5">{statuses[s] == null ? '—' : count(statuses[s])}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {idleTypes > 0 && (
              <Hint>
                {idleTypes} other content type{idleTypes === 1 ? '' : 's'} had no submissions in this window. The server
                sends an empty map for those, which is why they are not listed as zeroes.
              </Hint>
            )}
          </>
        )}
      </Panel>

      <Panel icon="info" title="How to read this board">
        <Hint>
          The window covers volume, band outcomes, label averages and the ceiling table. It does <b>not</b> cover the
          queue counts or the model health block — those are read live at request time.
        </Hint>
        <Hint>
          Absent is not zero. The API omits every null field, so a missing resident version, a missing ACTIVE row and an
          empty status map all mean “not reported” rather than “none”. They are rendered as em dashes here, never as 0.
        </Hint>
        <Hint>
          Timestamps arrive without a real timezone (a literal <code>Z</code> on a zoneless server clock) and are shown
          in this browser's local time. Treat a few hours of skew as possible when correlating with server logs.
        </Hint>
      </Panel>
    </div>
  )
}

/* =========================================================
   The page
   ========================================================= */
const TABS = [
  { key: 'queue', label: 'Queue', icon: 'hourglass' },
  { key: 'metrics', label: 'Metrics', icon: 'trending' },
  { key: 'policy', label: 'Policy', icon: 'settings' },
  { key: 'model', label: 'Model', icon: 'sparkle' },
]

export function AdminModerationPage() {
  const [tab, setTab] = React.useState('queue')
  /* Counts live up here so the tab strip can carry the backlog even while the
     Metrics or Policy tab is on screen — the queue's own state is allowed to
     reset on a tab change (a queue is live; a stale list is worse than a
     refetch), but the FILTER is not, because retyping it every time would make
     the other tabs feel like a punishment. */
  const [counts, setCounts] = React.useState(null)
  const [filters, setFilters] = React.useState({
    status: 'IN_REVIEW', entityType: '', slaBreached: false, sort: 'risk', page: 0, pageSize: 50,
  })
  const current = TABS.find(t => t.key === tab)

  return (
    <Page width="wide">
      <PageHeader title="Moderation" subtitle={<span className="max-sm:hidden">The cases the models would not decide alone come to a person here.</span>}>
        {/* -mx-4 on phones: the header already pads its sides, and the strip scrolls edge to edge. */}
        <Pills label="Moderation console" className="max-sm:-mx-4" value={tab} onChange={setTab}
          items={TABS.map(t => ({
            value: t.key, icon: t.icon,
            /* The backlog rides on the Queue pill as an exact, grouped figure (never "12.4k"). */
            label: t.key === 'queue' && counts?.inReview > 0
              ? <>{t.label} <span className="text-xs tabular-nums opacity-80">{count(counts.inReview)}</span></>
              : t.label,
          }))}/>
      </PageHeader>

      <div className="px-4 pt-1 sm:px-0">
        <Hint className="mb-4">
          Every text-bearing post, comment, question, answer and message is scored before anyone but its author can
          see it, and every uploaded image is screened for explicit content at ingest.
          <span className="sm:hidden"> The cases the models would not decide alone come to a person here.</span>
        </Hint>

        <div role="tabpanel" aria-label={current?.label}>
          {tab === 'queue' && <QueueTab filters={filters} setFilters={setFilters} onCounts={setCounts}/>}
          {tab === 'metrics' && <MetricsTab/>}
          {/* Both panels are self-contained and take no props: threshold tuning
              and the classifier's lifecycle each own their own reads, writes and
              step-up dance, and neither belongs in a queue's state. */}
          {tab === 'policy' && <ModerationPolicyPanel/>}
          {tab === 'model' && <ModerationModelPanel/>}
        </div>
      </div>

      {/* Confirmations (AlertDialog) and the step-up prompt for every tab of this page. */}
      <SettingsDialogHost/>
    </Page>
  )
}
