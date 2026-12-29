/* =========================================================
   App shell layout — topbar, sidebar, mobile bottom nav.
   Uses the router (NavLink/useNavigate) and renders <Outlet/>.
   ========================================================= */
import React from 'react'
import { NotifAskHost } from './NotifAsk.jsx'
import { NotifBannerHost, showBanner, dismissBanners, bannerWanted } from './NotifBanner.jsx'
import { useNavigate, Outlet, useLocation } from 'react-router-dom'
import { ToastHost, Loader } from './states.jsx'
import { DialogHost } from './Dialog.jsx'
import { PostActionsHost } from './postActions/PostActionsHost.jsx'
import { DocumentReaderHost } from './DocumentReader.jsx'
import { StepUpHost } from './StepUpHost.jsx'
import { ShareHost } from './ShareSheet.jsx'
import { ReportHost } from './ReportDialog.jsx'
import { TextmodHost } from './textmod/TextmodHost.jsx'
import { FeedDialogHost } from './feed/FeedDialogs.jsx'
import { VersionGate } from './VersionGate.jsx'
import { LiveShareBanner } from './chat/LiveShareBanner.jsx'
import { MockBadge } from './MockBadge.jsx'
/* PERF: the composer (+ story editor, reel studio, sound picker, audio mix: ~110 KB of the entry bundle) opens on a
   tap, so it loads on demand instead of shipping in the shell. A quiet prefetch a few seconds after load makes the
   first open instant without competing with the first screen's images. */
const loadComposeModal = () => import('./ComposeModal.jsx')
const ComposeModal = React.lazy(() => loadComposeModal().then(m => ({ default: m.ComposeModal })))
import { CreateHubHost } from './create/CreateHub.jsx'
import { JobTracker, JobAnnouncer } from './create/jobUi.jsx'
import { AppSheet } from './AppSheet.jsx'
import { GuestNoticeHost } from './GuestNoticeHost.jsx'
import { openCreateHub } from '../lib/create/openCreate.js'
import { usePublisher } from '../hooks/usePublish.js'
import { releasePublisher } from '../lib/publish/service.js'
import { useCreateText } from '../lib/createStrings.js'
import { AppShell } from './nibras/AppShell.jsx'
import { CommandMenu } from './nibras/CommandMenu.jsx'
import { useShellText } from '../lib/shellStrings.js'

import { useAuth, isPlatformAdmin } from '../context/AuthContext.jsx'
import { useFollowRequestsCount } from '../lib/followRequestsBadge.js'
import { usePrivacyText } from '../lib/privacyStrings.js'
import { useChat } from '../context/ChatContext.jsx'
import { initChime, playChime } from '../lib/chime.js'
import { isHeld } from '../lib/moderation.js'
import { shouldDeliver, notify, inQuietHours, NAVIGATE_EVENT } from '../lib/desktopNotify.js'
import { loadAndApplyPrefs, PREFS_EVENT } from '../lib/prefs.js'
import { api, LOCKED_NOTIFICATION_TYPES } from '../api/index.js'

const NAV = [
  { to:'/',              icon:'home',      label:'Home', end:true },
  { to:'/explore',       icon:'search',    label:'Explore' },
  { to:'/people',        icon:'users',     label:'People' },
  { to:'/reels',         icon:'reels',     label:'Reels' },
  { to:'/qna',           icon:'qna',       label:'Q&A' },
  { to:'/research',      icon:'research',  label:'Research' },
  { to:'/notifications', icon:'bell',      label:'Notifications' },
  { to:'/chat',          icon:'chat',      label:'Messages' },
  { to:'/profile',       icon:'user',      label:'Profile' },
  { to:'/settings',      icon:'settings',  label:'Settings' },
]

/* The Follow requests entry sits right after Notifications, only while requests are pending. */
function withFollowRequests(items, pending, label) {
  if (!pending) return items
  const at = items.findIndex(n => n.to === '/notifications')
  const entry = { to: '/follow-requests', icon: 'follow', label }
  return at < 0 ? [...items, entry] : [...items.slice(0, at + 1), entry, ...items.slice(at + 1)]
}

/* Shown only to ADMIN (search-index maintenance and the
   automated-moderation console). */
const ADMIN_NAV = [
  { to:'/admin/search',     icon:'shield',    label:'Search admin' },
  { to:'/admin/moderation', icon:'hourglass', label:'Moderation' },
]

