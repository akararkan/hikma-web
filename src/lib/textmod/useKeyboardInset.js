import React from 'react'

/** Pixels the on-screen keyboard covers at the bottom of the layout viewport (0 when there is none). */
export function useKeyboardInset(active) {
  const [inset, setInset] = React.useState(0)
  React.useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!active || !vv) { setInset(0); return undefined }
    const read = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    read()
    vv.addEventListener('resize', read); vv.addEventListener('scroll', read)
    return () => { vv.removeEventListener('resize', read); vv.removeEventListener('scroll', read) }
  }, [active])
  return inset
}
