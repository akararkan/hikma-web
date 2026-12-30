/* =========================================================
   One tab's list: cursor pages of 30, the first page again when the filter changes, "Load more", a quiet refresh after a
   partial bulk result, and the row maths for rows that leave (a delete) and come back (Undo / a failure).
   A request that answers after a newer one started is dropped (no stale page ever overwrites a newer list).
   The list never logs. `hidden()` is the set of row keys a pending comment delete has already taken off the screen: a reload
   inside the Undo window does not bring them back.
   ========================================================= */
import React from 'react'
import { api } from '../../api/index.js'
import { PAGE_SIZE, isInvalidCursor } from '../../api/activityManage.js'
import { isOffline } from '../../api/errors.js'
import { queryFor } from './filters.js'
import { mergePage, removeKeys, insertRows } from './list.js'

const blank = { items: [], cursor: null, status: 'loading', more: 'idle', offline: false }

export function useManageList(tab, filters, { filterId, hidden } = {}) {
  const [state, setState] = React.useState(blank)
  const seq = React.useRef(0)
  const stateRef = React.useRef(state)
  React.useEffect(() => { stateRef.current = state })
  const filtersRef = React.useRef(filters)
  React.useEffect(() => { filtersRef.current = filters })
  const hiddenRef = React.useRef(hidden)
  React.useEffect(() => { hiddenRef.current = hidden })

  const visible = (rows) => {
    const h = hiddenRef.current?.()
    return h && h.size ? rows.filter(r => !h.has(r.key)) : rows
  }
  const fetchPage = (cursor) => api.activityManage.list(tab, { ...queryFor(tab, filtersRef.current), cursor, limit: PAGE_SIZE })

  /** `quiet`: keep what is shown and swap it when the answer arrives (a refresh after a partial result). */
  const load = React.useCallback(async ({ quiet = false } = {}) => {
    const my = ++seq.current
    if (!quiet) setState({ ...blank })
    try {
      const page = await fetchPage(undefined)
      if (my !== seq.current) return
      setState({ items: visible(page.items), cursor: page.nextCursor, status: 'ok', more: 'idle', offline: false })
    } catch (e) {
      if (my !== seq.current) return
      if (quiet) return
      setState({ ...blank, status: 'error', offline: isOffline(e) })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  React.useEffect(() => { load() }, [load, filterId])

  const loadMore = React.useCallback(async () => {
    const cur = stateRef.current
    if (cur.status !== 'ok' || !cur.cursor || cur.more === 'loading') return
    const my = seq.current
    setState(s => ({ ...s, more: 'loading' }))
    try {
      const page = await fetchPage(cur.cursor)
      if (my !== seq.current) return
      setState(s => ({ ...s, items: mergePage(s.items, visible(page.items)), cursor: page.nextCursor, more: 'idle' }))
    } catch (e) {
      if (my !== seq.current) return
      if (isInvalidCursor(e)) { load(); return }                      // the cursor no longer fits: start again, never show a broken list
      setState(s => ({ ...s, more: 'error', offline: isOffline(e) }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, load])

  const removeRows = React.useCallback((keys) => setState(s => ({ ...s, items: removeKeys(s.items, keys) })), [])
  const restoreRows = React.useCallback((rows) => setState(s => ({ ...s, items: insertRows(s.items, rows, filtersRef.current?.sort === 'asc' ? 'asc' : 'desc', { complete: !s.cursor }) })), [])
  const replaceRow = React.useCallback((key, patch) => setState(s => ({ ...s, items: s.items.map(x => (x.key === key ? { ...x, ...patch } : x)) })), [])
  const refresh = React.useCallback(() => load({ quiet: true }), [load])
  /** Functional setter of the rows, for the post-change bus (useListSync). */
  const setItems = React.useCallback((fn) => setState(s => { const next = fn(s.items); return next === s.items ? s : { ...s, items: next } }), [])

  return { ...state, load, loadMore, refresh, removeRows, restoreRows, replaceRow, setItems }
}
