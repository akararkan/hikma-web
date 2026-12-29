/* =========================================================
   Batch follow states for a list of people (GET /users/follow-states, docs/privacy/PRIVATE_ACCOUNTS.md §4.2):
   one request per ≤100 ids instead of one social-status read per row. Resolves { states: {id: state}, priv: Set }.
   An older server without the endpoint leaves both empty, and each row's FollowButton reads its own status.
   ========================================================= */
import React from 'react'
import { api } from '../api/index.js'
import { batches } from '../lib/followState.js'

export function useFollowStates(ids, enabled = true) {
  const key = (ids || []).filter(Boolean).map(String).sort().join(',')
  const [res, setRes] = React.useState({ key: '', states: {}, priv: new Set() })
  React.useEffect(() => {
    if (!enabled || !key) return undefined
    let alive = true
    Promise.all(batches(key.split(',')).map(b => api.users.followStates(b).catch(() => null)))
      .then(parts => {
        if (!alive) return
        const states = {}
        const priv = new Set()
        for (const p of parts) {
          if (!p) continue
          Object.assign(states, p.states || {})
          for (const id of p.private || []) priv.add(String(id))
        }
        setRes({ key, states, priv })
      })
    return () => { alive = false }
  }, [key, enabled])
  return res.key === key ? res : { key, states: {}, priv: new Set() }
}
