/* =========================================================
   Settings — shared building blocks for the panel files.
   Group cards, switch / radio / select rows, states, the
   step-up challenge dance, the optimistic cosmetic-section
   hook, and tiny formatters.

   The look is the mobile settings look (grouped rows): a group
   title, an optional helper line, then a rounded group card of
   rows with hairlines — label and helper text on the start
   side, the control on the end side. Built with Tailwind
   classes and shadcn/ui parts; parts of panels that are not
   rewritten yet are styled by styles/nibras/settings.css.

   Two contracts worth knowing before editing a panel:

   1. FEEDBACK BELONGS TO THE ROW, NOT THE SCREEN. An optimistic
      write shows "Saving…" then "Saved" (or "Not saved" plus a
      one-shot revert flash) on the control itself. Use
      `useWriteStatus()` — or `useSection`'s built-in `statusOf`
      — and pass `status` to ToggleRow / ControlRow. Don't toast
      a routine save.

   2. EVERY CARD HAS AN ADDRESS. `<SetCard id="…">` renders a
      focusable <section id> so /settings/<tab>#<id> can scroll,
      focus and flash it, and so the search index can point at
      it. New cards must carry an id and be listed in
      index.data.js.
   ========================================================= */
/* eslint-disable react-refresh/only-export-components */
import React from 'react'
import { Link } from 'react-router-dom'
import { Icon, showToast } from '../ui.jsx'
import { uiPrompt } from './dialogs.jsx'
import { api } from '../../api/index.js'
import { PREFS_EVENT } from '../../lib/prefs.js'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton as UiSkeleton } from '@/components/ui/skeleton'

/* ---------- layout ---------- */

/** One row of a group card: hairline above (not on the first row), 56 px tall at least. */
export const ROW = 'nbs-row flex min-h-14 items-center gap-3 border-t border-separator py-3 first:border-t-0'
/** The button row at the end of a group card. */
export const ACTIONS = 'flex flex-wrap items-center justify-end gap-2 border-t border-separator py-3 first:border-t-0'
/** A two-column form grid inside a group card (one column on a phone). */
export const FORM_GRID = 'grid gap-4 py-4 sm:grid-cols-2'
/** The quiet outline style for an action that removes or signs out (the filled red is kept for the one irreversible act). */
export const DANGER_OUTLINE = 'border-destructive/40 text-danger hover:bg-danger-soft hover:text-danger dark:border-destructive/50'

/** A settings group: title + helper line, then the rounded group card.
 *  `id` gives it a deep-link address (/settings/tab#id) and a copy-link
 *  affordance; it is required for anything the search index can reach. */
export function SetCard({ id, icon, title, sub, danger, actions, children, className = '' }) {
  const copyLink = () => {
    const base = typeof window === 'undefined' ? '' : window.location.origin + window.location.pathname
    copyText(`${base}#${id}`, 'Link to this setting copied')
  }
  return (
    <section
      id={id}
      tabIndex={id ? -1 : undefined}
      className={cn('nbs-card group/card min-w-0 scroll-mt-24 outline-none', className)}
      aria-labelledby={id && title ? `${id}-t` : undefined}
    >
      {title && (
        <div className="flex min-h-9 items-center gap-2 px-1">
          <h3 id={id ? `${id}-t` : undefined}
            className={cn('flex min-w-0 flex-1 items-center gap-2 text-callout font-semibold', danger ? 'text-danger' : 'text-foreground')}>
            {icon && (
              <span className={cn('grid size-5 flex-none place-items-center [&_.ico]:size-[1.125rem]', danger ? 'text-danger' : 'text-muted-foreground')}>
                <Icon name={icon}/>
              </span>
            )}
            <span className="min-w-0 truncate">{title}</span>
          </h3>
          {actions && <div className="flex flex-none items-center gap-2">{actions}</div>}
          {id && (
            <button type="button" onClick={copyLink}
              title="Copy link to this setting" aria-label={`Copy link to ${title}`}
              className="hidden size-8 flex-none place-items-center rounded-full text-muted-foreground opacity-0 outline-none transition-opacity hover:bg-accent hover:text-accent-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover/card:opacity-100 md:grid [&_.ico]:size-4">
              <Icon name="link"/>
            </button>
          )}
        </div>
      )}
      {sub && <p className="mt-0.5 px-1 text-footnote leading-relaxed text-muted-foreground">{sub}</p>}
      <div className={cn('nbs-group mt-2 min-w-0 rounded-card border bg-card px-4 py-1 text-card-foreground',
        danger ? 'border-destructive/40' : 'border-border')}>
        {children}
      </div>
    </section>
  )
}

