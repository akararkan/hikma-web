import React from 'react'
import * as live from './liveShare.js'

/** The active shares of this tab (reactive). */
export function useLiveShares() {
  return React.useSyncExternalStore(live.subscribe, live.getSnapshot, live.getSnapshot)
}
