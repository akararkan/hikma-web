/* =========================================================
   Share sheet v2 (brief §10–§11) — send a post, reel, story or profile to people and groups INSIDE Nibras, add it to a story,
   copy its link, or hand it to the system share sheet. Built on the ONE AppSheet.

   · The SERVER decides what is offered (`GET /share/options`) — the client never guesses; an older server answers 404 and the
     host falls back to the legacy sheet (onFallback). Friends-only → no link, no system share, no story; pending → nothing.
   · Recipients: recent chats, frequent contacts, groups, then suggestions (`GET /share/suggestions`, debounced search); multi-select
     with a check badge, at most `maxRecipients` (10) with a clear message while the sheet stays open.
   · Send is idempotent (one key per share action — a double tap is one share) and answers per recipient: "Sent to 2 of 3";
     blocked / cannot-see people are excluded silently, failed ones can be retried on their own.
   · Web Share API only when `navigator.canShare` says so, from the tap itself; cancelling is not an error. Copy link has a
     fallback and a message either way.
   · RTL: grids and rows use logical properties. Every recipient is a checkbox with a name; Send states the count.
   · Look: Tailwind + shadcn parts on the theme — circle avatars in a people grid (four across on a phone, as in the mobile
     app), round icon buttons for the actions, a full-width copy-link row, a pill Send. The class names `nsh-*` / `share-act`
     carry no style any more; they stay as hooks for tests/visual/share.mjs.
   ========================================================= */
/* eslint-disable react-refresh/only-export-components */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar, Icon, showToast } from './ui.jsx'
import { AppSheet } from './AppSheet.jsx'
import { useAppSheet } from './appSheetContext.js'
import { api } from '../api/index.js'
import { codeOf } from '../api/errors.js'
import { newIdempotencyKey } from '../api/share.js'
import { useNscText } from '../lib/nscStrings.js'
import { MAX_RECIPIENTS, sentSummary } from '../lib/notify/sharePerms.js'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

export const TYPE_OF_KIND = { post: 'POST', reel: 'REEL', story: 'STORY', profile: 'PROFILE' }
const keyOf = (r) => `${r.kind}:${r.id}`
const initialsOfTitle = (s) => String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'

/** One outward action: a round icon button with its name under it. */
export function ShareAction({ icon, label, onClick }) {
  return (
    <button type="button" onClick={onClick}
      className="share-act group flex w-[4.75rem] cursor-pointer flex-col items-center gap-1.5 rounded-lg py-1 text-center text-footnote leading-tight text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="grid size-12 place-items-center rounded-full bg-muted text-foreground transition-colors group-hover:bg-accent group-hover:text-accent-foreground [&_.ico]:size-5"><Icon name={icon}/></span>
      <span className="max-w-full [overflow-wrap:anywhere]">{label}</span>
    </button>
  )
}

/** The copy-link row: the whole row is the button. */
export function CopyLinkRow({ label, hint, onClick }) {
  return (
    <button type="button" onClick={onClick}
      className="share-act flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-pill bg-muted px-4 py-2 text-start text-callout text-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-[1.125rem] [&_.ico]:flex-none">
      <Icon name="link"/>
      <span className="min-w-0 flex-1 font-medium">{label}</span>
      {hint && <span className="min-w-0 max-w-[55%] truncate text-footnote text-muted-foreground" dir="ltr">{hint}</span>}
    </button>
  )
}

export const SHARE_TITLE = 'line-clamp-2 text-sm leading-snug text-muted-foreground [overflow-wrap:anywhere]'

