/* =========================================================
   Integration gaps — routes no domain claimed.
   ---------------------------------------------------------
   Registered LAST, so nothing here can shadow a domain
   handler. When a route in this file properly belongs to a
   domain, move it there and delete it from here.

   Each entry says WHY it ended up homeless, because "nobody
   claimed it" is usually a sign the ownership boundary is in
   the wrong place, not that the endpoint is unimportant.
   ========================================================= */
import { NO_CONTENT } from '../util.js'

/* Email preferences (USER_API §16) sit on /users/me/* but are rendered by the
   Settings > Emails tab, so the users agent read them as settings and the
   settings agent read them as users. They are a real, separate backend from
   the notification matrix — which is exactly the confusion the Settings copy
   now explains. */
function emailPrefs(db) {
  if (!db._emailPrefs) {
    db._emailPrefs = { master: true, social: true, mentions: true, system: true, trending: false }
  }
  return db._emailPrefs
}

export const routes = [
  {
    m: 'GET',
    p: /^\/api\/v1\/users\/me\/email-preferences$/,
    fn: (db) => emailPrefs(db),
  },
  {
    m: 'PATCH',
    p: /^\/api\/v1\/users\/me\/email-preferences$/,
    fn: (db, { body }) => Object.assign(emailPrefs(db), body || {}),
  },
  {
    m: 'POST',
    p: /^\/api\/v1\/users\/me\/email-preferences\/test$/,
    fn: (db) => ({ queued: true, to: db.me?.email || 'you@example.org' }),
  },
  {
    m: 'POST',
    p: /^\/api\/v1\/users\/me\/email-preferences\/unsubscribe-all$/,
    fn: (db) => {
      const p = emailPrefs(db)
      for (const k of Object.keys(p)) p[k] = false
      return NO_CONTENT
    },
  },

  /* ---------------------------------------------------------------------------------
     Endpoints added after the fixture was written (UI audit, UI-W-011). Without them
     mock mode logged first-party 404s on every page — follow-request badge, live-location
     banner, chat draft sync, privacy cards, video limits. Shapes follow the backend
     controllers/docs; state is in-memory per session, defaults are the backend defaults.
     The v2 feed / reels / search engines are NOT mocked on purpose: their 404 is how the
     client's legacy fallback is exercised (tests/visual/routes.mjs EXPECTED_MOCK_404). */
  { m: 'GET', p: /^\/api\/v1\/users\/me\/follow-requests\/count$/, fn: () => ({ count: 0 }) },
  { m: 'GET', p: /^\/api\/v1\/users\/me\/follow-requests(\/sent)?$/, fn: () => ({ items: [], nextCursor: null }) },
  { m: 'GET', p: /^\/api\/v1\/chat\/live-locations\/active$/, fn: () => [] },
  { m: 'GET', p: /^\/api\/v1\/chat\/drafts$/, fn: () => [] },
  { m: 'GET', p: /^\/api\/v1\/chat\/scheduled$/, fn: () => [] },
  { m: 'GET', p: /^\/api\/v1\/me\/collections$/, fn: () => [] },
  { m: 'GET', p: /^\/api\/v1\/settings\/privacy\/account$/,
    fn: (db) => (db._acctPrivacy ||= { accountPrivacy: 'PUBLIC', autoApproveOnPublic: true, pendingRequests: 0 }) },
  { m: 'PUT', p: /^\/api\/v1\/settings\/privacy\/account$/,
    fn: (db, { body }) => Object.assign(db._acctPrivacy ||= { accountPrivacy: 'PUBLIC', autoApproveOnPublic: true, pendingRequests: 0 }, body || {}) },
  { m: 'GET', p: /^\/api\/v1\/reels\/settings$/, fn: (db) => (db._reelDefaults ||= { allowDownload: false, allowRemix: false }) },
  { m: 'PUT', p: /^\/api\/v1\/reels\/settings$/, fn: (db, { body }) => Object.assign(db._reelDefaults ||= { allowDownload: false, allowRemix: false }, body || {}) },
  { m: 'GET', p: /^\/api\/v1\/me\/privacy\/activity-sharing$/,
    fn: (db) => (db._actShare ||= { shareActivityWith: 'FOLLOWERS', shareLikes: true, shareComments: true, shareShares: true }) },
  { m: 'PUT', p: /^\/api\/v1\/me\/privacy\/activity-sharing$/,
    fn: (db, { body }) => Object.assign(db._actShare ||= { shareActivityWith: 'FOLLOWERS', shareLikes: true, shareComments: true, shareShares: true }, body || {}) },
  { m: 'GET', p: /^\/api\/v1\/feed\/mute-friend-activity$/, fn: () => [] },
  { m: 'GET', p: /^\/api\/v1\/search\/settings$/,
    fn: (db) => (db._searchSettings ||= { historyEnabled: true, personalizationEnabled: true, hiddenFromSearch: false }) },
  { m: 'PUT', p: /^\/api\/v1\/search\/settings$/,
    fn: (db, { body }) => Object.assign(db._searchSettings ||= { historyEnabled: true, personalizationEnabled: true, hiddenFromSearch: false }, body || {}) },
  { m: 'GET', p: /^\/api\/v1\/search\/history$/, fn: () => [] },
  { m: 'DELETE', p: /^\/api\/v1\/search\/history$/, fn: () => NO_CONTENT },
  { m: 'GET', p: /^\/api\/v1\/media\/videos\/limits$/,
    fn: () => ({ enforced: true, maxBytes: 31457280, maxDisplay: '30 MB', maxDurationSeconds: 300, pipelineMode: 'OFF' }) },
]
