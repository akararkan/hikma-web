import React from 'react'
import { useAuth } from '../context/AuthContext.jsx'
import { publisherFor, currentPublisher } from '../lib/publish/service.js'

const EMPTY = []
const noop = () => {}

/** The signed-in account's publisher (job manager + drafts), or null when signed out. */
export function usePublisher() {
  const { user } = useAuth()
  const id = user?.id ?? null
  return React.useMemo(() => (id ? publisherFor(id) : null), [id])
}

/** Live list of the account's publish jobs (newest first). Re-renders on every change (throttled by the manager). */
export function useJobs() {
  const pub = usePublisher()
  const subscribe = React.useCallback((fn) => (pub ? pub.manager.subscribe(fn) : noop), [pub])
  const get = React.useCallback(() => (pub ? pub.manager.getSnapshot() : EMPTY), [pub])
  return React.useSyncExternalStore(subscribe, get, () => EMPTY)
}

/** Draft count for the hub's "Resume draft" row (re-read when the drafts page/flow changes them). */
export function useDraftCount() {
  const pub = usePublisher()
  const [n, setN] = React.useState(() => pub?.drafts.count() ?? 0)
  React.useEffect(() => {
    setN(pub?.drafts.count() ?? 0)
    const on = () => setN(pub?.drafts.count() ?? 0)
    window.addEventListener('ika:drafts-changed', on)
    return () => window.removeEventListener('ika:drafts-changed', on)
  }, [pub])
  return n
}

export { currentPublisher }
