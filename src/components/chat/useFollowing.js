/* The people I follow, as a Set of ids (first 500) — used only to decide whether media from a sender should be blurred
   ("Blur media from people I don't follow"). Loaded lazily, once, shared by every bubble. `null` until it is known: the
   caller must NOT blur while it is null (a flash of blur on every thread open would be worse than the privacy gain). */
import React from 'react'
import { api } from '../../api/index.js'

let ids = null
let loading = null
const listeners = new Set()
const PAGE = 100
const MAX_PAGES = 5

async function load(myId) {
  const out = new Set()
  for (let p = 0; p < MAX_PAGES; p++) {
    const r = await api.users.following(myId, { page: p, size: PAGE })
    for (const u of r.items || []) if (u?.id) out.add(String(u.id))
    if (!r.hasMore) break
  }
  return out
}

export function useFollowing(myId) {
  const [set, setSet] = React.useState(ids)
  React.useEffect(() => {
    if (!myId) return undefined
    const on = () => setSet(ids)
    listeners.add(on)
    if (!ids && !loading) {
      loading = load(myId).then(s => { ids = s; listeners.forEach(fn => fn()) }).catch(() => { /* stay unknown: never blur on a failure */ }).finally(() => { loading = null })
    } else if (ids) setSet(ids)
    return () => listeners.delete(on)
  }, [myId])
  return set
}

/** Forget the cache (sign-out / account switch). */
export function resetFollowing() { ids = null }
