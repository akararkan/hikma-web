/* =========================================================
   Reels viewer sheets — More menu (viewer / creator lists, spec §5.7), the long-press quick menu (§6), Details (§4.3)
   and creator Insights (§8). One shell for all of them and for share / QR / collection / download / remix:
   a shadcn Dialog from 600 px, a bottom Drawer below. Focus moves in, Tab stays in, Esc and a tap outside close,
   focus returns to the opener. The video keeps playing behind (§6).
   ========================================================= */
import React from 'react'
import { cn } from '@/lib/utils'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer'
import { Icon } from '../ui.jsx'
import { useMinWidth } from './useMinWidth.js'
import { reelText, fullDateLabel, formatNumber, publishedAtOf } from '../../lib/reelFormat.js'
import { SPEEDS } from '../../lib/reelPrefs.js'
import { REEL_SHORTCUTS } from '../../lib/reelShortcuts.js'
import { buildMoreMenu, buildQuickMenu } from '../../lib/reelMenu.js'

/* In the shell J / K step through the list on screen (CommandMenu), so here they step through reels; the letter K is
   therefore "previous", and Space alone is play / pause. The rest of the list is lib/reelShortcuts.js as written. */
const SHORTCUT_ROWS = REEL_SHORTCUTS.map(([k, d]) => (k === 'Space / K' ? ['Space', d] : k === '↑ / Page Up' ? ['↑ / K / Page Up', d] : [k, d]))

/** The modal shell: a bottom drawer on phones, a centred dialog from 600 px. Round, on the popover surface. */
export function ReelSheet({ title, onClose, children, wide = false }) {
  const big = useMinWidth(600)
  const onOpenChange = (open) => { if (!open) onClose() }
  const body = <div className="nbr-sheet min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4 pt-1 text-callout">{children}</div>
  if (big) {
    return (
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent aria-describedby={undefined} data-reel-sheet
          className={cn('nb flex max-h-[80dvh] flex-col gap-0 overflow-hidden rounded-card border-border bg-popover p-0 text-popover-foreground', wide ? 'sm:max-w-[32.5rem]' : 'sm:max-w-[27.5rem]')}>
          <DialogTitle className="flex-none border-b border-border px-5 py-4 text-start text-lg font-semibold">{title}</DialogTitle>
          {body}
        </DialogContent>
      </Dialog>
    )
  }
  return (
    <Drawer open onOpenChange={onOpenChange}>
      <DrawerContent aria-describedby={undefined} data-reel-sheet
        className="nb max-h-[86dvh] rounded-t-dialog border-border bg-popover pb-[env(safe-area-inset-bottom)] text-popover-foreground">
        <DrawerTitle className="flex-none px-5 pb-2 pt-3 text-start text-lg font-semibold">{title}</DrawerTitle>
        {body}
      </DrawerContent>
    </Drawer>
  )
}

function Item({ icon, label, onClick, danger, disabled, hint, pressed }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} disabled={disabled}
      aria-pressed={pressed === undefined ? undefined : !!pressed}
      className={cn('flex min-h-12 w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start text-callout outline-none transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50 [&_.ico]:size-[1.125rem] [&_.ico]:flex-none',
        danger ? 'text-danger' : 'text-popover-foreground')}>
      {icon && <Icon name={icon}/>}<span className="min-w-0 flex-1">{label}</span>{hint && <span className="text-footnote text-muted-foreground">{hint}</span>}
    </button>
  )
}

function Choice({ label, options, value, onPick }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 px-3 py-2" role="group" aria-label={label}>
      <span className="min-w-28 flex-1 text-callout">{label}</span>
      <div className="inline-flex flex-wrap gap-1.5">
        {options.map(([v, l]) => (
          <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => onPick(v)}
            className={cn('min-h-9 rounded-pill px-3.5 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover',
              value === v ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground hover:bg-accent')}>{l}</button>
        ))}
      </div>
    </div>
  )
}

