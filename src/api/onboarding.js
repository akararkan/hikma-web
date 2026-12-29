/* =========================================================
   Personalise + contacts API — the signed-in half of the phone sign-up (backend docs/signup/API.md, "Signed in").
   Interests, the next onboarding step, who can find me by phone number, the one-number lookup and the starter follow list.

   The web has no address book, so nothing here ever uploads one: there is no match / edges call in this file on purpose.
   `lookup` sends ONE number (E.164) and the server answers a sentence plus 0 or 1 account card.

   NEVER log from here: the lookup body holds a phone number. Errors go through src/lib/onboardFlow.js (onboardErrorInfo).
   ========================================================= */
import { http } from './http.js'

export const onboarding = {
  /** GET /interests/topics → [{ id, sortOrder }] (labels live in the apps: src/lib/onboardStrings.js). */
  topics: (opts) => http.get('/api/v1/interests/topics', opts),
  /** GET /me/interests → { more: [id], less: [id] }. */
  interests: (opts) => http.get('/api/v1/me/interests', opts),
  /** PUT /me/interests → { saved, removed }. 3–10 more, ≤ 10 less, no overlap. Empty more AND less clears the choice. */
  saveInterests: ({ more, less }) => http.put('/api/v1/me/interests', { more: more || [], less: less || [] }),

  /** GET /me/onboarding → { step, guestNotice: { needed } } — the next step to show, or null (done, or signed up before these steps existed);
   *  `guestNotice.needed` says whether to show the one-time card about guest visibility (BRIEF 5.2). */
  step: (opts) => http.get('/api/v1/me/onboarding', opts),
  /** PUT /me/onboarding { step } — an onboarding step id or 'done'. */
  setStep: (step) => http.put('/api/v1/me/onboarding', { step }),

  /** GET /me/contacts/status → { syncEnabled, notifyJoined, discoverableBy, syncedAt, ageGroup, canSync }. */
  contactsStatus: (opts) => http.get('/api/v1/me/contacts/status', opts),
  /** PUT /me/contacts/consent — all three fields every time. discoverableBy: everyone | mutual | nobody. Minors: nobody only. */
  contactsConsent: ({ syncEnabled, notifyJoined, discoverableBy }) =>
    http.put('/api/v1/me/contacts/consent', { syncEnabled: !!syncEnabled, notifyJoined: !!notifyJoined, discoverableBy }),
  /** POST /me/contacts/lookup → { message, results: [card] } (0 or 1). 20 a day. `phone` is E.164, `region` ISO2. */
  lookup: ({ phone, region }) => http.post('/api/v1/me/contacts/lookup', { phone, region }),
  /** DELETE /me/contacts → { edgesDeleted } — "Disconnect and delete". */
  deleteContacts: () => http.del('/api/v1/me/contacts'),

  /** GET /me/starter-follows → [{ userId, source: contact | interest | popular, topic?, card }] (≤ 30). */
  starterFollows: (opts) => http.get('/api/v1/me/starter-follows', opts),
}
