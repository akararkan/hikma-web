/* =========================================================
   Nibras — Islamic Knowledge Archive
   Router + providers. The Layout renders the shell; protected
   routes require auth. All data is live from the backend.

   Pages are CODE-SPLIT (React.lazy) so the initial download is
   just the shell + the first route's chunk, not the whole app —
   each page loads on demand. The shell stays mounted during
   navigation; only the content area shows the Suspense loader
   (boundary lives around <Outlet/> in Layout).
   ========================================================= */
import { Suspense, lazy, useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, Outlet, useLocation, useParams } from 'react-router-dom'
import { AuthProvider, RequireAuth, RequireRole, PLATFORM_ADMIN_ROLES, useAuth } from './context/AuthContext.jsx'
import { ChatProvider } from './context/ChatContext.jsx'

import { Layout } from './components/Layout.jsx'
import { VersionGate } from './components/VersionGate.jsx'
import { Loader, BootScreen } from './components/states.jsx'
import { api } from './api/index.js'
import { useGuestMode } from './lib/guest/guestMode.js'
import { resolveLanding } from './lib/guest/guest.js'
import { UUID_RE } from './lib/guest/paths.js'
import { UpdateHost } from './components/update/UpdateHost.jsx'
import { ChunkBoundary } from './components/update/ChunkBoundary.jsx'

const named = (p, key) => lazy(() => p().then(m => ({ default: m[key] })))
/* The component gallery exists in development builds only (brief §5.1): the import is dead code in production. */
const DevUiPage          = import.meta.env.DEV ? named(() => import('./pages/DevUiPage.jsx'), 'DevUiPage') : null
const AuthPage           = named(() => import('./pages/AuthPage.jsx'), 'AuthPage')
/* Phone sign-up, steps 1-11 (one page per step, one URL per page). Steps 7-11 need a signed-in person (SignupGate sends others to /login). */
const SignupPhonePage    = named(() => import('./pages/signup/PhonePage.jsx'), 'PhonePage')
const SignupCodePage     = named(() => import('./pages/signup/CodePage.jsx'), 'CodePage')
const SignupNamePage     = named(() => import('./pages/signup/NamePage.jsx'), 'NamePage')
const SignupBirthdayPage = named(() => import('./pages/signup/BirthdayPage.jsx'), 'BirthdayPage')
const SignupUsernamePage = named(() => import('./pages/signup/UsernamePage.jsx'), 'UsernamePage')
const SignupPasswordPage = named(() => import('./pages/signup/PasswordPage.jsx'), 'PasswordPage')
const SignupInterestsPage = named(() => import('./pages/signup/InterestsPage.jsx'), 'InterestsPage')
const SignupPhotoPage    = named(() => import('./pages/signup/PhotoPage.jsx'), 'PhotoPage')
const SignupContactsPage = named(() => import('./pages/signup/ContactsPage.jsx'), 'ContactsPage')
const SignupFollowPage   = named(() => import('./pages/signup/FollowPage.jsx'), 'FollowPage')
const SignupNotifyPage   = named(() => import('./pages/signup/NotifyPage.jsx'), 'NotifyPage')
const SignupBlockedPage  = named(() => import('./pages/signup/BlockedPage.jsx'), 'BlockedPage')
const SignupGate         = named(() => import('./pages/signup/SignupGate.jsx'), 'SignupGate')
const FeedPage           = named(() => import('./pages/FeedPage.jsx'), 'FeedPage')
const ExplorePage        = named(() => import('./pages/ExplorePage.jsx'), 'ExplorePage')
const ReelsPage          = named(() => import('./pages/ReelsPage.jsx'), 'ReelsPage')
const WatchedReelsPage   = named(() => import('./pages/WatchedReelsPage.jsx'), 'WatchedReelsPage')
const QnaPage            = named(() => import('./pages/QnaPage.jsx'), 'QnaPage')
const QuestionPage       = named(() => import('./pages/QuestionPage.jsx'), 'QuestionPage')
const ResearchPage       = named(() => import('./pages/ResearchPage.jsx'), 'ResearchPage')
const ResearchDetailPage = named(() => import('./pages/ResearchDetailPage.jsx'), 'ResearchDetailPage')
const PostPage           = named(() => import('./pages/PostPage.jsx'), 'PostPage')
const ReactorsPage       = named(() => import('./pages/ReactorsPage.jsx'), 'ReactorsPage')
const NotificationsPage  = named(() => import('./pages/NotificationsPage.jsx'), 'NotificationsPage')
const FollowRequestsPage = named(() => import('./pages/FollowRequestsPage.jsx'), 'FollowRequestsPage')
const ActivityPage       = named(() => import('./pages/ActivityPage.jsx'), 'ActivityPage')
const ActivityManagePage = named(() => import('./pages/ActivityManagePage.jsx'), 'ActivityManagePage')
const RecentlyDeletedPage = named(() => import('./pages/RecentlyDeletedPage.jsx'), 'RecentlyDeletedPage')
const SavedPage          = named(() => import('./pages/SavedPage.jsx'), 'SavedPage')
const ProfilePage        = named(() => import('./pages/ProfilePage.jsx'), 'ProfilePage')
const UserProfilePage    = named(() => import('./pages/UserProfilePage.jsx'), 'UserProfilePage')
const PeoplePage         = named(() => import('./pages/PeoplePage.jsx'), 'PeoplePage')
const SettingsPage       = named(() => import('./pages/SettingsPage.jsx'), 'SettingsPage')
const TagPage            = named(() => import('./pages/TagPage.jsx'), 'TagPage')
const SearchPage         = named(() => import('./pages/SearchPage.jsx'), 'SearchPage')
const ChatPage           = named(() => import('./pages/ChatPage.jsx'), 'ChatPage')
const ChatJoinPage       = named(() => import('./pages/ChatJoinPage.jsx'), 'ChatJoinPage')
const CreatePage         = named(() => import('./pages/CreatePage.jsx'), 'CreatePage')
const StoryPage          = named(() => import('./pages/StoryPage.jsx'), 'StoryPage')

