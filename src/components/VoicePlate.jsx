/* =========================================================
   VoicePlate — the sound-post player, ported 1:1 from the
   mobile app's VoiceTransport plate (nibras-mobile/src/
   components/media/VoiceTransport.tsx), so a voice post looks
   identical on web and on the phone: a dark navy squircle with
   a cerulean play coin, 32 sky waveform bars, a thin playhead
   and a clock (or a mic glyph while the duration is unknown).

   The plate carries its OWN dark ground (#00172F→#0E2440) in
   both light and dark themes — exactly like the mobile tokens,
   which are scheme-invariant for this one surface.

   The waveform is the deterministic synthetic envelope (the
   same hash recipe the phone uses, seeded off the audio URL),
   because feed voice posts carry no uploaded waveform — the
   bars are identical across re-renders AND across clients.

   Progress is a pre-coloured duplicate of the bar row clipped
   by width — the phone's trick — so a 60fps sweep re-renders
   nothing but one clip-path. Seek = tap or drag anywhere on
   the wave; RTL flips the fraction and the clip side.
   ========================================================= */
import React from 'react'

const BAR_COUNT = 32

/** The phone's exact recipe (VoiceTransport.waveformOf): deterministic per
 *  seed, sin³ envelope + hash jitter, every bar ≥ 0.24. */
function waveformOf(seed, count = BAR_COUNT) {
  const s = String(seed || 'voice')
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  const out = []
  for (let i = 0; i < count; i++) {
    const env = Math.sin((i / count) * Math.PI * 3) * 0.5 + 0.5
    const r = Math.abs((Math.sin((i + 1) * (12.9898 + (h % 9))) * 43758.5453) % 1)
    out.push(Math.min(1, 0.24 + env * 0.55 + r * 0.22))
  }
  return out
}

/** seconds → "0:07" / "12:34". */
function fmt(secs) {
  if (!Number.isFinite(secs) || secs < 0) return null
  const s = Math.floor(secs)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const PlayGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.5v13l11-6.5z"/></svg>
)
const PauseGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 5h3.4v14H7zM13.6 5H17v14h-3.6z"/></svg>
)
const MicGlyph = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path fill="currentColor" d="M12 14.5a3 3 0 0 0 3-3v-6a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3zm5.5-3a5.5 5.5 0 0 1-11 0H4.8a7.2 7.2 0 0 0 6.35 7.15V21.5h1.7v-2.85A7.2 7.2 0 0 0 19.2 11.5z"/>
  </svg>
)

export default function VoicePlate({ src, seed, compact = false }) {
  const audioRef = React.useRef(null)
  const waveRef = React.useRef(null)
  const rafRef = React.useRef(null)
  const [playing, setPlaying] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [pos, setPos] = React.useState(0)
  const [dur, setDur] = React.useState(0)
  const [failed, setFailed] = React.useState(false)

  const bars = React.useMemo(() => waveformOf(seed || src), [seed, src])
  const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl'

  // A recycled/updated row must not keep the previous clip's clock.
  React.useEffect(() => {
    setPlaying(false); setBusy(false); setPos(0); setDur(0); setFailed(false)
    return () => cancelAnimationFrame(rafRef.current)
  }, [src])

  const startSweep = () => {
    cancelAnimationFrame(rafRef.current)
    const step = () => {
      const el = audioRef.current
      if (!el) return
      setPos(el.currentTime || 0)
      if (Number.isFinite(el.duration) && el.duration > 0) setDur(el.duration)
      rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
  }

  const toggle = async () => {
    const el = audioRef.current
    if (!el || !src) return
    if (playing) { el.pause(); return }
    setBusy(true); setFailed(false)
    try { await el.play() } catch { setFailed(true) }
    setBusy(false)
  }

  const onPlay = () => { setPlaying(true); startSweep() }
  const onPause = () => { setPlaying(false); cancelAnimationFrame(rafRef.current) }
  const onEnded = () => { setPlaying(false); setPos(0); cancelAnimationFrame(rafRef.current) }
  const onMeta = () => {
    const el = audioRef.current
    if (el && Number.isFinite(el.duration) && el.duration > 0) setDur(el.duration)
  }

  const fracAt = (clientX) => {
    const box = waveRef.current?.getBoundingClientRect()
    if (!box || !box.width) return 0
    const f = (clientX - box.left) / box.width
    const c = Math.max(0, Math.min(1, f))
    return rtl ? 1 - c : c
  }

  const seekTo = (clientX) => {
    const el = audioRef.current
    if (!el || !dur) return
    const t = fracAt(clientX) * dur
    try { el.currentTime = t } catch { /* metadata not ready */ }
    setPos(t)
  }

  const onPointerDown = (e) => {
    if (!dur) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    seekTo(e.clientX)
  }
  const onPointerMove = (e) => {
    if (!dur || e.buttons !== 1) return
    seekTo(e.clientX)
  }

  const progress = dur > 0 ? Math.max(0, Math.min(1, pos / dur)) : 0
  const pct = progress * 100
  // inset(top right bottom left): keep the played side at the reading start.
  const clip = rtl ? `inset(0 0 0 ${100 - pct}%)` : `inset(0 ${100 - pct}% 0 0)`
  const label = playing || pos > 0 ? fmt(pos) : fmt(dur)

  return (
    <div className={'vplate' + (compact ? ' compact' : '')}>
      <audio
        ref={audioRef}
        src={src || undefined}
        preload="none"
        onPlay={onPlay}
        onPause={onPause}
        onEnded={onEnded}
        onLoadedMetadata={onMeta}
        onDurationChange={onMeta}
        onError={() => { setFailed(true); setBusy(false); setPlaying(false) }}
      />
      <button
        type="button"
        className="vplate-coin"
        onClick={toggle}
        disabled={!src}
        aria-label={playing ? 'Pause voice post' : 'Play voice post'}
      >
        {busy ? <span className="vplate-spin" aria-hidden="true"/> : playing ? <PauseGlyph/> : <PlayGlyph/>}
      </button>
      <div className="vplate-transport">
        <div
          ref={waveRef}
          className="vplate-wave"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(dur) || 0}
          aria-valuenow={Math.round(pos) || 0}
          tabIndex={dur ? 0 : -1}
          onKeyDown={(e) => {
            const el = audioRef.current
            if (!el || !dur) return
            if (e.key === 'ArrowRight') { el.currentTime = Math.min(dur, el.currentTime + 5); e.preventDefault() }
            if (e.key === 'ArrowLeft') { el.currentTime = Math.max(0, el.currentTime - 5); e.preventDefault() }
          }}
        >
          <div className="vplate-bars" aria-hidden="true">
            {bars.map((b, i) => <i key={i} style={{ height: `${Math.round(b * 100)}%` }}/>)}
          </div>
          <div className="vplate-bars played" style={{ clipPath: clip }} aria-hidden="true">
            {bars.map((b, i) => <i key={i} style={{ height: `${Math.round(b * 100)}%` }}/>)}
          </div>
          {dur > 0 && (
            <span
              className="vplate-playhead"
              style={{ insetInlineStart: `calc(${pct}% - 1px)` }}
              aria-hidden="true"
            />
          )}
        </div>
        <div className="vplate-details">
          {failed
            ? <span className="vplate-clock">Tap to retry</span>
            : label
              ? <span className="vplate-clock">{label}</span>
              : <span className="vplate-mic" aria-hidden="true"><MicGlyph/></span>}
        </div>
      </div>
    </div>
  )
}
