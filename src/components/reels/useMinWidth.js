/* True from `px` wide (600 = the shell's `sm`, 900 = `md`). Reels uses it to pick a side panel or a bottom drawer. */
import React from 'react'

export function useMinWidth(px) {
  const query = `(min-width: ${px / 16}rem)`
  const [on, setOn] = React.useState(() => typeof window === 'undefined' || window.matchMedia(query).matches)
  React.useEffect(() => {
    const mq = window.matchMedia(query)
    const sync = () => setOn(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [query])
  return on
}
