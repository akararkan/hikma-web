/* =========================================================
   Pending follow-requests count for the nav badge (docs/privacy/PRIVATE_ACCOUNTS.md §5, `/follow-requests/count`).

   One shared store: the sidebar reads it, and it refreshes when the window regains focus, when the tab becomes
   visible again, and whenever a screen reports a change (approve / decline / approve all / privacy switch) through
   followRequestsChanged(). An older server without the endpoint keeps the count at 0, so the badge never shows.
   ========================================================= */
import React from 'react'
import { api } from '../api/index.js'

let count = 0
let inflight = null
const listeners = new Set()
const emit = () => listeners.forEach(fn => { try { fn(count) } catch { /* a listener's problem */ } })

/** Fetch the count now (deduplicated while a request is in flight). */
export function refreshFollowRequests() {
  if (inflight) return inflight
  inflight = api.users.followRequestsCount()
    .then(r => { const n = Math.max(0, Number(r?.count) || 0); if (n !== count) { count = n; emit() } return count })
    .catch(() => count)
    .finally(() => { inflight = null })
  return inflight
}

/** Call after any action that changes the pending list; optional `delta` updates the badge at once. */
export function followRequestsChanged(delta) {
  if (typeof delta === 'number') { count = Math.max(0, count + delta); emit() }
  refreshFollowRequests()
}

export const followRequestsCount = () => count

let wired = false
function wire() {
  if (wired || typeof window === 'undefined') return
  wired = true
  window.addEventListener('focus', () => refreshFollowRequests())
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshFollowRequests() })
}

/** React: the live count; the first subscriber triggers a load. Pass enabled=false for signed-out readers. */
export function useFollowRequestsCount(enabled = true) {
  const [n, setN] = React.useState(count)
  React.useEffect(() => {
    if (!enabled) return undefined
    wire()
    listeners.add(setN)
    refreshFollowRequests()
    return () => { listeners.delete(setN) }
  }, [enabled])
  return enabled ? n : 0
}
