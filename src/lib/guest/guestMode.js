/* =========================================================
   The kill switch (docs/guest/BRIEF.md 4.1, AC23). `guestMode` comes from the existing public GET /api/v1/app/config.
   Absent, false, slow (1.5 s) or unreachable → false → today's behaviour: RequireAuth sends a visitor to /login.
   The answer is cached for the page's life. Credential-free (no token, no cookie); never logs.
   ========================================================= */
import React from 'react'
import { API_BASE } from '../../api/config.js'

export const GUEST_MODE_TIMEOUT_MS = 1500

let value = null          // null = not known yet
let inflight = null
const listeners = new Set()
const set = (v) => { value = v; for (const fn of listeners) fn(v) }

/** The cached answer: true | false | null (null while it is still being asked). */
export const guestModeKnown = () => value
export const guestModeOn = () => value === true

/** Ask once. `fetcher` is injectable for tests. Always resolves; never rejects. */
export function loadGuestMode({ fetcher = (url, init) => fetch(url, init), timeoutMs = GUEST_MODE_TIMEOUT_MS } = {}) {
  if (value !== null) return Promise.resolve(value)
  if (inflight) return inflight
  inflight = (async () => {
    let answer = false
    let timer
    try {
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null
      timer = setTimeout(() => ctl?.abort(), timeoutMs)
      const res = await Promise.race([
        fetcher(`${API_BASE || ''}/api/v1/app/config`, { method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit', signal: ctl?.signal }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
      ])
      if (res.ok) { const body = await res.json().catch(() => null); answer = body?.guestMode === true }
    } catch { answer = false } finally { clearTimeout(timer) }
    set(answer)
    inflight = null
    return answer
  })()
  return inflight
}

/** For tests. */
export function resetGuestMode(v = null) { value = v; inflight = null }

/** React: null while asking, then true | false. Starts the request on first use; `enabled = false` (a member, who does not need it) asks nothing. */
export function useGuestMode(enabled = true) {
  const [v, setV] = React.useState(value)
  React.useEffect(() => {
    if (!enabled) return undefined
    listeners.add(setV)
    loadGuestMode()
    setV(value)
    return () => { listeners.delete(setV) }
  }, [enabled])
  return enabled ? v : value
}