const AdminSearchPage    = named(() => import('./pages/AdminSearchPage.jsx'), 'AdminSearchPage')
const AdminModerationPage = named(() => import('./pages/AdminModerationPage.jsx'), 'AdminModerationPage')
const QrResolvePage      = named(() => import('./pages/QrResolvePage.jsx'), 'QrResolvePage')
const PolicyPage         = named(() => import('./pages/PolicyPage.jsx'), 'PolicyPage')
const LinkPage           = named(() => import('./pages/LinkPage.jsx'), 'LinkPage')
const UnavailablePage    = named(() => import('./pages/UnavailablePage.jsx'), 'UnavailablePage')

/* Guest mode (docs/guest/BRIEF.md): a visitor with no session gets the public screens in their own shell. */
const GuestLayout        = named(() => import('./components/guest/GuestLayout.jsx'), 'GuestLayout')
const GatePage           = named(() => import('./components/guest/GatePage.jsx'), 'GatePage')
const NotAvailable       = named(() => import('./components/guest/NotAvailable.jsx'), 'NotAvailable')
const GuestHomePage      = named(() => import('./pages/guest/GuestHomePage.jsx'), 'GuestHomePage')
const GuestExplorePage   = named(() => import('./pages/guest/GuestExplorePage.jsx'), 'GuestExplorePage')
const GuestSearchPage    = named(() => import('./pages/guest/GuestSearchPage.jsx'), 'GuestSearchPage')
const GuestTagPage       = named(() => import('./pages/guest/GuestTagPage.jsx'), 'GuestTagPage')
const GuestPostPage      = named(() => import('./pages/guest/GuestPostPage.jsx'), 'GuestPostPage')
const GuestProfilePage   = named(() => import('./pages/guest/GuestProfilePage.jsx'), 'GuestProfilePage')
const InfoPage           = named(() => import('./pages/guest/InfoPage.jsx'), 'InfoPage')
const ReportPage         = named(() => import('./pages/guest/ReportPage.jsx'), 'ReportPage')

