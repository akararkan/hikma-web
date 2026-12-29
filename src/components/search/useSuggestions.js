/* Suggestion data + pick handling shared by the Search page box and the top-bar typeahead. */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../../api/index.js'
import { tagHref } from '../../lib/searchText.js'

export const DEBOUNCE_MS = 150

/**
 * Suggestions for `q` while `enabled`. Returns { items, busy, error }. Debounced and abortable.
 * An empty `q` is valid (recent searches).
 */
export function useSuggestions(q, enabled, { types, limit = 8 } = {}) {
  const [state, setState] = React.useState({ items: [], busy: false, error: false })
  React.useEffect(() => {
    if (!enabled) { setState(s => (s.items.length || s.busy ? { items: [], busy: false, error: false } : s)); return undefined }
    const ctl = new AbortController()
    setState(s => ({ ...s, busy: true }))
    const timer = setTimeout(async () => {
      try {
        const res = await api.searchV2.suggest(q, { types, limit, signal: ctl.signal })
        if (!ctl.signal.aborted) setState({ items: res?.suggestions || [], busy: false, error: false })
      } catch (e) {
        if (e?.name === 'AbortError' || ctl.signal.aborted) return
        setState({ items: [], busy: false, error: true })
      }
    }, q ? DEBOUNCE_MS : 0)
    return () => { clearTimeout(timer); ctl.abort() }
  }, [q, enabled, limit, types])
  return state
}

/** Resolve a picked suggestion into an app action. Shared by the page box and the top bar. */
export function useSuggestionActions() {
  const navigate = useNavigate()
  return React.useCallback(async (s, { search }) => {
    if (s.type === 'TAG') return navigate(tagHref(s.key || s.text))
    if (s.type === 'PERSON') {
      try { const u = await api.users.getByUsername(s.key); if (u?.id) return navigate(`/u/${u.id}`) } catch { /* fall through */ }
      return search(`@${s.key}`)
    }
    return search(s.text)                                 // QUERY / RECENT
  }, [navigate])
}

