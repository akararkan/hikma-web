/* =========================================================
   LayoutVideo — a video cell of MediaLayoutView (create-flow brief §6.4).

   · muted autoplay when the cell is mostly visible (IntersectionObserver ≥ 60 %), ONE video at a time
     (lib/videoCoordinator.js), never when the reader asked for reduced motion or turned on Data Saver — then the poster
     shows with a play button;
   · a clear sound toggle (muted by default, remembered per session), a play/pause button, a duration badge and a thin
     progress line;
   · tap = pause / play — except a tall portrait video, where tap opens the full viewer (spec §6.4) and the play/pause
     button stays;
   · HLS or MP4 through the shared PlayableVideo (hls.js / native), `fit` decides contain (whole video, bars) or cover.
   ========================================================= */
import React from 'react'
import { PlayableVideo } from '../PlayableVideo.jsx'
import { Icon } from '../ui.jsx'
import { claimPlayback, releasePlayback } from '../../lib/videoCoordinator.js'
import { autoplayAllowed, formatDuration, reelEligible } from '../../lib/mediaPrefs.js'
import { ml } from '../../lib/mediaLayoutStrings.js'

let sessionMuted = true   // the reader's last choice this session — unmuting one video unmutes the next

export default function LayoutVideo({ media, fit = 'contain', active = true, expandOnTap = false, onOpen, onShareAsReel }) {
  const id = React.useId()
  const wrapRef = React.useRef(null)
  const vref = React.useRef(null)
  const [visible, setVisible] = React.useState(false)
  const [playing, setPlaying] = React.useState(false)
  const [muted, setMuted] = React.useState(sessionMuted)
  const [progress, setProgress] = React.useState(0)
  const [failed, setFailed] = React.useState(false)
  const [tries, setTries] = React.useState(0)
  const seconds = media.durationMs ? media.durationMs / 1000 : 0
  const [dur, setDur] = React.useState(seconds)

  React.useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver(([e]) => setVisible(e.intersectionRatio >= 0.6), { threshold: [0, 0.6, 1] })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const want = visible && active && autoplayAllowed()
  React.useEffect(() => {
    const v = vref.current
    if (!v) return undefined
    if (want) {
      claimPlayback(id, () => v.pause())
      v.play?.().catch(() => { /* autoplay refused → the play button is there */ })
    } else {
      v.pause?.()
      releasePlayback(id)
    }
    return undefined
  }, [want, id, tries])
  React.useEffect(() => () => releasePlayback(id), [id])

  const toggle = (e) => {
    e?.stopPropagation?.()
    const v = vref.current
    if (!v) return
    if (v.paused) { claimPlayback(id, () => v.pause()); v.play?.().catch(() => {}) } else v.pause()
  }
  const toggleMute = (e) => {
    e.stopPropagation()
    sessionMuted = !muted
    setMuted(sessionMuted)
  }
  const onFrameClick = (e) => {
    if (expandOnTap && onOpen) { onOpen(e.currentTarget.getBoundingClientRect()); return }
    toggle(e)
  }
  const tall = reelEligible(media)

  if (failed) {
    return (
      <button type="button" className="ml-retry" onClick={() => { setFailed(false); setTries(n => n + 1) }}>
        <Icon name="refresh"/><span>{ml('imageFailed')}</span>
      </button>
    )
  }

  return (
    <div ref={wrapRef} className="ml-video" onClick={onFrameClick}>
      <PlayableVideo
        key={tries}
        src={media.url}
        poster={media.poster}
        controls={false}
        muted={muted}
        loop
        autoPlay={false}
        preload="metadata"
        fit={fit}
        videoRef={vref}
        captionsFor={media.assetId || null}
        style={{ borderRadius: 0 }}
        onError={() => setFailed(true)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onLoadedData={() => { const d = vref.current?.duration; if (d && Number.isFinite(d)) setDur(d) }}
        onTimeUpdate={() => { const v = vref.current; if (v?.duration) setProgress(v.currentTime / v.duration) }}
      />
      {!playing && <span className="ml-vplay" aria-hidden="true"><Icon name="play"/></span>}
      <div className="ml-vctl">
        <button type="button" className="ml-vbtn" onClick={toggle} aria-label={playing ? ml('pause') : ml('play')} aria-pressed={playing}>
          <Icon name={playing ? 'pause' : 'play'}/>
        </button>
        <button type="button" className="ml-vbtn" onClick={toggleMute} aria-label={muted ? ml('unmute') : ml('mute')} aria-pressed={!muted}>
          <Icon name={muted ? 'mute' : 'volume'}/>
        </button>
      </div>
      {dur > 0 && <span className="ml-vdur" aria-label={ml('duration', { time: formatDuration(dur * 1000) })}>{formatDuration(dur * 1000)}</span>}
      <div className="ml-vprog" role="progressbar" aria-label={ml('videoProgress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
        <i style={{ transform: `scaleX(${progress})` }}/>
      </div>
      {tall && onShareAsReel && (
        <div className="ml-vreel" onClick={e => e.stopPropagation()}>
          <span>{ml('tallVideo')}</span>
          <button type="button" onClick={onShareAsReel}>{ml('shareAsReel')}</button>
        </div>
      )}
      {media.processing && <span className="pm-proc" role="status">{ml('processing')}</span>}
    </div>
  )
}
