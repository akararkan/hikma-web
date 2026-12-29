/* Route inventory for nibras-web (src/App.jsx). Tier per spec §2.3.
   `actions` drive overlay/state snapshots: each step is { click | type | key | wait }.
   Mock ids come from src/mock/data.json (fixture data only — no real personal data). */
export const ROUTES = [
  { id: 'login', path: '/login', tier: 1, auth: false },
  { id: 'register', path: '/register', tier: 2, auth: false },
  { id: 'policy', path: '/policies/terms', tier: 3, auth: false },
  { id: 'home', path: '/', tier: 1 },
  { id: 'explore', path: '/explore', tier: 1 },
  { id: 'search', path: '/search?q=nibras', tier: 1 },
  { id: 'reels', path: '/reels', tier: 1, mask: ['video'] },
  { id: 'qna', path: '/qna', tier: 2 },
  { id: 'research', path: '/research', tier: 2 },
  { id: 'chat', path: '/chat', tier: 1 },
  { id: 'notifications', path: '/notifications', tier: 2 },
  { id: 'follow-requests', path: '/follow-requests', tier: 3 },
  { id: 'activity', path: '/activity', tier: 2 },
  { id: 'saved', path: '/saved', tier: 2 },
  { id: 'profile', path: '/profile', tier: 1 },
  { id: 'people', path: '/people', tier: 2 },
  { id: 'settings', path: '/settings', tier: 1 },
  { id: 'settings-privacy', path: '/settings/privacy', tier: 2 },
  { id: 'reels-watched', path: '/reels/watched', tier: 3 },
  { id: 'admin-search', path: '/admin/search', tier: 3 },
  { id: 'admin-moderation', path: '/admin/moderation', tier: 3 },
  { id: 'not-found', path: '/this-route-does-not-exist', tier: 3 },
  { id: 'state-compose', path: '/', tier: 2, clsGate: false, actions: [{ click: 'button.cta-compose, a.mid[aria-label="Create"]', wait: 700 }] },
  { id: 'state-post-menu', path: '/', tier: 2, clsGate: false, actions: [{ click: 'button[aria-label="Post options"]', wait: 600 }] },
  { id: 'state-search-typeahead', path: '/', tier: 2, clsGate: false, actions: [{ focus: '.tb-search input', type: 'nib', wait: 700 }] },
]

/* clsGate:false — state routes open overlays with a scripted .click(), which Chrome does not count as
   user input, so shifts that a real tap would exclude (hadRecentInput) are scored. Their CLS is
   recorded but not gated. */

/* Mock session + language for every run (fixture user u-amina from src/mock/data.json). */
const MOCK_LANG = { en: 'en', ar: 'ar', ckb: 'ku', kmr: 'ku' }
export function storageFor(lang, route) {
  const s = { ika_mock: 'on', ika_lang: lang, ika_mock_lang: MOCK_LANG[lang] || 'en', ika_token: null, ika_user: null }
  if (route.auth !== false) { s.ika_token = 'mock-token'; s.ika_user = JSON.stringify({ id: 'u-amina', userId: 'u-amina', username: 'amina.tahir' }) }
  return s
}
/* Dynamic regions masked in screenshots (relative times, live counters, media). Test-only. */
export const GLOBAL_MASK = ['video', 'time', '[data-visual-mask]']

/* Mock mode deliberately does NOT implement the v2 engines below: their 404 is the signal
   that drives the client's legacy fallback (feed → /posts/feed/home, reels → legacy feed,
   search → classic search). Requests to these paths are expected in mock mode and are
   excluded from the first-party-error gate — any OTHER 4xx/5xx still fails it. */
export const EXPECTED_MOCK_404 = [
  /\/api\/v1\/feed\/for-you(\?|$)/,
  /\/api\/v1\/feed\/trending(\?|$)/,
  /\/api\/v1\/feed\/i18n(\?|$)/,
  /\/api\/v1\/reels\/feed(\?|$)/,
  /\/api\/v1\/search\/v2(\?|$)/,
  /\/api\/v1\/search\/suggest(\?|$)/,
]

/* Component variables set inline at runtime on the element that uses them (and always guarded):
   used-but-not-declared in any stylesheet is expected for these. */
export const RUNTIME_VARS = ['--v', '--x', '--i', '--cover']