/** The vertical stack of group cards that makes a section. */
export function Stack({ children, className }) {
  return <div className={cn('flex min-w-0 flex-col gap-7', className)}>{children}</div>
}

/** A subordinate heading inside a group card. Draws its own hairline. */
export function SubHead({ children, className = '' }) {
  return (
    <h4 className={cn('mt-1 border-t border-separator pb-1 pt-4 text-sm font-semibold text-foreground first:mt-0 first:border-t-0 first:pt-3', className)}>
      {children}
    </h4>
  )
}

/** "This setting also lives over there" — the cross-link row for controls
 *  that are deliberately split across tabs. */
export function SeeAlso({ to, children }) {
  return (
    <p className="flex items-center gap-1.5 border-t border-separator py-3 text-footnote text-muted-foreground [&_.ico]:size-3.5 [&_.ico]:flex-none [&_.ico]:text-link rtl:[&_.ico]:-scale-x-100">
      <Icon name="chevright"/>
      <Link to={to} className="rounded-sm font-semibold text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{children}</Link>
    </p>
  )
}

/** The one-line status marker that lives at the end of a settings row. */
function StatusMark({ status }) {
  if (!status || status === 'idle') return null
  const label = status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : 'Not saved'
  return (
    <span aria-hidden="true"
      className={cn('flex-none whitespace-nowrap text-xs font-semibold',
        status === 'saving' ? 'text-muted-foreground' : status === 'saved' ? 'nbs-saved text-success' : 'text-danger')}>
      {label}
    </span>
  )
}

/** The start side of a row: the label and its helper text. */
function RowText({ title, desc, as: As = 'div', ...rest }) {
  return (
    <As className="min-w-0 flex-[1_1_13rem]" {...rest}>
      <span className="block text-callout font-medium leading-snug text-foreground">{title}</span>
      {desc && <span data-set="desc" className="mt-0.5 block max-w-[52ch] text-footnote leading-snug text-muted-foreground">{desc}</span>}
    </As>
  )
}

/** A titled switch row.
 *  `status` drives the inline saving/saved/failed marker and the revert flash. */
export function ToggleRow({ title, desc, on, onToggle, disabled, busy, status, children }) {
  const id = React.useId()
  return (
    <div className={cn(ROW, status === 'failed' && 'nbs-reverted')}>
      <RowText as="label" htmlFor={id} title={title} desc={desc}/>
      {children}
      <StatusMark status={status}/>
      <Switch
        id={id}
        checked={!!on}
        aria-label={typeof title === 'string' ? title : undefined}
        aria-busy={busy || status === 'saving' || undefined}
        disabled={disabled || busy}
        onCheckedChange={() => onToggle?.()}
      />
    </div>
  )
}

/** Single choice from a few short options, as round radios in a row of pills.
 *  options: [[value, label], …] — values may be numbers; the radio group
 *  carries the option's index and hands the real value back. Keyboard: one
 *  tab stop, arrows move and select (the radio group contract). */
export function Seg({ options, value, onChange, disabled, ariaLabel }) {
  const uid = React.useId()
  const idx = options.findIndex(([v]) => v === value)
  return (
    <RadioGroup aria-label={ariaLabel} disabled={disabled}
      value={idx < 0 ? '' : String(idx)}
      onValueChange={(i) => { const [nv] = options[Number(i)] || []; if (nv !== undefined && nv !== value) onChange(nv) }}
      className="flex max-w-full flex-wrap gap-2">
      {options.map(([v, label], i) => (
        <label key={String(v)} htmlFor={`${uid}-${i}`}
          className={cn('inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-pill border border-border ps-2.5 pe-3.5 text-sm font-medium text-foreground transition-colors hover:bg-accent/60 has-[[data-state=checked]]:border-primary/50 has-[[data-state=checked]]:bg-accent has-[[data-state=checked]]:text-accent-foreground max-sm:h-11',
            disabled && 'cursor-default opacity-50')}>
          <RadioGroupItem id={`${uid}-${i}`} value={String(i)}/>
          {label}
        </label>
      ))}
    </RadioGroup>
  )
}

/** Single choice as a list of radio rows (label + helper text), the mobile pick list.
 *  options: [[value, title, desc], …] */
