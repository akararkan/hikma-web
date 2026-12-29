/* Layout route for /signup/*: public. A signed-in visitor is sent home — except for the few seconds in which this very page
   is creating their account (isCompleting), when the step page itself chooses where to go (goAfterSecure). Steps 7-11 are not in
   IDENTITY_PATHS, so a signed-in person can be on them; a signed-out visitor to one of them is sent to sign in instead. */
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { BootScreen } from '../../components/states.jsx'
import { isCompleting, isIdentityPath, isOnboardingPath } from '@/lib/signupFlow'

export function SignupGate() {
  const { signedIn, ready } = useAuth()
  const loc = useLocation()
  if (!ready) return <BootScreen/>
  if (signedIn && isIdentityPath(loc.pathname) && !isCompleting()) return <Navigate to="/" replace/>
  if (!signedIn && isOnboardingPath(loc.pathname)) return <Navigate to="/login" state={{ from: loc }} replace/>
  return <Outlet/>
}
