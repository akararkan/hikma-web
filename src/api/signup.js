/* =========================================================
   Phone sign-up API — /api/v1/signup/* (backend docs/signup/API.md). Public: no token is needed or sent.
   Steps 1-6 only; interests / contacts / starter follows are signed-in calls and are added with steps 7-11.

   Goes through the one http funnel like every other module, so cookies, the language header, the error envelope
   (ApiError: status, code, details) and the 429 toast behave the same. The server answers the same for a known and an unknown
   number before the code is checked, so nothing here branches on whether an account exists until verify says so.

   NEVER log from here: the phone number, the code, the birth date and the password are in these bodies.
   Errors are mapped to friendly sentences in src/lib/signupFlow.js (errorInfo) + src/lib/signupStrings.js.
   ========================================================= */
import { http } from './http.js'
import { deviceId, cleanCode } from '../lib/signupFlow.js'

const BASE = '/api/v1/signup'
const sid = (id) => encodeURIComponent(String(id))

export const signup = {
  /** Step 1. `phone` as typed or E.164, `region` = ISO2. → { sent: true, resendAfterMs } (identical for known and unknown numbers). */
  sendCode: ({ phone, region }) => http.post(`${BASE}/phone`, { phone, region, device: deviceId() }),

  /** Step 2. → { accountExists: true } | { sessionId, resumeStep: 'name', expiresAt }. */
  verifyCode: ({ phone, region, code }) => http.post(`${BASE}/otp/verify`, { phone, region, code: cleanCode(code), device: deviceId() }),

  /** Resume. → { resumeStep, first, last, username, expiresAt } (no birth date is ever returned). 410 = expired. */
  session: (sessionId) => http.get(`${BASE}/session/${sid(sessionId)}`),

  /** "Wrong number?" / abandon. → null (204). */
  discard: (sessionId) => http.del(`${BASE}/session/${sid(sessionId)}`),

  /** Step 3. → { ok: true, full }. */
  saveName: (sessionId, { first, last }) => http.put(`${BASE}/name`, { sessionId, first, ...(last ? { last } : {}) }),

  /** Step 4. `birthDate` = 'YYYY-MM-DD'. → { ok: true, ageGroup } | { blocked: 'underage' } (session gone). */
  saveBirthday: (sessionId, birthDate) => http.put(`${BASE}/birthday`, { sessionId, birthDate }),

  /** Step 5, while typing. ≤ 7 candidates. → { unavailable: [{ username, why }], suggestions: [≤ 6 free names] }. */
  checkUsername: (sessionId, candidates, opts) => http.post(`${BASE}/check-username`, { sessionId, candidates: candidates.slice(0, 7) }, opts),

  /** Step 5, on Continue. Holds the name for 10 minutes. → { ok: true, username, expiresAt }. */
  saveUsername: (sessionId, username) => http.put(`${BASE}/username`, { sessionId, username }),

  /** Step 6. Creates the account. → the usual AuthResponse (+ cookies) with nextStep and user.onboardingStep.
   *  The caller hands it to useAuth().completeSignup(), which stores the session exactly as sign-in does. */
  complete: (sessionId, { password, locale }) => http.post(`${BASE}/complete`, { sessionId, password, locale }),
}