export function RadioRows({ options, value, onChange, disabled, ariaLabel }) {
  const uid = React.useId()
  return (
    <RadioGroup aria-label={ariaLabel} disabled={disabled} value={value == null ? '' : String(value)}
      onValueChange={(v) => { if (v !== String(value)) onChange(v) }} className="flex flex-col gap-0">
      {options.map(([v, title, desc], i) => (
        <label key={String(v)} htmlFor={`${uid}-${i}`}
          className={cn('flex min-h-12 cursor-pointer items-start gap-3 border-t border-separator py-3 first:border-t-0', disabled && 'cursor-default opacity-60')}>
          <RadioGroupItem id={`${uid}-${i}`} value={String(v)} className="mt-0.5"/>
          <span className="min-w-0 flex-1">
            <span className="block text-callout font-medium leading-snug text-foreground">{title}</span>
            {desc && <span className="mt-0.5 block text-footnote leading-snug text-muted-foreground">{desc}</span>}
          </span>
        </label>
      ))}
    </RadioGroup>
  )
}

/** Single choice from a longer list — the shadcn Select.
 *  options: [[value, label, lang?], …]. Hands back a string, like a native select did. */
export function Pick({ value, onChange, options, ariaLabel, disabled, className, id }) {
  /* An item may not carry an empty value, and "" is a real choice here (the default language). */
  const enc = (v) => (v === '' || v == null ? '__none' : String(v))
  return (
    <Select value={enc(value)} onValueChange={(v) => onChange(v === '__none' ? '' : v)} disabled={disabled}>
      <SelectTrigger id={id} aria-label={ariaLabel} className={cn('w-56 max-w-full max-sm:h-11', className)}>
        <SelectValue/>
      </SelectTrigger>
      <SelectContent>
        {options.map(([v, label, lang]) => <SelectItem key={enc(v)} value={enc(v)} lang={lang || undefined}>{label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

/** A titled row whose control (radios / select / button / anything) sits at the end. */
export function ControlRow({ title, desc, status, children }) {
  return (
    <div className={cn(ROW, 'flex-wrap gap-x-4 gap-y-2', status === 'failed' && 'nbs-reverted')}>
      <RowText title={title} desc={desc}/>
      <StatusMark status={status}/>
      {children != null && children !== false && <div className="flex max-w-full flex-none flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

/** A labelled field with a real label/control association. */
export function Field({ label, hint, id, children, className, error }) {
  const auto = React.useId()
  const fid = id || auto
  const kid = React.Children.only(children)
  /* `error` (a node, e.g. <ModerationAlert/>) renders under the control and marks it invalid for assistive tech. */
  const described = [hint ? `${fid}-h` : null, error ? `${fid}-e` : null].filter(Boolean).join(' ') || undefined
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <Label htmlFor={fid}>{label}</Label>
      {React.cloneElement(kid, { id: fid, 'aria-describedby': described, ...(error ? { 'aria-invalid': true } : null) })}
      {hint && <p className="text-footnote leading-snug text-muted-foreground" id={`${fid}-h`}>{hint}</p>}
      {error && <div id={`${fid}-e`}>{error}</div>}
    </div>
  )
}

/** A small status pill. tone: ok | warn | err | info | plain */
export function Chip({ tone = 'plain', icon, children, className }) {
  return <span className={cn('stx-chip', tone, className)}>{icon && <Icon name={icon}/>}{children}</span>
}

/** An inline notice inside a group card. tone: info | warn | err | ok */
export function Note({ tone = 'info', icon, children, className }) {
  return (
    <div className={cn('stx-note', tone, className)}>
      <Icon name={icon || (tone === 'ok' ? 'check' : tone === 'info' ? 'info' : 'alert')}/>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

/** A person (or any named thing) in a list inside a group card: leading node, name, second line, action at the end. */
export function ItemRow({ leading, title, sub, children }) {
  return (
    <div className={ROW}>
      {leading}
      <div className="min-w-0 flex-1">
        <div className="truncate text-callout font-medium text-foreground">{title}</div>
        {sub && <div className="truncate text-footnote text-muted-foreground">{sub}</div>}
      </div>
      {children}
    </div>
  )
}

/* ---------- states ---------- */

/** Content-shaped placeholder — calmer than a spinner for a known layout. */
export function Skeleton({ rows = 3, className = '' }) {
  return (
    <div className={cn('flex flex-col gap-2.5 py-3', className)} aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <UiSkeleton key={i} className={cn('h-3.5', i % 3 === 2 ? 'w-3/5' : i % 2 ? 'w-4/5' : 'w-full')}/>
      ))}
    </div>
  )
}

/** Loading line for a group card. */
export function Loader({ label = 'Loading…' }) {
  return (
    <div role="status" className="flex min-h-14 items-center gap-3 py-4 text-sm text-muted-foreground">
      <span aria-hidden="true" className="size-4 flex-none animate-spin rounded-full border-2 border-border border-t-primary"/>
      {label}
    </div>
  )
}

/** Empty state for a group card. Same props as the app-wide one. */
export function EmptyState({ icon = 'feed', title = 'Nothing here yet', sub, action }) {
  return (
    <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
      <span className="mb-1.5 grid size-12 place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-5"><Icon name={icon}/></span>
      <div className="text-callout font-semibold text-foreground">{title}</div>
      {sub && <p className="max-w-sm text-footnote text-muted-foreground">{sub}</p>}
      {action && (
        <Button type="button" size="sm" className="mt-2" onClick={action.onClick}>
          {action.icon && <Icon name={action.icon}/>}{action.label}
        </Button>
      )}
    </div>
  )
}

/** Error state for a group card. Same props as the app-wide one. */
export function ErrorState({ message = 'Something went wrong', onRetry, actionLabel = 'Try again', traceId }) {
  return (
    <div role="alert" className="flex flex-col items-start gap-2 py-4">
      <p className="flex items-start gap-2 text-sm text-danger [&_.ico]:mt-0.5 [&_.ico]:size-4 [&_.ico]:flex-none"><Icon name="alert"/>{message}</p>
      {traceId && <p className="text-xs text-muted-foreground">Ref: <code className="font-mono">{traceId}</code></p>}
      {onRetry && <Button type="button" variant="outline" size="sm" onClick={onRetry}><Icon name="refresh"/>{actionLabel}</Button>}
    </div>
  )
}

/* ---------- write status ---------- */

const SAVED_MS = 1800

/** Track per-key save status for optimistic writes.
 *  `track(key, promise)` → 'saving' … 'saved' (auto-clears) | 'failed'. */
export function useWriteStatus() {
  const [map, setMap] = React.useState({})
  const timers = React.useRef({})
  const alive = React.useRef(true)
  React.useEffect(() => () => {
    alive.current = false
    Object.values(timers.current).forEach(clearTimeout)
  }, [])

  const set = React.useCallback((key, value) => {
    if (!alive.current) return
    setMap(m => ({ ...m, [key]: value }))
  }, [])

  const track = React.useCallback((key, promise) => {
    clearTimeout(timers.current[key])
    set(key, 'saving')
    return Promise.resolve(promise).then(
      (r) => {
        set(key, 'saved')
        timers.current[key] = setTimeout(() => set(key, 'idle'), SAVED_MS)
        return r
      },
      (e) => {
        set(key, 'failed')
        timers.current[key] = setTimeout(() => set(key, 'idle'), 4000)
        throw e
      },
    )
  }, [set])

  const statusOf = React.useCallback((key) => map[key] || 'idle', [map])
  return { statusOf, track }
}

/* ---------- step-up ---------- */

/** Collect step-up credentials: one masked prompt; a 6-digit entry is treated
 *  as an authenticator code, anything else as the password. Returns
 *  {password} | {code} | null (cancelled).
 *  `twoFactor` tells the prompt whether a code is even possible — with 2FA off
 *  a 6-digit password would otherwise be misrouted to the code branch and
 *  rejected as a bad TOTP. */
export async function stepUpChallenge({ twoFactor = true } = {}) {
  const v = await uiPrompt({
    title: 'Confirm it’s you',
    message: twoFactor
      ? 'This action needs a fresh confirmation. Enter your password — or a 6-digit code from your authenticator app.'
      : 'This action needs a fresh confirmation. Enter your account password.',
    label: twoFactor ? 'Password or 2FA code' : 'Password',
    inputType: 'password',
    confirmLabel: 'Confirm',
    icon: 'shield',
  })
  if (!v) return null
  return twoFactor && /^\d{6}$/.test(v.trim()) ? { code: v.trim() } : { password: v }
}

/** Run a step-up-guarded API action with the standard challenge UI.
 *  Resolves to the action's result; resolves to undefined when cancelled
 *  (already toasted). Rethrows real errors. */
export async function runStepUp(action, opts) {
  try {
    return await api.security.withStepUp(action, () => stepUpChallenge(opts))
  } catch (e) {
    if (e?.cancelled) return undefined
    if (e?.code === 'STEP_UP_BAD_PASSWORD') { showToast('That password is wrong', 'err'); return undefined }
    if (e?.status === 400 && !e?.code) { showToast('That code didn’t match', 'err'); return undefined }   // bare-400 = bad TOTP
    throw e
  }
}

/** Arm the step-up window up front, for actions the backend does NOT guard
 *  but that are irreversible enough to deserve a re-auth (account deletion).
 *  Returns true when armed, false when cancelled/failed (already toasted). */
export async function requireStepUp(opts) {
  const cred = await stepUpChallenge(opts)
  if (!cred) return false
  try {
    await api.security.stepUp(cred)
    return true
  } catch (e) {
    if (e?.code === 'STEP_UP_BAD_PASSWORD') showToast('That password is wrong', 'err')
    else if (e?.status === 400) showToast('That didn’t match', 'err')
    else showToast('Could not confirm it’s you', 'err')
    return false
  }
}

/* ---------- cosmetic section hook ---------- */

/** Load one cosmetic block (`appearance` | `accessibility` | `messages` |
 *  `media`) and expose optimistic per-key edits. Every edit PATCHes just the
 *  changed key (JSON Merge Patch — the safe partial write); on failure the
 *  previous value is restored and the row shows "Not saved". */
export function useSection(section) {
  const [block, setBlock] = React.useState(null)
  const [error, setError] = React.useState(false)
  const [tick, setTick] = React.useState(0)
  const { statusOf, track } = useWriteStatus()
  /* Mirror of the latest block, so setField can read the previous value
     WITHOUT doing work inside a setState updater — updaters must stay pure
     (StrictMode double-invokes them, which would fire every PATCH twice). */
  const blockRef = React.useRef(null)

  React.useEffect(() => {
    let alive = true
    setError(false)
    api.settings.section(section)
      .then(b => { if (alive) { blockRef.current = b || {}; setBlock(b || {}) } })
      .catch(() => { if (alive) { setError(true); blockRef.current = {}; setBlock({}) } })
    return () => { alive = false }
  }, [section, tick])

  const setField = React.useCallback((key, value) => {
    const prevVal = blockRef.current?.[key]
    if (prevVal === value) return Promise.resolve()
    blockRef.current = { ...(blockRef.current || {}), [key]: value }
    setBlock(cur => ({ ...cur, [key]: value }))                 // pure updater
    return track(key, api.settings.patchSection(section, { [key]: value })
      /* appearance/accessibility are applied by the client (lib/prefs.js),
         so a successful write has to tell the applier to re-read. Harmless
         for the sections nothing listens to. */
      .then(() => { window.dispatchEvent(new Event(PREFS_EVENT)) })
      .catch((e) => {
        /* Revert ONLY if this write's optimistic value is still the one
           showing. Otherwise a slow failure would stomp a newer edit that
           already succeeded. */
        setBlock(cur => {
          if (!cur || cur[key] !== value) return cur
          const reverted = { ...cur, [key]: prevVal }
          blockRef.current = reverted
          return reverted
        })
        throw e
      })).catch(() => {})     // the row already says "Not saved"
  }, [section, track])

  const retry = React.useCallback(() => { setBlock(null); setTick(t => t + 1) }, [])

  return { block, setField, statusOf, retry, loading: block === null, error }
}

/* ---------- formatters ---------- */

export function fmtBytes(n) {
  if (n == null || Number.isNaN(+n)) return '—'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = +n, u = 0
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++ }
  // LRI … PDI: keep "277 KB" in order inside right-to-left text (UI-W-006, same as lib/fileMeta.js)
  return `\u2066${v >= 100 || u === 0 ? Math.round(v) : v.toFixed(1)} ${units[u]}\u2069`
}

/** Backend LocalDateTime has no zone suffix but IS UTC — append Z before
 *  parsing so it renders in the viewer's local time. */
export function parseServerDate(s) {
  if (!s) return null
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z')
  return Number.isNaN(d.getTime()) ? null : d
}

export function fmtWhen(s) {
  const d = parseServerDate(s)
  if (!d) return '—'
  const now = Date.now(), diff = now - d.getTime()
  if (diff < 60_000 && diff > -60_000) return 'just now'
  if (diff > 0 && diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`
  if (diff > 0 && diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) +
    ', ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

export function fmtDate(s) {
  const d = parseServerDate(s)
  return d ? d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—'
}

/** A WALL-CLOCK server string (DND muteUntil is stored in the user's DND
 *  timezone, not UTC) — read the parts literally, never shift them. */
export function fmtWall(s) {
  if (!s) return '—'
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(s)
  if (!m) return s
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5])
  return Number.isNaN(d.getTime()) ? s
    : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** SCREAMING_ENUM → Sentence case, for any value with no curated label. */
export function humanEnum(v) {
  if (!v) return ''
  const s = String(v).toLowerCase().replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Copy text with a toast. */
export function copyText(text, msg = 'Copied') {
  navigator.clipboard?.writeText(text).then(() => showToast(msg)).catch(() => showToast('Could not copy', 'err'))
}
