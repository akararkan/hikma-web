/* The one-time card for signed-in people (docs/guest/BRIEF.md 5.2): "People who aren't signed in can now see your public profile and
   posts. Change this in Settings." Shown once; "Open settings" and "Got it" both close it for good (POST /me/guest-notice/ack).

   The server decides `needed` (GET /me/onboarding → guestNotice.needed). The answer is fed here by useOnboardingResume, the one
   request RequireAuth already makes, so there is no second request on a normal load. The decision is the pure noticeVisible():
   only an exact `true` shows the card; anything else (false, missing, an old server, a failed call) shows nothing.

   PRIVACY. Nothing here logs. The only thing remembered is one boolean in sessionStorage: "the server said no card is needed (or
   it was closed) this session", so a reload does not ask again. */
import { isOnboardStep } from '../onboardFlow.js'
import { isOnboardingPath, isIdentityPath } from '../signupFlow.js'

/** Should the card be on screen right now? Pure. */
export function noticeVisible({ needed, step, pathname, acked = false, hiddenPath = false }) {
  if (needed !== true || acked) return false
  if (isOnboardStep(step)) return false                     // the sign-up steps come first
  const path = pathname || ''
  if (/^\/signup(\/|$)/u.test(path) || isOnboardingPath(path) || isIdentityPath(path)) return false   // never on top of the sign-up flow
  if (hiddenPath) return false
  return true
}

/** Pages where a card in the flow would be in the way (full-screen viewers). */
export const noticeHiddenPath = (pathname) => /^\/(stories|reels)(\/|$)/u.test(pathname || '')

/* ---------- one small store the shell subscribes to ---------- */
const KEY = 'nibras:guest-notice:settled'
const session = () => { try { return globalThis.sessionStorage ?? null } catch { return null } }
export const isNoticeSettled = () => { try { return session()?.getItem(KEY) === '1' } catch { return false } }
const settle = () => { try { session()?.setItem(KEY, '1') } catch { /* private mode: at worst one extra check */ } }

let state = { needed: undefined, step: undefined, acked: false }
let asked = false
const listeners = new Set()
const emit = () => { for (const l of [...listeners]) l() }

export const getNotice = () => state
/** One question per page load: the answer (or its failure) is not asked for again until the next load or the next person. */
export const noticeAsked = () => asked
export const markNoticeAsked = () => { asked = true }
export function subscribeNotice(fn) { listeners.add(fn); return () => { listeners.delete(fn) } }

/** Feed the GET /me/onboarding answer. Only an exact `needed: true` turns the card on. */
export function feedNotice(res) {
  const needed = res?.guestNotice?.needed
  state = { ...state, needed, step: res?.step ?? null }
  if (needed !== true) settle()
  emit()
}

/** Close the card for good (called after "Got it" and after "Open settings"). The ack itself is the caller's: it must not block closing. */
export function closeNotice() {
  state = { ...state, acked: true }
  settle()
  emit()
}

/** Back to the start: another person signs in on this page, or a test begins. */
export function resetNotice() {
  state = { needed: undefined, step: undefined, acked: false }
  asked = false
  try { session()?.removeItem(KEY) } catch { /* ignore */ }
  emit()
}