/** Draws what lib/reelMenu.js returned — rows with no handler never get here, so there is no dead button. */
function MenuEntries({ entries }) {
  return entries.map(e => (e.kind === 'choice'
    ? <Choice key={e.id} label={e.label} value={e.value} onPick={e.run} options={e.options}/>
    : (
      <React.Fragment key={e.id}>
        {e.separatorBefore && <div role="separator" className="mx-3 my-1 h-px bg-border"/>}
        <Item icon={e.icon} label={e.label} onClick={e.run} danger={e.danger} hint={e.hint} pressed={e.pressed}/>
      </React.Fragment>
    )))
}

/** Roving keyboard for a menu: ↑ ↓ Home End move focus between its buttons (role="menu" promises that). */
function Menu({ label, children }) {
  const ref = React.useRef(null)
  const onKeyDown = (e) => {
    const k = e.key
    if (k !== 'ArrowDown' && k !== 'ArrowUp' && k !== 'Home' && k !== 'End') return
    const list = Array.from(ref.current?.querySelectorAll('button:not(:disabled)') || [])
    if (!list.length) return
    const at = list.indexOf(document.activeElement)
    const next = k === 'Home' ? 0
      : k === 'End' ? list.length - 1
        : k === 'ArrowDown' ? (at < 0 ? 0 : (at + 1) % list.length)
          : (at <= 0 ? list.length - 1 : at - 1)
    e.preventDefault()
    list[next]?.focus()
  }
  return <div ref={ref} role="menu" aria-label={label} onKeyDown={onKeyDown}>{children}</div>
}

const DL = 'grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 px-3 py-2.5 text-sm [&_dt]:text-muted-foreground'
const H = 'px-3 pt-3 text-footnote font-bold text-muted-foreground'

const speedLabel = (lang) => (x) => formatNumber(x, { lang, fraction: 2 }) + '×'

/**
 * More (§5.7). `a` = the action handlers; `s` = current playback settings { speed, quality, captions, autoScroll,
 * hasCaptions, translated }. Creator items appear only on the creator's own reel. The list itself comes from
 * lib/reelMenu.js (tested: every entry has a working handler).
 */
export function ReelMoreMenu({ reel, isSelf, lang, a, s, perms, onClose }) {
  const T = (k, v) => reelText(k, lang, v)
  const entries = buildMoreMenu({ reel, isSelf, perms, s, a, T, speeds: SPEEDS, fmtSpeed: speedLabel(lang) })
  return (
    <ReelSheet title={T('more')} onClose={onClose}>
      <Menu label={T('more')}><MenuEntries entries={entries}/></Menu>
    </ReelSheet>
  )
}

/** Long-press / right-click quick menu (§6): Not interested, Save, Copy link, Speed, Clear display. */
export function ReelQuickMenu({ reel, isSelf, lang, a, s, onClose }) {
  const T = (k) => reelText(k, lang)
  const entries = buildQuickMenu({ reel, isSelf, s, a, T, speeds: SPEEDS, fmtSpeed: speedLabel(lang) })
  return (
    <ReelSheet title={T('more')} onClose={onClose}>
      <Menu label={T('more')}><MenuEntries entries={entries}/></Menu>
    </ReelSheet>
  )
}

