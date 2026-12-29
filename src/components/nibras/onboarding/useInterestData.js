/* Loads the topic catalog (GET /interests/topics, limited to the topics this build has a label for) and the person's current
   choice (GET /me/interests). A choice that cannot be read is treated as empty; a catalog that cannot be read is an error with Retry. */
import React from 'react'
import { api } from '@/api/index.js'
import { visibleTopics } from '@/lib/onboardFlow'

/** → { status: 'loading' | 'ready' | 'error', topics, saved, retry } */
export function useInterestData() {
  const [state, setState] = React.useState({ status: 'loading' })
  const [tick, setTick] = React.useState(0)
  React.useEffect(() => {
    let alive = true
    setState({ status: 'loading' })
    Promise.all([api.onboarding.topics(), api.onboarding.interests().catch(() => null)]).then(([topicRows, mine]) => {
      if (!alive) return
      const topics = visibleTopics(topicRows)
      const known = new Set(topics)
      const keep = (xs) => (Array.isArray(xs) ? xs.filter(x => known.has(x)) : [])
      setState({ status: 'ready', topics, saved: { more: keep(mine?.more), less: keep(mine?.less) } })
    }).catch(() => { if (alive) setState({ status: 'error' }) })
    return () => { alive = false }
  }, [tick])
  return { ...state, retry: () => setTick(n => n + 1) }
}
