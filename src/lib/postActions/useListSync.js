import React from 'react'
import { onPostEvents, applyDeleted, applyRestored } from './bus.js'

/**
 * Keep a list of posts in step with the post-change bus: a delete anywhere removes the row at once, an Undo / restore
 * puts it back where it stood. `setList` is a React state setter; `idOf` reads a row's post id.
 * `onGone(id, own)` runs after a deleted event (a Saved list uses it to keep a "no longer available" card instead).
 */
export function useListSync(setList, { idOf = (x) => x?.id, onGone, onUpdated } = {}) {
  const stash = React.useRef(new Map())
  const idRef = React.useRef(idOf)
  const goneRef = React.useRef(onGone)
  const updRef = React.useRef(onUpdated)
  React.useEffect(() => { idRef.current = idOf; goneRef.current = onGone; updRef.current = onUpdated })
  React.useEffect(() => onPostEvents({
    deleted: ({ id, own }) => {
      if (goneRef.current && own === false) { goneRef.current(id); return }
      setList(ps => applyDeleted(ps, id, stash.current, (x) => idRef.current(x)))
    },
    restored: ({ id }) => setList(ps => applyRestored(ps, id, stash.current, (x) => idRef.current(x))),
    updated: (post) => updRef.current?.(post),
  }), [setList])
}
