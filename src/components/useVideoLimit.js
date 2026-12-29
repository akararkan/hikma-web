import React from 'react'
import { api } from '../api/index.js'
import { getVideoMaxBytes } from '../lib/videoLimit.js'

/** The limit the server enforces (the 30 MiB constant until /media/videos/limits answers), asked once per page. */
export function useVideoLimit(useCase = 'post') {
  const [max, setMax] = React.useState(getVideoMaxBytes())
  React.useEffect(() => {
    let alive = true
    Promise.resolve(api.media.ensureVideoLimits(useCase)).then(() => { if (alive) setMax(getVideoMaxBytes()) })
    return () => { alive = false }
  }, [useCase])
  return max
}
