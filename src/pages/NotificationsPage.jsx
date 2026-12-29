/* =========================================================
   Notifications inbox — /notifications  (docs/notifications/WEB.md, brief §6)
   ---------------------------------------------------------
   Filter chips (All · Interactions · Followers · Shares · Your uploads) · sections New / Today / This week / Earlier ·
   rows with an avatar or a stack of up to three, one sentence (names bold), the relative time, an unread dot in the brand
   accent and — at the END side — a Follow back / Accept / Decline action or a thumbnail · a "New notifications" pill so the
   list never shifts under the reader · seen (shown on screen ≥ 1 s) is tracked apart from read (opened / marked) ·
   long-press, right-click or ⋯ opens the actions sheet · loading / empty / error / offline states.

   Data: `api.notificationsV2.inbox()` — the v2 cursor endpoint, or the legacy list on an older server (same row shape).
   Live updates ride the ONE shared stream (api.notifications.subscribe — a second EventSource would evict a tab).
   Every string is a key (lib/nscStrings.js); every row is ONE accessible element with a composed label.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Page, PageHeader, Pills, EmptyState, ListSkeleton } from '@/components/nibras/kit'
import { Icon, Avatar, showToast } from '../components/ui.jsx'
import { AppSheet } from '../components/AppSheet.jsx'
import { uiConfirm } from '../components/Dialog.jsx'
import { openReport } from '../components/ReportDialog.jsx'
import { useFollowRequestsCount } from '../lib/followRequestsBadge.js'
import { usePrivacyText } from '../lib/privacyStrings.js'
import { soundEnabled, setSoundEnabled, subscribeSound, playChime } from '../lib/chime.js'
import { moderationKindOf } from '../api/notifications.js'
import { api } from '../api/index.js'
import { useNscText } from '../lib/nscStrings.js'
import { FILTER_KEYS, filterOf, typesForFilter, groupSections, relTime, rowLabel } from '../lib/notify/text.js'

const PAGE = 20
const LONG_PRESS_MS = 480
const SEEN_AFTER_MS = 1000
const PERMISSION_NAG_DAYS = 14

/* icon per type — the badge glyph on the avatar (the colour is the brand's, never yellow) */
const TYPE_ICON = {
  NEW_FOLLOWER: 'follow', FOLLOW_REQUEST: 'follow', FOLLOW_REQUEST_APPROVED: 'followed',
  POST_NEW: 'feather', POST_REACTED: 'heart', POST_COMMENTED: 'comment', POST_COMMENT_REPLIED: 'reply', POST_COMMENT_REACTED: 'heart', POST_SHARED: 'share', SHARE_RECEIVED: 'share',
  POST_MENTIONED: 'at', USER_MENTIONED: 'at', MESSAGE_MENTION: 'at',
  STORY_PUBLISHED: 'camera', STORY_REACTED: 'heart', STORY_REPLIED: 'reply',
  PUBLICATION_LIKED: 'heart', PUBLICATION_COMMENTED: 'comment', PUBLICATION_COMMENT_REACTED: 'heart', PUBLICATION_CITED: 'cite',
  QUESTION_NEW: 'qna', QUESTION_ANSWERED: 'message', ANSWER_REPLIED: 'reply', ANSWER_REACTED: 'heart',
  SOUND_APPROVED: 'music', SYSTEM_MESSAGE: 'info', SYSTEM_ANNOUNCEMENT: 'megaphone', ACCOUNT_WARNING: 'alert', TRENDING_DIGEST: 'trending',
  NEW_MESSAGE: 'chat', MESSAGE_REQUEST: 'mail', ADDED_TO_GROUP: 'users',
}
const MOD_ICON = { removed: 'shield', review: 'hourglass', live: 'check' }
/* typeKey → settings category (contract §1) for "Turn off this type" */
const CATEGORY_OF_TYPE = {
  NEW_MESSAGE: 'MESSAGES', MESSAGE_MENTION: 'MESSAGES', MESSAGE_REQUEST: 'MESSAGES',
  POST_COMMENTED: 'COMMENTS', PUBLICATION_COMMENTED: 'COMMENTS', POST_COMMENT_REPLIED: 'COMMENTS', ANSWER_REPLIED: 'COMMENTS',
  USER_MENTIONED: 'MENTIONS', POST_MENTIONED: 'MENTIONS',
  POST_REACTED: 'LIKES', POST_COMMENT_REACTED: 'LIKES', ANSWER_REACTED: 'LIKES', PUBLICATION_LIKED: 'LIKES', PUBLICATION_COMMENT_REACTED: 'LIKES',
  NEW_FOLLOWER: 'FOLLOWERS', FOLLOW_REQUEST: 'FOLLOWERS', FOLLOW_REQUEST_APPROVED: 'FOLLOWERS',
  STORY_REACTED: 'STORIES', STORY_REPLIED: 'STORIES', POST_SHARED: 'SHARES', SHARE_RECEIVED: 'SHARES',
}
const CATEGORY_NAME = { MESSAGES: 'ns.cat.messages', COMMENTS: 'ns.cat.comments', MENTIONS: 'ns.cat.mentions', LIKES: 'ns.cat.likes', FOLLOWERS: 'ns.cat.followers', STORIES: 'ns.cat.stories', SHARES: 'ns.cat.shares' }

