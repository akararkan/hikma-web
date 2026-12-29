/* PERF: start downloading the current route's code at boot.
   The page chunks are React.lazy, and React only asks for one after the auth check has finished and the router has
   matched — which puts a full network round trip (hundreds of ms on a phone) between "the shell is running" and
   "the page's code starts downloading". Asking for the same module from main.jsx, in parallel with the auth call,
   removes that wait. `lazy()` in App.jsx resolves to the same module promise, so nothing is fetched twice and nothing
   changes about what renders. Best-effort: a failure here is ignored (React.lazy will retry on its own).

   Signed out → the sign-in page; signed in → the page for the URL. Unknown URLs preload nothing. */
const ROUTES = [
  [/^\/$/, () => import('../pages/FeedPage.jsx')],
  [/^\/explore(\/|$)/, () => import('../pages/ExplorePage.jsx')],
  [/^\/search(\/|$)/, () => import('../pages/SearchPage.jsx')],
  [/^\/tags?\//, () => import('../pages/TagPage.jsx')],
  [/^\/reels(\/|$)/, () => import('../pages/ReelsPage.jsx')],
  [/^\/qna\/[^/]+/, () => import('../pages/QuestionPage.jsx')],
  [/^\/qna(\/|$)/, () => import('../pages/QnaPage.jsx')],
  [/^\/research\/[^/]+/, () => import('../pages/ResearchDetailPage.jsx')],
  [/^\/research(\/|$)/, () => import('../pages/ResearchPage.jsx')],
  [/^\/posts\/[^/]+$/, () => import('../pages/PostPage.jsx')],
  [/^\/chat(\/|$)/, () => import('../pages/ChatPage.jsx')],
  [/^\/create(\/|$)/, () => import('../pages/CreatePage.jsx')],
  [/^\/stories\//, () => import('../pages/StoryPage.jsx')],
  [/^\/notifications(\/|$)/, () => import('../pages/NotificationsPage.jsx')],
  [/^\/profile(\/|$)/, () => import('../pages/ProfilePage.jsx')],
  [/^\/u\//, () => import('../pages/UserProfilePage.jsx')],
  [/^\/people(\/|$)/, () => import('../pages/PeoplePage.jsx')],
  [/^\/settings(\/|$)/, () => import('../pages/SettingsPage.jsx')],
]
const AUTH = () => import('../pages/AuthPage.jsx')
/* The sign-up steps are public pages: preload the one the URL names, signed in or not. */
const SIGNUP = [
  [/^\/signup\/code\/?$/, () => import('../pages/signup/CodePage.jsx')],
  [/^\/signup\/name\/?$/, () => import('../pages/signup/NamePage.jsx')],
  [/^\/signup\/birthday\/?$/, () => import('../pages/signup/BirthdayPage.jsx')],
  [/^\/signup\/username\/?$/, () => import('../pages/signup/UsernamePage.jsx')],
  [/^\/signup\/password\/?$/, () => import('../pages/signup/PasswordPage.jsx')],
  [/^\/signup\/interests\/?$/, () => import('../pages/signup/InterestsPage.jsx')],
  [/^\/signup\/photo\/?$/, () => import('../pages/signup/PhotoPage.jsx')],
  [/^\/signup\/contacts\/?$/, () => import('../pages/signup/ContactsPage.jsx')],
  [/^\/signup\/follow\/?$/, () => import('../pages/signup/FollowPage.jsx')],
  [/^\/signup\/notifications\/?$/, () => import('../pages/signup/NotifyPage.jsx')],
  [/^\/signup\/blocked\/?$/, () => import('../pages/signup/BlockedPage.jsx')],
  [/^\/signup\/?$/, () => import('../pages/signup/PhonePage.jsx')],
]

/* Guest mode: a visitor opens the public screens, so signed out the page chunk for the URL is preloaded too (it is the page they came for).
   Only /login (and an address that has no public screen) preloads the sign-in page. `/`, `/home` and the guest-only pages ride on the same chunks. */
const GUEST = [
  [/^\/(home)?\/?$/, () => import('../pages/guest/GuestHomePage.jsx')],
  [/^\/explore(\/|$)/, () => import('../pages/guest/GuestExplorePage.jsx')],
  [/^\/search(\/|$)/, () => import('../pages/guest/GuestSearchPage.jsx')],
  [/^\/tags?\//, () => import('../pages/guest/GuestTagPage.jsx')],
  [/^\/reels(\/|$)/, () => import('../pages/ReelsPage.jsx')],
  [/^\/posts\/[^/]+$/, () => import('../pages/guest/GuestPostPage.jsx')],
  [/^\/u\//, () => import('../pages/guest/GuestProfilePage.jsx')],
]

export function preloadRoute(pathname, signedIn) {
  try {
    const signupStep = SIGNUP.find(([rx]) => rx.test(pathname))?.[1]
    const login = /^\/login(\/|$)/.test(pathname)
    const load = signupStep
      ?? (login ? AUTH
        : signedIn ? ROUTES.find(([rx]) => rx.test(pathname))?.[1]
        : (GUEST.find(([rx]) => rx.test(pathname))?.[1] ?? AUTH))
    load?.().catch(() => {})
  } catch { /* best-effort */ }
}