const fullScreenLoader = <div className="main center"><div className="col-main"><Loader label="Loading…"/></div></div>

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        {/* Outside <Routes> so the build gate runs on EVERY route, including
            /login and /signup — GET /app/config is permitAll exactly so a
            client with a defect is retired before anyone signs in. Inside the
            router because it navigates. Signed out it issues that one public
            call and, if it fails, renders nothing (fail open). */}
        <VersionGate/>
        {/* The web update prompt (docs/update/WEB.md): above every shell, the guest shell and the sign-in pages. A lazy file that
            cannot load after a deploy reloads the page once, then asks; <ChunkBoundary/> keeps the page quiet meanwhile. */}
        <UpdateHost/>
        <ChunkBoundary>
        <Suspense fallback={fullScreenLoader}>
          <Routes>
            {/* public auth routes */}
            <Route path="/login" element={<AuthPage/>}/>
            {/* Sign-up is the phone flow now (docs/signup): the old e-mail form is gone, its address redirects. */}
            <Route path="/register" element={<Navigate to="/signup" replace/>}/>
            <Route path="/signup" element={<SignupGate/>}>
              <Route index element={<SignupPhonePage/>}/>
              <Route path="code" element={<SignupCodePage/>}/>
              <Route path="name" element={<SignupNamePage/>}/>
              <Route path="birthday" element={<SignupBirthdayPage/>}/>
              <Route path="username" element={<SignupUsernamePage/>}/>
              <Route path="password" element={<SignupPasswordPage/>}/>
              <Route path="interests" element={<SignupInterestsPage/>}/>
              <Route path="photo" element={<SignupPhotoPage/>}/>
              <Route path="contacts" element={<SignupContactsPage/>}/>
              <Route path="follow" element={<SignupFollowPage/>}/>
              <Route path="notifications" element={<SignupNotifyPage/>}/>
              <Route path="blocked" element={<SignupBlockedPage/>}/>
            </Route>
            {/* Policy documents are permitAll and are linked from the signup
                consent line, so they must render without a session. */}
            <Route path="/policies/:key" element={<PolicyPage/>}/>
            {/* Copied share links (brief §12): public, resolved server-side, outside every shell so a signed-out reader sees the summary or the generic card.
                A UUID after /p/ is a post (the canonical public address) and goes to the post page. */}
            <Route path="/p/:idOrToken" element={<PostOrLink/>}/>
            <Route path="/r/:token" element={<LinkPage kind="REEL"/>}/>

            {/* The app shell. ShellEntry picks the member shell (RequireAuth + ChatProvider + Layout) or the visitor shell (GuestLayout). */}
            <Route element={<ShellEntry/>}>
              {/* ---- screens a visitor may open (and members too, with their own data) ---- */}
              <Route index element={<Landing/>}/>
              <Route path="home" element={<ByViewer member={<FeedPage/>} guest={<GuestHomePage/>}/>}/>
              <Route path="explore" element={<ByViewer member={<ExplorePage/>} guest={<GuestExplorePage/>}/>}/>
              <Route path="search" element={<ByViewer member={<SearchPage/>} guest={<GuestSearchPage/>}/>}/>
              <Route path="tags/:tag" element={<ByViewer member={<TagPage/>} guest={<GuestTagPage/>}/>}/>
              <Route path="tag/:tag" element={<ByViewer member={<TagPage/>} guest={<GuestTagPage/>}/>}/>
              <Route path="reels" element={<ReelsPage/>}/>
              <Route path="reels/:id" element={<ReelsPage/>}/>
              <Route path="posts/:id" element={<ByViewer member={<PostPage/>} guest={<GuestPostPage/>}/>}/>
              <Route path="u/:id" element={<UserRoute/>}/>
              <Route path="about" element={<InfoPage page="about"/>}/>
              <Route path="terms" element={<InfoPage page="terms"/>}/>
              <Route path="privacy" element={<InfoPage page="privacy"/>}/>
              <Route path="help" element={<InfoPage page="help"/>}/>
              <Route path="help/report" element={<ReportPage/>}/>
              {/* No shop or store exists in either app (docs/guest/DESIGN.md F): the addresses answer the one "not available" screen. */}
              <Route path="shop" element={<NotAvailable/>}/>
              <Route path="shop/:id" element={<NotAvailable/>}/>
              <Route path="store/:id" element={<NotAvailable/>}/>
              <Route path="unavailable" element={<UnavailablePage/>}/>
              {/* the rules' own addresses */}
              <Route path="chats" element={<Alias to="/chat"/>}/>
              <Route path="chats/:id" element={<Alias to="/chat"/>}/>
              <Route path="me" element={<Alias to="/profile"/>}/>

              {/* ---- account-only: a visitor gets the small gate page here (never a redirect to /login) ---- */}
              <Route element={<AccountOnly/>}>
                <Route path="reels/watched" element={<WatchedReelsPage/>}/>
                <Route path="qna" element={<QnaPage/>}/>
                <Route path="qna/:id" element={<QuestionPage/>}/>
                <Route path="research" element={<ResearchPage/>}/>
                <Route path="research/:id" element={<ResearchDetailPage/>}/>
                <Route path="posts/:id/reactors" element={<ReactorsPage/>}/>
                <Route path="chat" element={<ChatPage/>}/>
                <Route path="chat/requests" element={<ChatPage/>}/>
                {/* invite links are shared as URLs, so joining has to be a real
                    route — it redeems the token then replaces itself with the
                    group's thread. Declared BEFORE chat/:id so "join" is never
                    mistaken for a conversation id. */}
                <Route path="chat/join/:token" element={<ChatJoinPage/>}/>
                <Route path="chat/:id" element={<ChatPage/>}/>
                {/* /join/{token} is the server-minted share URL for a group
                    invite (same page as the older /chat/join/:token, kept for
                    existing links). */}
                <Route path="join/:token" element={<ChatJoinPage/>}/>

                {/* Create hub, post/reel/story flows, upload queue and drafts (pages/CreatePage.jsx). */}
                <Route path="create/*" element={<CreatePage/>}/>
                <Route path="stories/:authorId" element={<StoryPage/>}/>

                {DevUiPage && <Route path="dev/ui" element={<DevUiPage/>}/>}
                <Route path="notifications" element={<NotificationsPage/>}/>
                <Route path="follow-requests" element={<FollowRequestsPage/>}/>
                {/* Your activity (docs/activity-manage): Posts / Comments / Likes you can manage. The v1 history page moved to /activity/log. */}
                <Route path="activity" element={<ActivityManagePage/>}/>
                <Route path="activity/log" element={<ActivityPage/>}/>
                <Route path="activity/deleted" element={<RecentlyDeletedPage/>}/>
                <Route path="saved" element={<SavedPage/>}/>
                <Route path="cart" element={<Navigate to="/unavailable" replace/>}/>
                <Route path="profile" element={<ProfilePage/>}/>
                <Route path="people" element={<PeoplePage/>}/>
                {/* Settings is deep-linkable per section: /settings/security,
                    /settings/privacy… Bare /settings falls back to the first
                    section inside the page. */}
                <Route path="settings" element={<SettingsPage/>}/>
                <Route path="settings/:tab" element={<SettingsPage/>}/>
                {/* Where a scanned IKA QR code lands. The token is opaque and
                    rotatable, so this resolves it server-side rather than
                    carrying a user id in the code itself. */}
                <Route path="qr/:opaque" element={<QrResolvePage/>}/>
                {/* Platform-admin only. The gate renders the refusal in place
                    rather than redirecting — see RequireRole. */}
                <Route path="admin/search" element={
                  <RequireRole roles={PLATFORM_ADMIN_ROLES}><AdminSearchPage/></RequireRole>
                }/>
                {/* The automated-moderation console: review queue, decision-engine
                    thresholds and the classifier's own lifecycle. ADMIN only —
                    there are two platform roles (USER | ADMIN), no staff tiers. */}
                <Route path="admin/moderation" element={
                  <RequireRole roles={PLATFORM_ADMIN_ROLES}><AdminModerationPage/></RequireRole>
                }/>
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/" replace/>}/>
          </Routes>
        </Suspense>
        </ChunkBoundary>
      </BrowserRouter>
    </AuthProvider>
  )
}

