import React from 'react'

/** true once `url` has FAILED to load as an image (never true while it is loading or for an empty url). */
export function useImageDead(url) {
  const [dead, setDead] = React.useState({ url: null, failed: false })
  React.useEffect(() => {
    if (!url) return undefined
    let alive = true
    const img = new Image()
    img.onerror = () => { if (alive) setDead({ url, failed: true }) }
    img.onload = () => { if (alive) setDead({ url, failed: false }) }
    img.src = url
    return () => { alive = false; img.onload = img.onerror = null }
  }, [url])
  return !!url && dead.url === url && dead.failed
}