/* data-nv names the parts a browser check can look for (row, text, body, end, dot, badge, more, sechead, filters, …). */
const TEXT = 'line-clamp-3 text-callout leading-snug text-foreground [overflow-wrap:anywhere]'
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'
const ICON_BTN = 'grid size-11 flex-none cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground sm:size-9 [&_.ico]:size-5 ' + FOCUS
const COUNT = 'inline-grid h-5 min-w-5 place-items-center rounded-pill bg-primary px-1.5 text-xs font-semibold tabular-nums text-primary-foreground'

const TAG_RE = /#[\p{L}\p{N}_-]+/gu
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The row sentence with the actors' names bold and the action regular (§6.2). Falls back to title + body. */
function RowText({ n, names }) {
  const text = n.text || [n.title, n.body].filter(Boolean).join(' ') || ''
  const list = names.filter(Boolean).sort((a, b) => b.length - a.length)
  if (!list.length || !text) return <span data-nv="text" className={TEXT} dir="auto">{n.text ? text : <><b className="font-semibold">{n.title || ''}</b>{n.body ? ' ' : ''}<span>{n.body}</span></>}</span>
  const parts = text.split(new RegExp(`(${list.map(esc).join('|')})`, 'g'))
  return <span data-nv="text" className={TEXT} dir="auto">{parts.map((p, i) => (list.includes(p) ? <b key={i} className="font-semibold">{p}</b> : <span key={i}>{p}</span>))}</span>
}

function useNow(ms = 60000) {
  const [now, setNow] = React.useState(Date.now)
  React.useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id) }, [ms])
  return now
}

/* module-level cache so a flaky network shows the last rows with an "Offline" label (§6.4) */
const cache = new Map()

