import React from 'react'
import { isHostPaused, subscribeHostPause } from '../lib/sheetHost.js'

/** True while any <AppSheet pauseHost> is open. Hosts that play time-based content freeze on it (see lib/sheetHost.js). */
export function useHostPaused() {
  const [paused, setPaused] = React.useState(isHostPaused)
  React.useEffect(() => {
    setPaused(isHostPaused())
    return subscribeHostPause(setPaused)
  }, [])
  return paused
}