/* ---- delivering one live notification ----------------------------------
   Two independent channels, each with its own column in the settings matrix:
   the chime IS the IN_APP channel, the OS notification IS the DESKTOP one.
   They are deliberately not exclusive — a background tab can do both, and
   desktopNotify's own gate already declines while the tab is visible.

   Anything in LOCKED_NOTIFICATION_TYPES is BYPASS_ALL server-side (account
   warnings) and skips both the matrix and the quiet-hours check, exactly as
   the backend's own fan-out does. */
async function deliverInApp(n) {
  const type = n?.type
  const bypass = type ? LOCKED_NOTIFICATION_TYPES.has(type) : false

  let prefs = null
  try { prefs = await api.settings.notifications.prefs() } catch { /* fail open */ }

  const inAppOff = !bypass && type && prefs?.matrix?.[type]?.IN_APP === false
  const quiet = !bypass && !!prefs?.dnd && inQuietHours(prefs.dnd)
  if (!inAppOff && !quiet) playChime('notification')

  if (await shouldDeliver(type)) {
    notify({
      title: n.title || 'Nibras',
      body: n.body || undefined,
      tag: n.id ? String(n.id) : undefined,
      deepLink: n.deepLink || '/notifications',
    })
  }
}

/* Main pages → bottom tab bar; every page (incl. these) → the sidebar drawer.
   Messages is a first-class tab here, not just a topbar icon: on a phone the
   topbar shortcut competes with the search field for the same row, and chat
   is the one surface people return to on a loop. It carries the same live
   `totalUnread` badge the sidebar and topbar read. */
const BOTTOM_TABS = [
  { to:'/',        icon:'home',  label:'Home', end:true },
  { to:'/reels',   icon:'reels', label:'Reels' },
  { to:'/chat',    icon:'chat',  label:'Chats', badge:'chat' },
  { to:'/profile', icon:'user',  label:'You' },
]

