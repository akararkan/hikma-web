/* =========================================================
   useCaptionTracks — the private WebVTT tracks of one video, as object URLs for <track>.

   Lazy: nothing is fetched until `enabled` turns true (the first play), so a feed of video cards costs no caption
   requests. Every object URL is revoked on unmount / id change. A failure just means "no captions" — never an error UI.
   ========================================================= */
import React from 'react'
import { api } from '../api/index.js'
import { uiLang } from '../lib/uiLang.js'

export function useCaptionTracks(videoId, enabled) {
  const [tracks, setTracks] = React.useState([])
  React.useEffect(() => {
    if (!videoId || !enabled) return undefined
    let alive = true
    const urls = []
    ;(async () => {
      try {
        const list = await api.media.captions(videoId)
        const out = []
        for (const t of list) {
          const blob = await api.media.captionTrackBlob(videoId, t.language).catch(() => null)
          if (!alive) return
          if (!blob) continue
          const url = URL.createObjectURL(blob)
          urls.push(url)
          out.push({ ...t, url })
        }
        if (alive) setTracks(out)
      } catch { /* no captions */ }
    })()
    return () => {
      alive = false
      urls.forEach(u => URL.revokeObjectURL(u))
      setTracks([])
    }
  }, [videoId, enabled])
  return tracks
}

/** The track to show by default: the reader's UI language when one exists (never forced otherwise). */
export function defaultTrackLang(tracks) {
  const lang = uiLang()
  return tracks.some(t => t.language === lang) ? lang : null
}
