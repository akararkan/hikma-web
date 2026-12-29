/* useImageViewer — split from ImageLightbox.jsx so that file exports only components (fast refresh). */
import React from 'react'
import { ImageLightbox } from './ImageLightbox.jsx'

export function useImageViewer() {
  const [shot, setShot] = React.useState(null)   // { src, caption } | null

  const open = React.useCallback((src, caption) => { if (src) setShot({ src, caption }) }, [])
  const close = React.useCallback(() => setShot(null), [])

  const openable = React.useCallback((src, opts = {}) => {
    const { caption, label = 'View photo', className = '' } = opts
    if (!src) return className ? { className } : {}
    const fire = (e) => { e.stopPropagation(); open(src, caption) }
    return {
      className: (className + ' img-openable').trim(),
      role: 'button',
      tabIndex: 0,
      'aria-label': label,
      title: label,
      onClick: fire,
      onKeyDown: (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fire(e) }
      },
    }
  }, [open])

  const viewer = shot ? <ImageLightbox src={shot.src} caption={shot.caption} onClose={close}/> : null
  return { open, close, openable, viewer }
}
