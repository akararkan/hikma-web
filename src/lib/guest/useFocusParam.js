/* After sign-up or login the held action is replayed by OPENING the same screen with ?focus=<what> (lib/guest/replay.js): the screen opens
   its comment box, share sheet, report dialog or message thread once, and the query key is removed so a reload does not do it again.
   `handlers` = { comment: fn, share: fn, ... }; an unknown value, or one this screen has no handler for, does nothing. */
import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export const FOCUS_VALUES = ['comment', 'reply', 'message', 'cart', 'buy', 'report', 'share', 'story']

/** The focus value in a query string, only if it is one the rules know; else null. */
export function focusOf(search) {
  try {
    const v = new URLSearchParams(search).get('focus')
    return FOCUS_VALUES.includes(v) ? v : null
  } catch { return null }
}

/** @param {Record<string, () => void>} handlers  @param {boolean} ready  hold until the screen has what it needs (the post, the profile) */
export function useFocusParam(handlers, ready = true) {
  const loc = useLocation()
  const navigate = useNavigate()
  const latest = React.useRef(handlers)
  React.useEffect(() => { latest.current = handlers })
  const done = React.useRef('')
  React.useEffect(() => {
    const want = focusOf(loc.search)
    if (!want || !ready || done.current === want + loc.key) return
    const fn = latest.current[want]
    done.current = want + loc.key
    const next = new URLSearchParams(loc.search)
    next.delete('focus')
    const q = next.toString()
    navigate(`${loc.pathname}${q ? `?${q}` : ''}`, { replace: true, state: loc.state })
    if (typeof fn === 'function') setTimeout(fn, 250)      // after the replace, so the screen is steady when the sheet opens
  }, [loc.search, loc.key, loc.pathname, loc.state, ready, navigate])
}
