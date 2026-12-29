/* Resume after a login or a reload: ask the server where this account's onboarding stands (GET /me/onboarding) and, if a step is
   waiting, open that page — ONCE per browser session, never twice. People whose step is null (done, or an account from before
   these steps existed) are never bothered, and a failed answer is ignored (nothing is lost, nobody is trapped).
   The same answer carries `guestNotice.needed` (the one-time guest card, BRIEF 5.2): it is handed to lib/guest/guestNotice.js. On a reload in
   a session whose resume was already decided, the question is asked again only while the notice is still unsettled.
   The decision itself is the pure resumeTarget() in lib/onboardFlow.js. Used by RequireAuth. */
import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api } from '@/api/index.js'
import { isResumeChecked, markResumeChecked, resumeTarget } from '@/lib/onboardFlow'
import { feedNotice, isNoticeSettled, markNoticeAsked, noticeAsked } from '@/lib/guest/guestNotice'

/* One request at a time: React's dev double-mount (and two guards mounting together) share this answer. */
let inflight = null

export function useOnboardingResume(active) {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const where = React.useRef(pathname)
  React.useEffect(() => { where.current = pathname }, [pathname])

  React.useEffect(() => {
    const resumeDone = isResumeChecked()
    if (!active || (resumeDone && (isNoticeSettled() || noticeAsked()))) return undefined
    markNoticeAsked()
    let alive = true
    inflight ??= api.onboarding.step().finally(() => { inflight = null })
    inflight.then(res => {
      feedNotice(res)
      if (resumeDone) return
      markResumeChecked()
      if (!alive) return
      const to = resumeTarget({ step: res?.step, pathname: where.current, checked: false })
      if (to) navigate(to, { replace: true })
    }).catch(() => { /* the question failed: carry on; the next session asks again */ })
    return () => { alive = false }
  }, [active, navigate])
}
