/* =========================================================
   Voice recorder UI — the mic button (hold / click) and the bar
   that replaces the input row while a recording exists.
   ---------------------------------------------------------
   MicButton gestures (spec §3.1):
     · click           → hands-free (locked) recording
     · hold ≥ 350 ms   → "hold" mode: release sends
     · slide AWAY      → cancel. "Away" is toward the START edge, so it MIRRORS in right-to-left layouts.
     · slide UP        → lock (the bar then shows Pause / Stop / Delete)
   Colours: Oxford blue for live state, red for the recording dot and destructive actions, grey when inactive.
   Never yellow — not even the countdown.
   ========================================================= */
import React from 'react'
import { Icon } from '../ui.jsx'
import { chatText, decodeWaveform, waveformBars, voiceAriaLabel } from '../../lib/chatMedia.js'
import { currentVideoLang } from '../../lib/videoLimit.js'

const HOLD_MS = 350
const CANCEL_PX = 80
const LOCK_PX = 60

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const tx = (k, p) => chatText(k, p, currentVideoLang())

const isRtl = (el) => {
  try { return getComputedStyle(el).direction === 'rtl' } catch { return false }
}

/** The mic button with the hold / slide gestures. `rec` is the useVoiceRecorder() return. */
export function MicButton({ rec }) {
  const g = React.useRef({ down: false, held: false, x0: 0, y0: 0, timer: null, rtl: false, done: false })
  const [slide, setSlide] = React.useState({ dx: 0, dy: 0 })
  const [rtl, setRtl] = React.useState(false)

  const finish = (how) => {
    const s = g.current
    clearTimeout(s.timer)
    s.down = false
    setSlide({ dx: 0, dy: 0 })
    if (!s.held) return
    s.held = false
    if (how === 'send') rec.send()
    else if (how === 'cancel') rec.cancel()
    // 'lock' keeps recording, hands-free
  }

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const s = g.current
    s.down = true; s.held = false; s.done = false
    s.x0 = e.clientX; s.y0 = e.clientY
    s.rtl = isRtl(e.currentTarget)
    setRtl(s.rtl)
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* noop */ }
    s.timer = setTimeout(() => {
      if (!s.down) return
      s.held = true
      rec.begin({ hold: true })
    }, HOLD_MS)
  }

  const onPointerMove = (e) => {
    const s = g.current
    if (!s.down || !s.held) return
    const raw = e.clientX - s.x0
    const dx = s.rtl ? -raw : raw                 // mirrored: "away" is toward the START edge in both directions
    const dy = e.clientY - s.y0
    setSlide({ dx, dy })
    if (-dx > CANCEL_PX) { s.down = false; finish('cancel') }
    else if (-dy > LOCK_PX) { s.down = false; rec.lock(); finish('lock') }
  }

  const onPointerUp = () => {
    const s = g.current
    if (!s.down) return
    clearTimeout(s.timer)
    if (!s.held) {                                // a plain click: hands-free recording
      s.down = false
      rec.begin({ hold: false })
      return
    }
    finish('send')
  }

  return (
    <button
      type="button"
      className="ch-send ch-mic"
      aria-label="Record a voice message"
      title="Voice message — hold to record, or click"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => finish('cancel')}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); rec.begin({ hold: false }) } }}
      style={slide.dx || slide.dy ? { transform: `translate(${slide.dx * (rtl ? -1 : 1)}px, ${Math.min(0, slide.dy)}px)` } : undefined}
    >
      <Icon name="mic"/>
    </button>
  )
}

/** Live level bars. */
function Levels({ levels }) {
  return (
    <span className="vr-levels" aria-hidden="true">
      {levels.map((l, i) => <i key={i} style={{ height: `${Math.round(6 + l * 26)}px` }}/>)}
    </span>
  )
}

/** A static waveform from the sampled peaks (base64) with a play position. */
function Wave({ b64, progress = 0 }) {
  const bars = React.useMemo(() => waveformBars(decodeWaveform(b64), 40), [b64])
  return (
    <span className="vr-wave" aria-hidden="true">
      {bars.map((b, i) => <i key={i} className={i / bars.length <= progress ? 'on' : ''} style={{ height: `${Math.round(6 + b * 22)}px` }}/>)}
    </span>
  )
}

