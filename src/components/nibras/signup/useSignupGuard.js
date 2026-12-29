/* Guard + resume for steps 3-6. Reads the session id from sessionStorage, asks the server where this sign-up is
   (GET /signup/session/{id}) and answers one of:
     { status: 'loading' }                       — asking
     { status: 'ready', session }                — this person may be on this step; `session` has first, last, username, resumeStep
     { status: 'error', error, retry }           — the server could not be reached; offer Retry (nothing is lost)
   and navigates away itself when the person must not be here: no session or an expired one → the phone step, a step that is
   not reachable yet → the step they are on. The server stays the authority: a refresh of any step page lands back here. */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { signup } from '@/api/signup.js'
import { clearSessionId, errorInfo, getSessionId, guardStep, ROUTES } from '@/lib/signupFlow'

export function useSignupGuard(stepId) {
  const navigate = useNavigate()
  const [state, setState] = React.useState({ status: 'loading' })
  const [tick, setTick] = React.useState(0)

  React.useEffect(() => {
    const id = getSessionId()
    if (!id) { navigate(ROUTES.phone, { replace: true }); return undefined }
    let alive = true
    setState({ status: 'loading' })
    signup.session(id).then(session => {
      if (!alive) return
      const g = guardStep(session?.resumeStep, stepId)
      if (!g.ok) { navigate(g.to, { replace: true }); return }
      setState({ status: 'ready', session: session || {}, sessionId: id })
    }).catch(err => {
      if (!alive) return
      const info = errorInfo(err)
      if (info.kind === 'expired' || info.kind === 'blocked') {
        clearSessionId()
        navigate(ROUTES.phone, { replace: true, state: { notice: 'expired' } })
        return
      }
      setState({ status: 'error', error: info, retry: () => setTick(n => n + 1) })
    })
    return () => { alive = false }
  }, [stepId, navigate, tick])

  return state
}