export function NotificationsPage() {
  const navigate = useNavigate()
  const { t, lang, digits } = useNscText()
  const { t: pt } = usePrivacyText()
  const now = useNow()
  const pendingRequests = useFollowRequestsCount(true)
  const sound = React.useSyncExternalStore(subscribeSound, soundEnabled, () => true)

  const [filter, setFilter] = React.useState('all')
  const [unreadOnly, setUnreadOnly] = React.useState(false)
  const [items, setItems] = React.useState(() => cache.get('all') || [])
  const [loading, setLoading] = React.useState(!cache.get('all'))
  const [loadingMore, setLoadingMore] = React.useState(false)
  const [cursor, setCursor] = React.useState(null)
  const [error, setError] = React.useState(false)
  const [offline, setOffline] = React.useState(false)
  const [fresh, setFresh] = React.useState([])               // live rows held back while the reader is scrolled down (the pill)
  const [menu, setMenu] = React.useState(null)                // the row whose actions sheet is open
  const [acted, setActed] = React.useState({})                // id → 'followed' | 'accepted' | 'declined'
  const [denied, setDenied] = React.useState(() => shouldNagPermission())
  const refreshTimer = React.useRef(0)
  React.useEffect(() => () => clearTimeout(refreshTimer.current), [])
  const filterRef = React.useRef(filter)
  React.useEffect(() => { filterRef.current = filter }, [filter])      // declared BEFORE the load effect, so it is current when load runs

  const load = React.useCallback(async (key) => {
    setLoading(!cache.get(key)); setError(false); setOffline(false)
    if (cache.get(key)) setItems(cache.get(key))
    try {
      const r = await api.notificationsV2.inbox({ filter: key.toUpperCase(), limit: PAGE, legacyTypes: typesForFilter(key) })
      if (filterRef.current !== key) return
      cache.set(key, r.items); setItems(r.items); setCursor(r.nextCursor); setFresh([])
    } catch {
      if (filterRef.current !== key) return
      if (cache.get(key)) setOffline(true); else setError(true)
    } finally { if (filterRef.current === key) setLoading(false) }
  }, [])
  React.useEffect(() => { load(filter) }, [filter, load])

  const loadMore = async () => {
    if (!cursor || loadingMore) return
    setLoadingMore(true)
    try {
      const r = await api.notificationsV2.inbox({ cursor, filter: filter.toUpperCase(), limit: PAGE, legacyTypes: typesForFilter(filter) })
      setItems(arr => { const have = new Set(arr.map(x => x.id)); const next = [...arr, ...r.items.filter(x => !have.has(x.id))]; cache.set(filter, next); return next })
      setCursor(r.nextCursor)
    } catch { showToast(t('nt.error'), 'err') } finally { setLoadingMore(false) }
  }

  /* ---------- live stream: one shared socket ---------- */
  const atTop = () => (document.scrollingElement?.scrollTop ?? 0) < 120
  React.useEffect(() => api.notifications.subscribe({
    onConnected: () => load(filterRef.current),
    /* The SSE `notification` payload is the legacy flat map (+ typeKey/route/…): NOT a full item — no localized `text`, no actors
       list (contract §2.4). So: at the top of the list, re-fetch the first page (debounced); scrolled down, count it in the pill and
       re-fetch when the reader taps it. */
    onNotification: (raw) => {
      const f = filterRef.current
      if (f !== 'all' && filterOf(raw.type) !== f) return
      if (atTop()) { clearTimeout(refreshTimer.current); refreshTimer.current = setTimeout(() => load(filterRef.current), 350) }
      else setFresh(arr => (arr.includes(raw.id) ? arr : [raw.id, ...arr]))
    },
    onRead: ({ ids, allRead }) => setItems(arr => arr.map(x => (allRead || ids?.includes(x.id)) ? { ...x, unread: false, seen: true } : x)),
    onSeen: ({ ids }) => setItems(arr => arr.map(x => ids?.includes(x.id) ? { ...x, seen: true } : x)),
    onDeleted: ({ ids, allRead }) => setItems(arr => allRead ? arr.filter(x => x.unread) : arr.filter(x => !ids?.includes(x.id))),
  }), [load])
  const showFresh = () => {
    load(filterRef.current)
    setFresh([]); window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  /* ---------- seen: a row on screen for ≥ 1 s (§6.5) ---------- */
  const seenQueue = React.useRef(new Set())
  const flushTimer = React.useRef(0)
  const timers = React.useRef(new Map())
  const ioRef = React.useRef(null)
  React.useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const id = e.target.dataset.nid
        if (!id) continue
        if (e.isIntersecting) {
          if (timers.current.has(id)) continue
          timers.current.set(id, setTimeout(() => {
            timers.current.delete(id)
            seenQueue.current.add(id)
            clearTimeout(flushTimer.current)
            flushTimer.current = setTimeout(() => {
              const ids = [...seenQueue.current]; seenQueue.current.clear()
              if (!ids.length) return
              setItems(arr => arr.map(x => ids.includes(x.id) ? { ...x, seen: true } : x))
              api.notificationsV2.markSeen(ids).catch(() => {})
            }, 400)
          }, SEEN_AFTER_MS))
        } else { clearTimeout(timers.current.get(id)); timers.current.delete(id) }
      }
    }, { threshold: 0.6 })
    ioRef.current = io
    document.querySelectorAll('[data-nid]').forEach(el => io.observe(el))
    const tm = timers.current
    return () => { io.disconnect(); ioRef.current = null; tm.forEach(clearTimeout); tm.clear(); clearTimeout(flushTimer.current) }
  }, [])
  const observeRow = React.useCallback((el) => { if (el && ioRef.current) ioRef.current.observe(el) }, [])

  /* ---------- actions ---------- */
  const open = (n) => {
    if (n.unread) setItems(arr => arr.map(x => x.id === n.id ? { ...x, unread: false, seen: true } : x))
    api.notificationsV2.opened(n.id, 'INBOX')
    if (n.type === 'FOLLOW_REQUEST') { navigate('/follow-requests'); return }
    if (n.deepLink) navigate(n.deepLink)
    else navigate('/unavailable', { state: { from: '/notifications' } })
  }
  const markRead = (n) => { setItems(arr => arr.map(x => x.id === n.id ? { ...x, unread: false, seen: true } : x)); api.notificationsV2.markRead([n.id]).catch(() => {}) }
  const markAll = () => { setItems(arr => arr.map(n => ({ ...n, unread: false, seen: true }))); api.notificationsV2.markAllRead().catch(() => showToast(t('nt.toast.failed'), 'err')) }
  const remove = (n) => { setItems(arr => arr.filter(x => x.id !== n.id)); api.notificationsV2.remove(n.id).then(() => showToast(t('nt.toast.deleted'))).catch(() => { showToast(t('nt.toast.failed'), 'err'); load(filterRef.current) }) }
  const clearRead = async () => {
    const ok = await uiConfirm({ title: 'Clear read notifications?', message: 'Every notification you have already read will be deleted. Unread ones are kept.', confirmLabel: 'Clear', danger: true, icon: 'trash' })
    if (!ok) return
    try { await api.notifications.deleteRead(); setItems(arr => arr.filter(x => x.unread)) } catch { showToast(t('nt.toast.failed'), 'err') }
  }
  const turnOff = async (n) => {
    const category = CATEGORY_OF_TYPE[n.type]
    if (!category) return
    try { await api.notificationsV2.putSettings({ categories: [{ category, push: false, inbox: false }] }); showToast(t('nt.toast.type_off', { type: t(CATEGORY_NAME[category]) })) }
    catch { showToast(api.notificationsV2.supported === false ? t('ns.unavailable') : t('nt.toast.failed'), 'err') }
  }
  const mute = async (n) => {
    const who = n.actors?.[0] || n._actor
    if (!who?.id) return
    try { await api.notificationsV2.muteActor(who.id); showToast(t('nt.toast.muted', { name: who.full })) } catch { showToast(t('nt.toast.failed'), 'err') }
  }
  const act = async (n, kind) => {
    const target = n.actionable?.targetUserId || n._actor?.id
    if (!target) return
    setActed(a => ({ ...a, [n.id]: kind }))                      // optimistic, idempotent on the server
    try {
      if (kind === 'followed') await api.users.follow(target)
      else if (kind === 'accepted') await api.users.approveFollowRequest(target)
      else await api.users.declineFollowRequest(target)
      if (n.unread) markRead(n)
    } catch { setActed(a => { const c = { ...a }; delete c[n.id]; return c }); showToast(t('nt.toast.failed'), 'err') }
  }

  const shown = React.useMemo(() => (unreadOnly ? items.filter(n => n.unread) : items), [items, unreadOnly])
  const sections = React.useMemo(() => groupSections(shown, now), [shown, now])
  const unreadCount = items.reduce((a, n) => a + (n.unread ? 1 : 0), 0)
  const readCount = items.length - unreadCount

  const toggle = (on) => cn('inline-flex h-9 flex-none cursor-pointer items-center gap-1.5 rounded-pill px-3.5 text-sm font-medium transition-colors [&_.ico]:size-4', FOCUS,
    on ? 'bg-accent text-accent-foreground' : 'bg-muted text-foreground hover:bg-accent')

  return (
    <Page width="content">
      <PageHeader
        title={<span className="inline-flex items-center gap-2">{t('nt.title')}{unreadCount > 0 && <span data-nv="count" className={COUNT} aria-label={`${unreadCount} ${t('nt.unread')}`}>{unreadCount > 99 ? '99+' : unreadCount}</span>}</span>}
        actions={<>
          <Button type="button" variant="secondary" size="sm" data-nv="mark-all" className="h-9 cursor-pointer [&_.ico]:size-4" onClick={markAll} disabled={!unreadCount}><Icon name="checks"/><span className="max-[26rem]:sr-only">{t('nt.mark_all')}</span></Button>
          <button type="button" data-nv="iconbtn" className={ICON_BTN} onClick={() => navigate('/settings/notifications')} aria-label={t('nt.settings')} title={t('nt.settings')}><Icon name="settings"/></button>
        </>}>
        <div data-nv="filters" className="flex flex-wrap items-center gap-2 pb-3 pe-4 sm:flex-nowrap sm:pe-0">
          <Pills className="min-w-0 basis-full pb-0 sm:flex-1 sm:basis-0" label={t('nt.filter_label')} value={filter} onChange={setFilter} items={FILTER_KEYS.map(k => ({ value: k, label: t(`nt.f.${k}`) }))}/>
          <button type="button" className={cn(toggle(unreadOnly), 'max-sm:ms-4')} aria-pressed={unreadOnly} onClick={() => setUnreadOnly(v => !v)}><span className="size-2 rounded-full bg-primary" aria-hidden="true"/>{t('nt.unread')}</button>
          <button type="button" className={cn(toggle(sound), 'w-9 justify-center px-0')} aria-pressed={sound} aria-label="Notification sound" onClick={() => { const nx = !sound; setSoundEnabled(nx); if (nx) playChime('notification') }}><Icon name={sound ? 'volume' : 'mute'}/></button>
        </div>
      </PageHeader>

      {denied && (
        <div className="mx-4 mb-3 flex flex-wrap items-center gap-3 rounded-card bg-muted px-4 py-3 text-sm text-foreground sm:mx-0 [&_.ico]:size-4" role="status">
          <Icon name="bell"/><span className="min-w-40 flex-1">{t('ns.denied_banner')}</span>
          <Button type="button" variant="secondary" size="sm" className="cursor-pointer bg-background" onClick={() => { dismissPermissionNag(); setDenied(false); navigate('/settings/notifications') }}>{t('ns.open_settings')}</Button>
          <button type="button" className={ICON_BTN} onClick={() => { dismissPermissionNag(); setDenied(false) }} aria-label={t('sh.close')}><Icon name="close"/></button>
        </div>
      )}
      {offline && <div className="mx-auto mb-3 flex w-fit items-center gap-1.5 rounded-pill bg-muted px-3 py-1 text-footnote text-muted-foreground [&_.ico]:size-3.5" role="status"><Icon name="wifioff"/>{t('nt.offline')}</div>}

      {pendingRequests > 0 && (
        <button type="button" className={cn('flex min-h-16 w-full cursor-pointer items-center gap-3 px-4 py-2 text-start hover:bg-muted/60 sm:-mx-3 sm:px-3', FOCUS)} onClick={() => navigate('/follow-requests')}>
          <span className="grid size-12 flex-none place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-5"><Icon name="follow"/></span>
          <span className="flex min-w-0 flex-1 flex-col"><b className="text-callout font-semibold text-foreground">{pt('requestsTitle')}</b><span className="truncate text-sm text-muted-foreground">{pt('requestsEntrySub')}</span></span>
          <span className={COUNT}>{pendingRequests}</span>
          <span className="text-muted-foreground [&_.ico]:size-4 rtl:[&_.ico]:-scale-x-100"><Icon name="chevright"/></span>
        </button>
      )}

      {fresh.length > 0 && (
        <button type="button" data-nv="pill" className={cn('sticky top-[11rem] z-10 mx-auto my-2 flex h-9 w-fit cursor-pointer items-center gap-1.5 rounded-pill bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-md sm:top-[7.5rem] [&_.ico]:size-4', FOCUS)} onClick={showFresh} aria-live="polite"><Icon name="chevup"/>{t('nt.new_pill', { count: fresh.length })}</button>
      )}

      {loading ? (
        <div role="status" aria-label={t('nt.loading_label')}><ListSkeleton rows={7}/></div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 px-6 py-16 text-center" role="alert">
          <p className="text-callout text-foreground">{t('nt.error')}</p>
          <Button type="button" variant="secondary" className="cursor-pointer [&_.ico]:size-4" onClick={() => load(filter)}><Icon name="refresh"/>{t('nt.retry')}</Button>
        </div>
      ) : !shown.length ? (
        <EmptyState className="nv-empty" icon="bell" title={t('nt.empty_title')} text={t('nt.empty_sub')}
          action={<Button type="button" className="cursor-pointer" onClick={() => navigate('/people')}>{t('nt.empty_cta')}</Button>}/>
      ) : sections.map(([key, rows]) => (
        <section key={key} aria-label={t(`nt.s.${key}`)}>
          <h2 data-nv="sechead" className="px-4 pb-1.5 pt-4 text-callout font-bold text-foreground sm:px-0">{t(`nt.s.${key}`)}</h2>
          <div>
            {rows.map(n => (
              <Row key={n.id} n={n} t={t} lang={lang} digits={digits} now={now} acted={acted[n.id]} observe={observeRow}
                onOpen={open} onMenu={setMenu} onAct={act} onProfile={(u) => navigate(`/u/${u.id}`)}/>
            ))}
          </div>
        </section>
      ))}

      <div className="mt-4 flex flex-col items-center gap-2 px-4">
        {!loading && !error && cursor && (
          <Button type="button" variant="secondary" className="cursor-pointer" onClick={loadMore} disabled={loadingMore}>{loadingMore ? t('nt.loading') : t('nt.load_more')}</Button>
        )}
        {!loading && readCount > 0 && (
          <Button type="button" variant="ghost" size="sm" className="cursor-pointer text-muted-foreground [&_.ico]:size-3.5" onClick={clearRead}><Icon name="trash"/>Clear read</Button>
        )}
      </div>

      {menu && (
        <AppSheet name="notification-menu" title={t('nt.menu')} detents={['fit']} onClose={() => setMenu(null)}>
          <MenuBody n={menu} t={t} onClose={() => setMenu(null)}
            onOpen={() => open(menu)} onRead={() => markRead(menu)} onDelete={() => remove(menu)} onOff={() => turnOff(menu)} onMute={() => mute(menu)}
            onReport={() => { const who = menu.actors?.[0] || menu._actor; if (who?.id) openReport({ targetType: 'USER', targetId: who.id }) }}/>
        </AppSheet>
      )}
    </Page>
  )
}