/** The recording / preview / permission strip. Renders nothing while idle. */
export function VoiceRecorderBar({ rec, disabledSend = false }) {
  const { phase } = rec
  if (phase === 'idle') return null

  if (phase === 'unsupported') {
    return (
      <div className="vr vr-note" role="alert">
        <Icon name="mic"/><span>Voice messages are not supported on this device.</span>
        <button type="button" className="vr-btn" onClick={rec.dismiss}>OK</button>
      </div>
    )
  }
  if (phase === 'explain') {
    return (
      <div className="vr vr-note" role="dialog" aria-label="Microphone access">
        <Icon name="mic"/>
        <span>{tx('chat.voice.mic_permission')} Your browser will ask next.</span>
        <button type="button" className="vr-btn" onClick={rec.dismiss}>Not now</button>
        <button type="button" className="vr-btn primary" onClick={() => rec.begin({ hold: false })}>Continue</button>
      </div>
    )
  }
  if (phase === 'denied') {
    return (
      <div className="vr vr-note" role="alert">
        <Icon name="mic"/>
        <span>
          Microphone access is blocked. Allow it from the lock icon in the address bar (Site settings → Microphone),
          then try again.
        </span>
        <button type="button" className="vr-btn" onClick={rec.dismiss}>Close</button>
        <button type="button" className="vr-btn primary" onClick={() => rec.begin({ hold: false })}>Try again</button>
      </div>
    )
  }
  if (phase === 'asking') {
    return <div className="vr vr-note" role="status"><Icon name="mic"/><span>Waiting for microphone access…</span></div>
  }
  if (phase === 'preview') return <Preview rec={rec} disabledSend={disabledSend}/>

  const paused = phase === 'paused'
  const hold = rec.mode === 'hold'
  return (
    <div className={'vr vr-live' + (paused ? ' paused' : '')} role="group" aria-label="Recording a voice message">
      <button type="button" className="vr-btn danger" onClick={rec.cancel} aria-label="Delete recording" title="Delete">
        <Icon name="trash"/>
      </button>
      <span className={'vr-dot' + (paused ? ' still' : '')} aria-hidden="true"/>
      <span className="vr-time" role="timer" aria-live="off">{mmss(rec.secs)}</span>
      {rec.countdown != null && (
        <span className="vr-count" role="status" aria-live="polite">{rec.countdown}s left</span>
      )}
      <Levels levels={rec.levels}/>
      {hold ? (
        <span className="vr-hint">Release to send · slide away to cancel · slide up to lock</span>
      ) : (
        <>
          <button type="button" className="vr-btn" onClick={paused ? rec.resume : rec.pause}
            aria-label={paused ? 'Resume recording' : 'Pause recording'} title={paused ? 'Resume' : 'Pause'}>
            <Icon name={paused ? 'mic' : 'pause'}/>
          </button>
          <button type="button" className="vr-btn" onClick={() => rec.stop({ send: false })}
            aria-label="Stop and preview" title="Stop">
            <Icon name="stop"/>
          </button>
          <button type="button" className="ch-send" onClick={rec.send} aria-label="Send voice message" title="Send" disabled={disabledSend}>
            <Icon name="send"/>
          </button>
        </>
      )}
    </div>
  )
}

function Preview({ rec, disabledSend }) {
  const { result } = rec
  const audio = React.useRef(null)
  const [playing, setPlaying] = React.useState(false)
  const [progress, setProgress] = React.useState(0)
  const [ack, setAck] = React.useState(false)
  const silent = !!result?.silent

  React.useEffect(() => {
    const a = audio.current
    return () => { try { a?.pause() } catch { /* noop */ } }
  }, [])

  const toggle = () => {
    const a = audio.current
    if (!a) return
    if (a.paused) a.play().then(() => setPlaying(true)).catch(() => {})
    else { a.pause(); setPlaying(false) }
  }
  const seek = (e) => {
    const a = audio.current
    if (!a) return
    const rect = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width
    const frac = isRtl(e.currentTarget) ? 1 - x : x
    const dur = (result?.durationMs || 0) / 1000
    if (dur) { a.currentTime = Math.max(0, Math.min(dur, frac * dur)); setProgress(frac) }
  }

  return (
    <div className="vr vr-preview" role="group" aria-label={voiceAriaLabel(result?.durationMs, '')}>
      <button type="button" className="vr-btn danger" onClick={rec.cancel} aria-label="Delete recording" title="Delete"><Icon name="trash"/></button>
      <button type="button" className="vr-btn" onClick={toggle} aria-label={playing ? 'Pause preview' : 'Play preview'}>
        <Icon name={playing ? 'pause' : 'play'}/>
      </button>
      <span className="vr-seek" role="slider" tabIndex={0} aria-label="Seek" aria-valuemin={0} aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)} onClick={seek}
        onKeyDown={(e) => {
          const a = audio.current; if (!a) return
          if (e.key === 'ArrowRight') a.currentTime = Math.min((result.durationMs || 0) / 1000, a.currentTime + 2)
          if (e.key === 'ArrowLeft') a.currentTime = Math.max(0, a.currentTime - 2)
        }}>
        <Wave b64={result?.waveform} progress={progress}/>
      </span>
      <span className="vr-time">{mmss(rec.secs)}</span>
      <audio ref={audio} src={result?.url} preload="metadata"
        onTimeUpdate={(e) => { const d = e.currentTarget.duration; if (d && Number.isFinite(d)) setProgress(e.currentTarget.currentTime / d) }}
        onEnded={() => { setPlaying(false); setProgress(0) }}/>
      <button type="button" className="vr-btn" onClick={rec.rerecord} aria-label="Record again" title="Record again"><Icon name="refresh"/></button>
      {silent && !ack ? (
        <span className="vr-silent" role="alert">
          {tx('chat.voice.no_sound')}
          <button type="button" className="vr-btn" onClick={() => setAck(true)}>Send anyway</button>
        </span>
      ) : (
        <button type="button" className="ch-send" onClick={rec.sendResult} aria-label="Send voice message" title="Send" disabled={disabledSend}>
          <Icon name="send"/>
        </button>
      )}
    </div>
  )
}

export default VoiceRecorderBar