/* ---- Guest mode routing -------------------------------------------------------------------------------------------------
   ONE route tree for everybody: the same URLs serve the member shell and the visitor shell. The shell is chosen at render time:
     · signed in, or the kill switch (`guestMode` from GET /app/config) is off/unknown-and-failed → today's behaviour exactly:
       RequireAuth (a visitor is sent to /login) + ChatProvider + Layout;
     · a visitor while guest mode is on → GuestLayout (no realtime, no chat, no composer).
   Screens that exist for both choose their data by `signedIn` (ByViewer); account-only screens sit under AccountOnly, which shows a
   visitor the small gate page (never a redirect to /login). */
function ShellEntry() {
  const { signedIn } = useAuth()
  const mode = useGuestMode(!signedIn)
  if (signedIn || mode === false) {
    return <RequireAuth><ChatProvider><Layout/></ChatProvider></RequireAuth>
  }
  if (mode === null) return <BootScreen/>
  return <GuestLayout/>
}
function AccountOnly() {
  const { signedIn } = useAuth()
  return signedIn ? <Outlet/> : <GatePage/>
}
function ByViewer({ member, guest }) {
  const { signedIn } = useAuth()
  return signedIn ? member : guest
}
const LAST_TAB_KEY = 'ika_last_tab'
const readLastTab = () => { try { return localStorage.getItem(LAST_TAB_KEY) } catch { return null } }
/* `/` is the first page. On a COLD start (the first history entry) the rules choose it: a visitor → Reels, a member → their last tab (Home the
   first time). Any later visit to `/` (the Home link) is simply Home. With guest mode off nothing changes: `/` is Home. */