/* ---------- one row ---------- */
function Row({ n, t, lang, digits, now, acted, observe, onOpen, onMenu, onAct, onProfile }) {
  const actors = (n.actors && n.actors.length ? n.actors : (n._actor?.id ? [n._actor] : [])).slice(0, 3)
  const names = actors.map(a => a.full)
  const mod = moderationKindOf(n)
  const icon = (mod && MOD_ICON[mod]) || TYPE_ICON[n.type] || 'bell'
  const text = n.text || null
  const time = relTime(n.createdAt, { lang, now, digits })
  const tags = n.type === 'TRENDING_DIGEST' ? (n.body?.match(TAG_RE) ?? []) : []
  const actionable = n.actionable || (n.type === 'NEW_FOLLOWER' && n._actor?.id ? { kind: 'FOLLOW_BACK' } : (n.type === 'FOLLOW_REQUEST' && n._actor?.id ? { kind: 'ACCEPT_DECLINE' } : null))
  const label = rowLabel(text || [n.title, n.body].filter(Boolean).join(' '), time, n.unread, lang)

  /* long press (touch / pen) opens the sheet; mouse users have right-click and the ⋯ button */
  const press = React.useRef(0)
  const startPress = (e) => { if (e.pointerType === 'mouse') return; clearTimeout(press.current); press.current = setTimeout(() => onMenu(n), LONG_PRESS_MS) }
  const endPress = () => clearTimeout(press.current)
  const key = (e) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(n) }
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey) || e.key === 'Delete') { e.preventDefault(); onMenu(n) }
  }
  const many = actors.length > 1
  const done = 'inline-flex items-center gap-1 text-footnote text-muted-foreground [&_.ico]:size-3.5'

  return (
    <div ref={observe} data-nid={n.id} data-nb-row data-nv="row" data-unread={n.unread ? '' : undefined}
      className={cn('flex cursor-pointer items-center gap-3 px-4 py-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:-mx-3 sm:my-1 sm:rounded-card sm:px-3',
        n.unread ? 'bg-accent/60' : 'hover:bg-muted/60')}
      role="group" tabIndex={0} aria-label={label}
      onClick={() => onOpen(n)} onKeyDown={key}
      onContextMenu={(e) => { e.preventDefault(); onMenu(n) }}
      onPointerDown={startPress} onPointerUp={endPress} onPointerLeave={endPress} onPointerCancel={endPress}>
      {/* One fixed slot, so every row's text starts on the same line (a stack of three is as wide as one avatar + badge). */}
      <span className="relative flex h-12 w-14 flex-none items-center">
        {actors.length ? actors.map((a, i) => (
          <span key={a.id || i} className={cn('block flex-none rounded-full', many && 'ring-2 ring-background', many && i > 0 && '-ms-3.5')} style={{ zIndex: 3 - i }} role="button" tabIndex={-1} aria-label={t('nt.a11y.avatar_profile', { name: a.full })}
            onClick={(e) => { e.stopPropagation(); if (a.id) onProfile(a) }}>
            <Avatar initials={a.initials} color={a.avc} size={many ? 28 : 48} src={a.profileImage}/>
          </span>
        )) : <span className="grid size-12 place-items-center rounded-full bg-primary text-primary-foreground [&_.ico]:size-5"><Icon name={icon}/></span>}
        {actors.length > 0 && <span data-nv="badge" className="absolute bottom-0 start-8 z-[4] grid size-5 place-items-center rounded-full bg-primary text-primary-foreground ring-2 ring-background [&_.ico]:size-3" aria-hidden="true"><Icon name={icon}/></span>}
      </span>
      <span data-nv="body" className="flex min-w-0 flex-1 flex-col gap-0.5">
        {tags.length ? (
          <><b data-nv="text" className={cn(TEXT, 'font-semibold')}>{n.title}</b><span className="flex flex-wrap gap-1.5 py-0.5">{tags.map(tg => <span key={tg} className="rounded-pill bg-background px-2.5 py-0.5 text-footnote font-medium text-link ring-1 ring-border">{tg}</span>)}</span></>
        ) : <RowText n={n} names={n.text ? names : []}/>}
        <span className="flex items-center gap-2 text-footnote text-muted-foreground"><span>{time}</span>{n.actorCount > 1 && <span className="inline-flex items-center gap-1 [&_.ico]:size-3.5"><Icon name="users"/>{t('nt.a11y.stack', { count: n.actorCount })}</span>}</span>
      </span>
      <span data-nv="end" className="flex flex-none items-center gap-2" onClick={(e) => e.stopPropagation()}>
        {actionable?.kind === 'FOLLOW_BACK' && (acted === 'followed'
          ? <span className={done}><Icon name="check"/>{t('nt.following')}</span>
          : <Button type="button" size="sm" className="h-9 cursor-pointer px-4 font-semibold" onClick={() => onAct(n, 'followed')}>{t('nt.follow_back')}</Button>)}
        {actionable?.kind === 'ACCEPT_DECLINE' && (acted
          ? <span className={done}>{acted === 'accepted' ? t('nt.accepted') : t('nt.declined')}</span>
          : <span className="flex flex-col gap-1.5 sm:flex-row"><Button type="button" size="sm" className="h-9 cursor-pointer px-4 font-semibold" onClick={() => onAct(n, 'accepted')}>{t('nt.accept')}</Button>
            <Button type="button" size="sm" variant="secondary" className="h-9 cursor-pointer bg-background px-4 font-semibold" onClick={() => onAct(n, 'declined')}>{t('nt.decline')}</Button></span>)}
        {!actionable && n.thumbnailUrl && <img className="size-12 rounded-sm bg-sunken object-cover" src={n.thumbnailUrl} alt="" loading="lazy" decoding="async"/>}
        {n.unread && <span data-nv="dot" className="size-2 flex-none rounded-full bg-primary" aria-hidden="true"/>}
        <button type="button" data-nv="more" className={cn(ICON_BTN, '-me-2')} onClick={() => onMenu(n)} aria-label={t('nt.menu')} aria-haspopup="dialog"><Icon name="more"/></button>
      </span>
    </div>
  )
}

