/* Leaving a personalise step: remember where the person is on the server (PUT /me/onboarding), then open the next page.
   The answer to that PUT never blocks and never traps: if it fails the person still moves on (the worst case is that a later
   login offers the step once more). Also marks this session as "resume decided", so the feed is not interrupted afterwards. */
import { api } from '@/api/index.js'
import { markResumeChecked, stepAfter } from '@/lib/onboardFlow'
import { destinationAfterAuth } from '@/lib/guest/afterAuth.js'
import { guestStore } from '@/lib/guest/guestStore.js'

/** → { step, to } of the step that follows `stepId`; the caller navigates to `to`. */
export async function leaveStep(stepId) {
  const next = stepAfter(stepId)
  markResumeChecked()
  if (stepId === 'interests') guestStore.clearWatch()      // what was watched as a visitor has done its job (or was not wanted)
  try { await api.onboarding.setStep(next.step) } catch { /* never trap */ }
  /* The personalise phase ends here: only now does a visitor's held action run (never mid steps 7-11). */
  if (next.step === 'done') return { ...next, to: await destinationAfterAuth(next.to) }
  return next
}

/** "Skip all" (step 7): the whole personalise phase is done. → the page to open (home). */
export async function leaveAll() {
  markResumeChecked()
  guestStore.clearWatch()
  try { await api.onboarding.setStep('done') } catch { /* never trap */ }
  const end = stepAfter('notifications')
  return { ...end, to: await destinationAfterAuth(end.to) }
}