/** Details (§4.3 / §5.7): full publish date, edit mark, sound, tags, keyboard shortcuts. */
export function ReelDetails({ reel, lang, digits, timeZone, onClose, onTag, onSound, soundLabel }) {
  const T = (k) => reelText(k, lang)
  const at = publishedAtOf(reel)
  return (
    <ReelSheet title={T('details')} onClose={onClose}>
      <dl className={DL}>
        {at && (<><dt>{T('publishedSection')}</dt><dd>{fullDateLabel(at, { lang, timeZone, digits, prefix: false })}</dd></>)}
        {reel?.editedAt && (<><dt>{T('editedSection')}</dt><dd>{fullDateLabel(reel.editedAt, { lang, timeZone, digits, prefix: false })}</dd></>)}
        <dt>{T('soundSection')}</dt>
        <dd>{onSound ? <button type="button" className="rounded-sm font-semibold text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={onSound}><bdi dir="auto">{soundLabel}</bdi></button> : <bdi dir="auto">{soundLabel}</bdi>}</dd>
        {Array.isArray(reel?.tags) && reel.tags.length > 0 && (
          <>
            <dt>{T('tagsSection')}</dt>
            <dd className="flex flex-wrap gap-x-2 gap-y-1">{reel.tags.map(t => (
              <button key={t} type="button" className="rounded-sm font-semibold text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onTag(t)}><bdi dir="auto">#{t}</bdi></button>
            ))}</dd>
          </>
        )}
      </dl>
      <h4 className={H}>{T('shortcuts')}</h4>
      <dl className={DL}>
        {SHORTCUT_ROWS.map(([k, d]) => (<React.Fragment key={k}><dt><kbd dir="ltr" className="inline-block rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">{k}</kbd></dt><dd>{d}</dd></React.Fragment>))}
      </dl>
    </ReelSheet>
  )
}

/** Creator Insights (§8): the contract's numbers when deployed, else the counts the row already carries. */
export function ReelInsights({ reel, lang, digits, data, onClose }) {
  const T = (k) => reelText(k, lang)
  const n = (v) => (v == null ? '—' : formatNumber(v, { lang, digits }))
  const pct = (v) => (v == null ? '—' : formatNumber(Math.floor(v * 1000) / 10, { lang, digits, fraction: 1 }) + '%')
  const watchMin = data?.totalWatchMs != null ? Math.floor(data.totalWatchMs / 60000) : null
  const rows = [
    [T('views'), n(data?.views ?? reel?.views)],
    [T('watchTime'), watchMin == null ? '—' : formatNumber(watchMin, { lang, digits }) + ' min'],
    [T('avgWatch'), pct(data?.avgWatchRatio)],
    [T('completionRate'), pct(data?.completionRate)],
    [T('likes'), n(data?.likes ?? reel?.likes)],
    [T('commentsWord'), n(data?.comments ?? reel?.comments)],
    [T('shares'), n(data?.shares ?? reel?.shares)],
    [T('saves'), n(data?.saves ?? reel?.saves)],
    [T('followersGained'), n(data?.followersGained)],
  ]
  const retention = Array.isArray(data?.retention) ? data.retention : []
  const top = retention.reduce((m, r) => Math.max(m, r.viewers || 0), 0) || 1
  return (
    <ReelSheet title={T('insights')} onClose={onClose}>
      {data === undefined ? <p className="px-3 py-2.5 text-sm text-muted-foreground">…</p> : (
        <>
          <dl className={DL}>
            {rows.map(([k, v]) => (<React.Fragment key={k}><dt>{k}</dt><dd className="text-end font-bold tabular-nums">{v}</dd></React.Fragment>))}
          </dl>
          {retention.length > 0 && (
            <>
              <h4 className={H}>{T('retention')}</h4>
              <div className="flex h-20 items-end gap-1 px-3 pb-3 pt-1.5" role="img" aria-label={retention.map(r => `${r.fromPct}%: ${r.viewers}`).join(', ')}>
                {retention.map(r => (
                  <span key={r.fromPct} className="flex-1 rounded-t-sm bg-primary/70" style={{ height: Math.max(4, Math.round((r.viewers || 0) / top * 64)) + 'px' }} title={`${r.fromPct}–${r.toPct}%: ${r.viewers}`}/>
                ))}
              </div>
            </>
          )}
          {data === null && <p className="px-3 py-2.5 text-sm text-muted-foreground">Detailed insights arrive when the server provides them.</p>}
        </>
      )}
    </ReelSheet>
  )
}