export function Layout() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, logout } = useAuth()
  // Pending follow requests (private accounts) — a sidebar entry with a badge appears only while there are some.
  const followRequests = useFollowRequestsCount(!!user)
  const { t: pt } = usePrivacyText()
  // Layout renders inside <ChatProvider> (App.jsx), so the chat badge reads the
  // same live socket every chat surface uses — no second stream for the shell.
  const { totalUnread } = useChat()
  /* No invented identity: Layout renders behind RequireAuth, so `user` is
     effectively always present — and when it briefly isn't (corrupt cache
     race), the me-chip and you-card simply don't render rather than
     showing a fabricated "You / @you" account. */
  const me = user
  const [composeType, setComposeType] = React.useState(null)
  const [editPost, setEditPost] = React.useState(null)
  const [unread, setUnread] = React.useState(0)
  React.useEffect(() => {
    const t = setTimeout(() => { (window.requestIdleCallback || ((f) => setTimeout(f, 1)))(() => { loadComposeModal().catch(() => {}) }) }, 6000)
    return () => clearTimeout(t)
  }, [])
  /* Cosmetic settings are stored server-side and applied HERE — the backend
     never interprets them. main.jsx already applied the cached copy before
     first paint; this refreshes from the server once the session exists, and
     re-runs whenever a settings panel writes one of those blocks. */
  React.useEffect(() => {
    loadAndApplyPrefs()
    const rerun = () => { loadAndApplyPrefs() }
    window.addEventListener(PREFS_EVENT, rerun)
    return () => window.removeEventListener(PREFS_EVENT, rerun)
  }, [])

  // any page can open the composer by dispatching window 'ika:compose'.
  // detail is a postType string (create) OR { editPost } (edit, §6.4).
  // CRITICAL: when opening EDIT mode, always re-fetch the canonical post
  // before showing the modal. Feed items only carry `textPreview` (truncated
  // to 280 chars by POST_API §5), so if we let the modal pre-fill its
  // textarea from a feed-shape post, saving without retyping would overwrite
  // the full body with the truncated preview — silent data loss.
  React.useEffect(() => {
    const h = async (e) => {
      const d = e.detail
      if (d && typeof d === 'object' && d.editPost) {
        /* Editing moved to its own dialog (docs/post-actions): the old event still works and lands there. */
        window.dispatchEvent(new CustomEvent('ika:post-edit', { detail: { post: d.editPost } }))
      } else {
        setEditPost(null); setComposeType(d || 'TEXT')
      }
    }
    window.addEventListener('ika:compose', h)
    return () => window.removeEventListener('ika:compose', h)
  }, [])

  // live unread badge: seed from /unread/count, then SET from `unread-count` SSE
  // events (absolute — never hand-increment; aggregated rows wouldn't add up).
  // ONE shared stream app-wide (api.notifications.subscribe fans a single
  // hardened socket out — watchdog + expired-token heal live in there, not
  // here). The chime rides this subscription; the 1.2s throttle in chime.js
  // absorbs coalesced bursts. `onConnected` fires on EVERY (re)connect and is
  // the reconcile signal — a badge event missed while the socket was dead is
  // recovered by re-reading the exact O(1) counter.
  React.useEffect(() => {
    initChime()                                  // arm the autoplay unlock on the first gesture
    // The tab badge is `unseen` (rows never shown on screen), not `unread` — brief §6.5. An older server answers both with the unread count.
    const reseed = () => api.notificationsV2.counts().then(c => setUnread(c.unseen)).catch(() => {})
    reseed()
    return api.notifications.subscribe({
      onUnreadCount: setUnread,
      onDismiss: ({ ids }) => dismissBanners(ids),          // read on another device: clear the banner here
      /* Delivery obeys the user's own settings. The chime is the IN_APP channel
         and the OS notification is the DESKTOP channel, so each is gated on its
         own column of the matrix plus the quiet-hours window — a person who
         turned reactions off in Settings should not be pinged by one, and
         "quiet hours" that still chimes is not quiet.

         Both gates fail OPEN (an unreachable settings endpoint plays the sound):
         nothing here is a privacy decision, and a silent client is
         indistinguishable from a broken one. Security alerts are BYPASS_ALL
         server-side and stay audible either way. */
      onNotification: (n) => {
        if (!n?.unread) return
        if (!document.hidden && bannerWanted(n, window.location.pathname)) showBanner(n)     // foreground: an in-app banner for P0 / P1 (brief §9.2)
        deliverInApp(n).catch(() => playChime('notification'))
      },
      onConnected: reseed,
    })
  }, [])

  /* A clicked OS notification must land inside the router, not reload the app.
     desktopNotify dispatches this rather than touching window.location. */
  React.useEffect(() => {
    const h = (e) => { const to = e.detail; if (typeof to === 'string' && to) navigate(to) }
    window.addEventListener(NAVIGATE_EVENT, h)
    return () => window.removeEventListener(NAVIGATE_EVENT, h)
  }, [navigate])

  const onPublished = (post) => {
    window.dispatchEvent(new CustomEvent('ika:post-created', { detail: post }))
    /* A held post is dropped from EVERY list endpoint for its own author
       (MODERATION_FRONTEND §7.3) — GET /posts/{id} is the only read that still
       serves it. Landing on '/' relies on the event above, which only helps
       when the feed was already mounted; published from any other page, the
       feed mounts fresh, refetches, and the held post is reachable nowhere.
       So a held post lands its author on the post page itself, where the
       ModerationNotice + re-check watch live. */
    navigate(isHeld(post) && post?.id ? `/posts/${post.id}` : '/')
  }
  // edit (PATCH §6.4): patch in place, stay on the current page
  const onEdited = (post) => window.dispatchEvent(new CustomEvent('ika:post-updated', { detail: post }))
  const closeCompose = () => { setComposeType(null); setEditPost(null) }
  /* Sign-out with uploads still running (Create-flow brief §8.17): finish them, or cancel them — a queue is never
     uploaded under a different account, so nothing is silently dropped or silently continued. */
  const pub = usePublisher()
  const { t: ct } = useCreateText()
  const [logoutAsk, setLogoutAsk] = React.useState(false)
  const doLogout = async () => { releasePublisher(); await logout(); navigate('/login') }
  const signOut = async () => { if (pub?.manager.hasPending()) { setLogoutAsk(true); return } await doLogout() }

  const { t: st } = useShellText()
  const [cmdOpen, setCmdOpen] = React.useState(false)
  const L = { '/': 'home', '/explore': 'explore', '/people': 'people', '/reels': 'reels', '/qna': 'qna', '/research': 'research',
    '/notifications': 'notifications', '/chat': 'messages', '/profile': 'profile', '/settings': 'settings', '/admin/search': 'searchAdmin', '/admin/moderation': 'moderation' }
  const counts = { '/notifications': unread, '/chat': totalUnread, '/follow-requests': followRequests }
  const navItems = withFollowRequests(isPlatformAdmin(me) ? [...NAV, ...ADMIN_NAV] : NAV, followRequests, pt('requestsTitle'))
    .map(n => ({ ...n, label: L[n.to] ? st(L[n.to]) : n.label, count: counts[n.to] || 0 }))
  const tabs = {
    bottom: BOTTOM_TABS.map(b => ({ ...b, label: st({ '/': 'home', '/reels': 'reels', '/chat': 'chats', '/profile': 'you' }[b.to]), count: b.badge === 'chat' ? totalUnread : 0 })),
    top: [{ to: '/notifications', icon: 'bell', label: st('notifications'), count: unread }],
  }
  /* Full-bleed screens (reels, a story) draw their own chrome on phones. */
  const bare = /^\/(stories)\//.test(location.pathname)

  /* The last main tab, for the next cold start (docs/guest/BRIEF.md 4.1: a signed-in launch opens the last tab, Home the first time). */
  React.useEffect(() => {
    const p = location.pathname
    const tab = p === '/' || p === '/home' ? 'home' : /^\/reels(\/|$)/.test(p) ? 'reels' : /^\/explore(\/|$)/.test(p) ? 'explore' : /^\/chat(\/|$)/.test(p) ? 'chats' : p === '/profile' ? 'me' : null
    if (tab) { try { localStorage.setItem('ika_last_tab', tab) } catch { /* storage blocked */ } }
  }, [location.pathname])

  /* Unread in the tab title, so a background tab still tells you (brief §9). Pages that set their own title keep theirs. */
  React.useEffect(() => {
    const n = (unread || 0) + (totalUnread || 0)
    const base = document.title.replace(/^\(\d+\+?\)\s*/, '')
    document.title = n > 0 ? `(${n > 99 ? '99+' : n}) ${base}` : base
  }, [unread, totalUnread, location.pathname])

  return (
    <AppShell me={me} nav={navItems} tabs={tabs} bare={bare} onCreate={openCreateHub} onSearch={() => setCmdOpen(true)} onSignOut={signOut}>
      <CommandMenu open={cmdOpen} onOpenChange={setCmdOpen} pages={navItems} onCreate={openCreateHub}/>
        {/* lazy page chunks resolve here → the shell stays, only content shows the loader. NO animated wrapper around
            the Outlet: several pages render position:fixed stages (.reels-view, story viewer) that size against the
            viewport, and a wrapper carrying a transform/filter becomes their containing block and collapses them. */}
        {/* The upload tracker: a slim card above the content while anything is publishing (hidden inside the create flow itself). */}
        {/* The one-time "people who aren't signed in can now see your public profile" card (guest mode, brief 5.2). */}
        <GuestNoticeHost/>
        {!location.pathname.startsWith('/create') && <div className="cj-dock"><JobTracker/></div>}
        <React.Suspense fallback={<div className="main center"><div className="col-main"><Loader label="Loading…"/></div></div>}>
          <Outlet/>
        </React.Suspense>

      {composeType && (
        <React.Suspense fallback={null}>
          <ComposeModal
            type={composeType === 'EDIT' ? undefined : composeType}
            editPost={composeType === 'EDIT' ? editPost : null}
            onClose={closeCompose} onPublished={onPublished} onEdited={onEdited}/>
        </React.Suspense>
      )}
      <ToastHost/>
      <NotifBannerHost/>
      <NotifAskHost/>
      <DialogHost/>
      <PostActionsHost/>
      <DocumentReaderHost/>
      <CreateHubHost/>
      <JobAnnouncer/>
      {logoutAsk && (
        <AppSheet title={ct('uploadsLogoutTitle')} detents={['fit']} onClose={() => setLogoutAsk(false)}
          footer={<>
            <button type="button" className="cf-btn primary" onClick={() => setLogoutAsk(false)}>{ct('uploadsFinishFirst')}</button>
            <button type="button" className="cf-btn danger" onClick={async () => { pub?.manager.cancelAll(); setLogoutAsk(false); await doLogout() }}>{ct('uploadsCancelAll')}</button>
          </>}>
          <p style={{ margin: 0 }}>{ct('uploadsLogoutHelp')}</p>
        </AppSheet>
      )}
      {/* Persistent "you are sharing your live location" indicator + the live-share sender (spec §6.4). */}
      <LiveShareBanner/>
      {/* 403 STEP_UP_REQUIRED interceptor (error guide §2.2): http.js parks
          the failing request here, the modal arms the window, the request
          replays. Mounted once, app-wide, like the other overlays. */}
      <StepUpHost/>
      <ShareHost/>
      {/* Reporting is reachable from every content surface, so its host lives
          with the other app-wide overlays rather than on any one page. */}
      <ReportHost/>
      <TextmodHost/>
      {/* Feed v2 dialogs (why am I seeing this / who reacted / not interested) + the Undo snackbar. */}
      <FeedDialogHost/>
      {/* The client version gate (§19) + policy re-consent prompt. Renders
          nothing unless the server says this build is out of date or a policy
          moved on since the person accepted it. */}
      <VersionGate/>
      {/* Renders nothing unless mock mode is on — see components/MockBadge.jsx. */}
      <MockBadge/>
    </AppShell>
  )
}