function Landing() {
  const { signedIn } = useAuth()
  const loc = useLocation()
  const cold = loc.key === 'default'
  const mode = useGuestMode(cold)
  if (cold) {
    if (mode === null) return <BootScreen/>
    if (mode === true) {
      const to = resolveLanding({ session: { signedIn }, lastTab: readLastTab() })
      if (to !== '/home') return <Navigate to={to} replace/>
    }
  }
  return <ByViewer member={<FeedPage/>} guest={<GuestHomePage/>}/>
}
/* /p/:idOrToken — a UUID is a post (the canonical public address); anything else is a copied share-link token (LinkPage, outside every shell). */
function PostOrLink() {
  const { idOrToken } = useParams()
  const loc = useLocation()
  if (UUID_RE.test(idOrToken || '')) return <Navigate to={`/posts/${idOrToken}${loc.search}`} replace/>
  return <LinkPage kind="POST"/>
}
/* /u/:idOrUsername — a UUID is the existing id flow; anything else is a username. */
function UserRoute() {
  const { id } = useParams()
  const { signedIn } = useAuth()
  if (!signedIn) return <GuestProfilePage/>
  if (UUID_RE.test(id || '')) return <UserProfilePage/>
  return <UsernameToId/>
}
function UsernameToId() {
  const { id } = useParams()
  const loc = useLocation()
  const [to, setTo] = useState(null)
  useEffect(() => {
    let alive = true
    api.users.getByUsername(id).then(u => { if (alive) setTo(u?.id ? `/u/${u.id}${loc.search}` : '/unavailable') }).catch(() => { if (alive) setTo('/unavailable') })
    return () => { alive = false }
  }, [id, loc.search])
  return to ? <Navigate to={to} replace/> : <BootScreen/>
}
/* The rules' addresses (/chats, /me) are the app's; the web's are /chat and /profile. */
function Alias({ to }) {
  const { id } = useParams()
  const loc = useLocation()
  return <Navigate to={`${to}${id ? `/${id}` : ''}${loc.search}`} replace/>
}
