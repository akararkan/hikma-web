import React from 'react'
import { holdBusy, registerDraftSaver } from './busy.js'

/** While `on` is true this component counts as busy for the update prompt (sign-in, recording, camera, uploading…). */
export function useBusy(reason, on = true) {
  React.useEffect(() => (on ? holdBusy(reason) : undefined), [reason, on])
}

/** Register a draft saver for as long as the component is mounted; `fn` is read at call time (latest closure). */
export function useDraftSaver(fn) {
  const ref = React.useRef(fn)
  React.useEffect(() => { ref.current = fn })
  React.useEffect(() => registerDraftSaver(() => ref.current?.()), [])
}
