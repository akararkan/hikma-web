/* Adds <meta name="robots" content="noindex"> while a component is mounted (account-only gate pages answer like any page, but must not be indexed: BRIEF 5.7, E20).
   The server renderer (ssr/) already writes that tag into the HTML; when it is there nothing is added or removed. */
import React from 'react'

export function useNoindex(on = true) {
  React.useEffect(() => {
    if (!on) return undefined
    if (document.head.querySelector('meta[name="robots"][content~="noindex"]')) return undefined
    const m = document.createElement('meta')
    m.setAttribute('name', 'robots'); m.setAttribute('content', 'noindex')
    m.setAttribute('data-guest-noindex', '')
    document.head.appendChild(m)
    return () => { m.remove() }
  }, [on])
}
