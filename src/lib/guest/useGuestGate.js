/* The hook form of requireAccount (kept apart so requireAccount.js stays free of React and context imports and can be tested in plain Node).
     const { signedIn, requireAccount } = useGuestGate()
     if (!requireAccount('like', { kind: 'post', id })) return
   `signedIn` follows AuthContext, so a component re-renders when a visitor signs in or a token expires. */
import React from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { requireAccount as ask } from './requireAccount.js'

export function useGuestGate() {
  const auth = useAuth()
  const signedIn = !!auth?.signedIn
  const requireAccount = React.useCallback((action, target = null, opts = {}) => ask(action, target, { signedIn, ...opts }), [signedIn])
  return { signedIn, requireAccount }
}
