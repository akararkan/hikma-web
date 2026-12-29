/* One hook for every public list a visitor reads (popular posts, a profile's posts, a tag, popular people, comments).
     const list = usePublicList((cursor) => api.guest.posts({ cursor }), [deps])
   → { items, next, state, error, more, retry, loadMore }
   state: 'loading' | 'ready' | 'unavailable' (the ONE not-available answer) | 'offline' | 'wait' (429, error.retryAfterSeconds) | 'error'.
   The first page loads when `deps` change; a late answer for an old request never lands. Never logs. */
import React from 'react'
import { isNotAvailable, isOfflineError, isRateLimitedError } from '../../api/publicApi.js'

export const stateOfError = (e) => (isNotAvailable(e) ? 'unavailable' : isOfflineError(e) ? 'offline' : isRateLimitedError(e) ? 'wait' : 'error')

export function usePublicList(fetchPage, deps, { enabled = true } = {}) {
  const [s, setS] = React.useState({ items: [], next: null, state: 'loading', error: null, more: false })
  const ask = React.useRef(0)
  const fetchRef = React.useRef(fetchPage)
  React.useEffect(() => { fetchRef.current = fetchPage })
  const [nonce, setNonce] = React.useState(0)

  React.useEffect(() => {
    if (!enabled) return undefined
    const id = ++ask.current
    setS({ items: [], next: null, state: 'loading', error: null, more: false })
    fetchRef.current(null)
      .then(page => { if (id === ask.current) setS({ items: page.items, next: page.next, state: 'ready', error: null, more: false }) })
      .catch(e => { if (id === ask.current) setS({ items: [], next: null, state: stateOfError(e), error: e, more: false }) })
    const counter = ask
    return () => { counter.current++ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, nonce, ...deps])

  const loadMore = React.useCallback(() => {
    setS(cur => {
      if (!cur.next || cur.more || cur.state !== 'ready') return cur
      const id = ++ask.current
      fetchRef.current(cur.next)
        .then(page => { if (id === ask.current) setS(c => ({ ...c, items: dedupe([...c.items, ...page.items]), next: page.next, more: false })) })
        .catch(e => { if (id === ask.current) setS(c => ({ ...c, more: false, error: e, state: stateOfError(e) === 'wait' ? 'wait' : c.state })) })
      return { ...cur, more: true }
    })
  }, [])
  const retry = React.useCallback(() => setNonce(n => n + 1), [])
  return { ...s, loadMore, retry }
}

const dedupe = (rows) => { const seen = new Set(); return rows.filter(r => (seen.has(r.id) ? false : (seen.add(r.id), true))) }