function Body({ sheet, type, options, onClose }) {
  const { t } = useNscText()
  const navigate = useNavigate()
  const { setDetent } = useAppSheet()
  const [q, setQ] = React.useState('')
  const [lists, setLists] = React.useState({ people: [], groups: [] })
  const [loading, setLoading] = React.useState(true)
  const [picked, setPicked] = React.useState(() => new Map())
  const [message, setMessage] = React.useState('')
  const [sending, setSending] = React.useState(false)
  const [outcome, setOutcome] = React.useState(null)           // { sent, total, failed:[recipient] } when something needs the reader's attention
  const keyRef = React.useRef(null)
  const max = Math.min(options.max || MAX_RECIPIENTS, MAX_RECIPIENTS)

  React.useEffect(() => {
    api.share.event('share_sheet_opened', type, sheet.id)
  }, [type, sheet.id])

  React.useEffect(() => {
    let alive = true
    const id = setTimeout(() => {
      setLoading(true)
      api.share.suggestions({ type, id: sheet.id, q }).then(r => { if (alive) setLists(r) }).catch(() => { if (alive) setLists({ people: [], groups: [] }) }).finally(() => alive && setLoading(false))
    }, q ? 250 : 0)
    return () => { alive = false; clearTimeout(id) }
  }, [q, type, sheet.id])

  const toggle = (r) => {
    const k = keyOf(r)
    setOutcome(null)
    setPicked(prev => {
      const next = new Map(prev)
      if (next.has(k)) { next.delete(k); return next }
      if (next.size >= max) { showToast(t('sh.max', { count: max }), 'err'); return prev }
      next.set(k, r); return next
    })
  }

  const send = async (only) => {
    const targets = only || [...picked.values()]
    if (!targets.length || sending) return
    setSending(true)
    keyRef.current ||= newIdempotencyKey()          // one key per share ACTION: a double tap or a network retry is one share
    try {
      const r = await api.share.send({
        contentType: type, contentId: sheet.id, message,
        recipients: targets.map(x => ({ type: x.kind, id: x.id })), idempotencyKey: keyRef.current,
      })
      const sum = sentSummary(r.results)
      const retryable = r.results.filter(x => x.status === 'FAILED' || x.status === 'RATE_LIMITED')
      const failedRecipients = retryable.map(x => targets.find(tg => tg.id === x.id)).filter(Boolean)
      if (!failedRecipients.length) {
        onClose()
        showToast(sum.sent === sum.total ? t('sh.sent_n', { count: sum.sent }) : t('sh.sent_partial', { sent: sum.sent, total: sum.total }))
        sheet.onShared?.(undefined)
      } else {
        keyRef.current = null                                   // a retry is a new action
        setPicked(new Map(failedRecipients.map(x => [keyOf(x), x])))
        setOutcome({ sent: sum.sent, total: sum.total, failed: failedRecipients })
      }
    } catch (e) {
      keyRef.current = null
      const code = codeOf(e)
      showToast(code === 'SHARE_TOO_MANY_RECIPIENTS' ? t('sh.max', { count: max }) : (e?.status === 429 || code === 'SHARE_RATE_LIMITED' ? t('sh.err.rate') : t('sh.err.generic')), 'err')
    } finally { setSending(false) }
  }

  const copyLink = async () => {
    try {
      let url
      if (type === 'POST' || type === 'REEL') url = (await api.share.link(type, sheet.id))?.url
      else url = `${window.location.origin}/${type === 'PROFILE' ? 'u' : 'tags'}/${encodeURIComponent(sheet.id)}`
      if (!url) throw new Error('no link')
      await navigator.clipboard.writeText(url)
      showToast(t('sh.copied')); api.share.event('share_link_copied', type, sheet.id, 'LINK_COPY')
    } catch { showToast(t('sh.copy_failed'), 'err') }
  }
  const systemShare = async () => {
    try {
      const url = (type === 'POST' || type === 'REEL') ? (await api.share.link(type, sheet.id))?.url : `${window.location.origin}/u/${encodeURIComponent(sheet.id)}`
      const data = { title: sheet.title || 'Nibras', url }
      api.share.event('share_system_started', type, sheet.id, 'SYSTEM')
      if (navigator.canShare && !navigator.canShare({ url })) throw new Error('cannot share')
      await navigator.share(data)
    } catch (e) { if (e?.name !== 'AbortError') copyLink() }       // cancel is not an error; anything else falls back to copy
  }
  /* No Web Share API (most desktop browsers): keep the outward targets the old sheet had, behind the same link. */
  const outward = async (build) => {
    try {
      const url = (type === 'POST' || type === 'REEL') ? (await api.share.link(type, sheet.id))?.url : `${window.location.origin}/u/${encodeURIComponent(sheet.id)}`
      api.share.event('share_system_started', type, sheet.id, 'SYSTEM')
      window.open(build(encodeURIComponent(url), encodeURIComponent(sheet.title || 'Shared from Nibras')), '_blank', 'noopener,noreferrer')
    } catch { showToast(t('sh.err.link'), 'err') }
  }
  const toStory = () => { api.share.event('share_story_started', type, sheet.id, 'STORY'); onClose(); navigate('/create/story', { state: { share: { contentType: type, contentId: sheet.id } } }) }

  const canSystem = options.system && typeof navigator !== 'undefined' && !!navigator.share
  const note = !options.shareable ? t(options.reason === 'NOT_APPROVED' ? 'sh.pending' : 'sh.not_allowed')
    : (!options.copy && options.reasons?.copyLink === 'FRIENDS_ONLY' ? t('sh.friends_only') : null)
  const rows = [...lists.groups, ...lists.people]
  const count = picked.size

  return (
    <div className="nb flex flex-col gap-3 text-start">
      {sheet.title && <p className={SHARE_TITLE} dir="auto">{sheet.title}</p>}
      {note && <p className="nsh-note rounded-card bg-muted p-3 text-sm leading-normal text-muted-foreground" role="status">{note}</p>}

      {options.send && (
        <>
          <label className="nsh-search flex h-11 items-center gap-2 rounded-pill bg-muted px-4 text-muted-foreground focus-within:ring-2 focus-within:ring-ring [&_.ico]:size-4 [&_.ico]:flex-none">
            <Icon name="search"/>
            <input type="search" value={q} onChange={e => setQ(e.target.value)} onFocus={() => setDetent('full')}
              className="min-w-0 flex-1 appearance-none border-0 bg-transparent text-callout text-foreground shadow-none outline-none placeholder:text-placeholder max-sm:text-base"
              placeholder={t('sh.search')} aria-label={t('sh.search_label')} autoComplete="off"/>
          </label>

          <div className="grid max-h-[min(40dvh,20rem)] grid-cols-4 gap-x-1 gap-y-1 overflow-y-auto py-1 sm:grid-cols-5" role="group" aria-label={t('sh.people')} aria-busy={loading}>
            {rows.map(r => {
              const on = picked.has(keyOf(r))
              const name = r.kind === 'GROUP' ? r.title : r.full
              return (
                <button key={keyOf(r)} type="button" role="checkbox" aria-checked={on} disabled={r.canReceive === false}
                  className={cn('nsh-who flex min-h-11 min-w-0 cursor-pointer flex-col items-center gap-1 rounded-lg px-1 py-2 text-center outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-45 disabled:hover:bg-transparent', on && 'on bg-accent')}
                  aria-label={t('sh.recipient_check', { name })} onClick={() => toggle(r)}>
                  <span className="relative inline-flex">
                    <Avatar size={52} src={r.kind === 'GROUP' ? r.avatar : r.profileImage} initials={r.kind === 'GROUP' ? initialsOfTitle(r.title) : r.initials} color={r.avc}/>
                    {on && <span className="nsh-check absolute -bottom-0.5 -end-0.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground ring-2 ring-popover [&_.ico]:size-3" aria-hidden="true"><Icon name="check"/></span>}
                  </span>
                  <span className="line-clamp-2 max-w-full text-footnote leading-tight text-foreground [overflow-wrap:anywhere]" dir="auto">{name}</span>
                  {r.kind === 'GROUP' && <small className="text-xs text-muted-foreground">{t('sh.recipient_group')}</small>}
                </button>
              )
            })}
            {!loading && !rows.length && <p className="col-span-full py-3 text-center text-sm text-muted-foreground">{t('sh.no_results')}</p>}
          </div>

          {count > 0 && (
            <Textarea className="nsh-msg min-h-11 resize-none rounded-lg max-sm:text-base" rows={1} value={message} onChange={e => setMessage(e.target.value)} placeholder={t('sh.message_ph')} aria-label={t('sh.message_ph')} maxLength={500}/>
          )}
          {outcome && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-card bg-muted p-3 text-sm text-foreground" role="status">
              <span>{t('sh.sent_partial', { sent: outcome.sent, total: outcome.total })}</span>
              <Button type="button" variant="outline" size="sm" className="max-sm:h-11" onClick={() => send(outcome.failed)} disabled={sending}>{t('sh.retry_failed')}</Button>
            </div>
          )}
        </>
      )}

      {(options.story || options.system) && (
        <div className="flex flex-wrap gap-x-1 gap-y-2" role="group">
          {options.story && <ShareAction icon="story" label={t('sh.a.story')} onClick={toStory}/>}
          {options.system && !canSystem && [
            ['wa', 'WhatsApp', 'message', (u, x) => `https://wa.me/?text=${x}%20${u}`],
            ['tg', 'Telegram', 'send', (u, x) => `https://t.me/share/url?url=${u}&text=${x}`],
            ['em', 'Email', 'at', (u, x) => `mailto:?subject=${x}&body=${u}`],
          ].map(([k, label, icon, build]) => <ShareAction key={k} icon={icon} label={label} onClick={() => outward(build)}/>)}
          {canSystem && <ShareAction icon="share" label={t('sh.a.system')} onClick={systemShare}/>}
        </div>
      )}

      {options.copy && <CopyLinkRow label={t('sh.a.copy')} onClick={copyLink}/>}

      {options.send && (
        <div className="sticky bottom-0 bg-[var(--sheet-surface)] py-2">
          <Button type="button" className="nsh-send h-12 w-full text-base" disabled={!count || sending} onClick={() => send()}
            aria-label={count ? t('sh.send_n', { count }) : t('sh.send')}>
            {sending ? t('sh.sending') : (count ? t('sh.send_n', { count }) : t('sh.send'))}
          </Button>
        </div>
      )}
    </div>
  )
}

export function ShareV2({ sheet, onClose, onFallback }) {
  const { t } = useNscText()
  const type = sheet.contentType || TYPE_OF_KIND[sheet.kind]
  const [options, setOptions] = React.useState(null)
  React.useEffect(() => {
    let alive = true
    api.share.optionsOrNull(type, sheet.id)
      .then(o => { if (!alive) return; if (o === null) onFallback(); else setOptions(o) })
      .catch(() => alive && onFallback())
    return () => { alive = false }
  }, [type, sheet.id, onFallback])
  return (
    <AppSheet name="share" title={t('sh.title')} detents={['half', 'full']} initialDetent="half" onClose={onClose}>
      {options ? <Body sheet={sheet} type={type} options={options} onClose={onClose}/> : <p className="nb py-3 text-center text-sm text-muted-foreground" role="status">{t('sh.loading')}</p>}
    </AppSheet>
  )
}
