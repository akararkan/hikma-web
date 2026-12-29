import React from 'react'
import { useNavigate } from 'react-router-dom'
import { usePublisher } from './usePublish.js'
import { flowRoute } from '../lib/create/flow.js'

/** Object URL of a job's first image (from memory, or the blob store after a reload); revoked on change/unmount. */
export function useJobThumb(job) {
  const pub = usePublisher()
  const [url, setUrl] = React.useState(null)
  const first = job.items.find(i => i.mediaKind === 'IMAGE') || null
  const firstId = first?.id
  React.useEffect(() => {
    let alive = true
    let made = null
    setUrl(null)
    if (!pub || !firstId) return undefined
    pub.manager.fileFor(job.id, firstId).then(f => { if (alive && f) { made = URL.createObjectURL(f); setUrl(made) } }).catch(() => {})
    return () => { alive = false; if (made) URL.revokeObjectURL(made) }
  }, [pub, job.id, firstId])
  return url
}

/** One handler for every job action (cancel / pause / resume / retry / remove / view / trim …). */
export function useJobActions() {
  const pub = usePublisher()
  const nav = useNavigate()
  return React.useCallback((action, job) => {
    const m = pub?.manager
    if (!m) return
    switch (action) {
      case 'cancel': m.cancel(job.id); break
      case 'pause': m.pause(job.id); break
      case 'resume': m.resume(job.id); break
      case 'retry': m.retry(job.id); break
      case 'remove': m.remove(job.id); break
      case 'view': nav(job.kind === 'REEL' ? `/reels/${job.targetId}` : job.kind === 'STORY' ? '/' : `/posts/${job.targetId}`); break
      case 'trim': case 'chooseAnother': nav(flowRoute(job.kind === 'STORY' ? 'STORY' : job.kind === 'REEL' ? 'REEL' : 'POST', job.kind === 'REEL' ? 'record' : job.kind === 'STORY' ? 'camera' : 'pick')); m.remove(job.id); break
      default: break
    }
  }, [pub, nav])
}