function MenuBody({ n, t, onClose, onOpen, onRead, onDelete, onOff, onMute, onReport }) {
  const who = n.actors?.[0] || n._actor
  const run = (fn) => () => { fn(); onClose() }
  const canOff = !!CATEGORY_OF_TYPE[n.type]
  const item = cn('flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-start text-callout text-foreground hover:bg-muted [&_.ico]:size-5', FOCUS)
  return (
    <ul data-nv="menu" className="nb flex flex-col px-2 pb-2" role="menu">
      <li role="none"><button role="menuitem" type="button" className={item} onClick={run(onOpen)}><Icon name="external"/>{t('nt.m.open')}</button></li>
      {n.unread && <li role="none"><button role="menuitem" type="button" className={item} onClick={run(onRead)}><Icon name="check"/>{t('nt.m.read')}</button></li>}
      {canOff && <li role="none"><button role="menuitem" type="button" className={item} onClick={run(onOff)}><Icon name="mute"/>{t('nt.m.turn_off')}</button></li>}
      {who?.id && <li role="none"><button role="menuitem" type="button" className={item} onClick={run(onMute)}><Icon name="userminus"/>{t('nt.m.mute', { name: who.full })}</button></li>}
      {who?.id && <li role="none"><button role="menuitem" type="button" className={item} onClick={run(onReport)}><Icon name="flag"/>{t('nt.m.report')}</button></li>}
      <li role="none"><button role="menuitem" type="button" className={cn(item, 'text-danger')} onClick={run(onDelete)}><Icon name="trash"/>{t('nt.m.delete')}</button></li>
    </ul>
  )
}

/* ---------- "notifications are off" nag: shown once, then not again for 14 days (§4, §6.4) ---------- */
const NAG_KEY = 'ika_notif_nag'
function shouldNagPermission() {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'denied') return false
    const at = Number(localStorage.getItem(NAG_KEY) || 0)
    return !at || Date.now() - at > PERMISSION_NAG_DAYS * 864e5
  } catch { return false }
}
function dismissPermissionNag() { try { localStorage.setItem(NAG_KEY, String(Date.now())) } catch { /* private mode */ } }
