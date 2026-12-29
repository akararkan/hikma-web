/* =========================================================
   Remix (spec §5.1 P3, REELS_VIEWER.md v2 extras §D) — side by side with the original.

   1. Source: pick a local video, or record one with the camera (getUserMedia + MediaRecorder; MP4 where the browser
      can, else WebM — the server re-encodes). Recording stops by itself at the original's length.
   2. Sound: ORIGINAL | MINE | BOTH, and an optional caption.
   3. Post: upload through the existing resumable uploader (api.media.upload, the 30 MiB video cap applies), then
      POST /reels/{id}/remix and poll GET /reels/remixes/{remixId}. The new reel goes through moderation like any
      other; its viewer line reads "Remix with @handle".
   Only offered when `permissions.remix` is true. Camera / microphone permission states are spelled out.
   ========================================================= */
import React from 'react'
import { Icon, showToast } from '../ui.jsx'
import { api } from '../../api/index.js'
import { reelText, reelErrorText } from '../../lib/reelFormat.js'
import { getVideoMaxBytes, formatMb } from '../../lib/videoLimit.js'
import { REMIX_AUDIO, remixFileProblem, pickRecorderMime, recorderExt, remixState, cameraErrorKey } from '../../lib/reelExtras.js'
import { ReelSheet } from './ReelSheets.jsx'
import { PlayableVideo } from '../PlayableVideo.jsx'
import { remixSourceUrl, syncTarget } from '../../lib/reelExtras.js'

const POLL_MS = 2500
const MAX_POLLS = 150 // ~6 minutes; the remix keeps processing on the server after that, the reader just stops waiting

/** Poll a remix job until it settles. Detached from the sheet so closing it does not lose the "ready" note. */
async function waitForRemix(remixId, onState) {
  for (let i = 0; i < MAX_POLLS; i++) {
    await new Promise(r => setTimeout(r, POLL_MS))
    try {
      const r = await api.reelsViewer.remixStatus(remixId)
      const s = remixState(r)
      if (s !== 'processing') { onState(s, r); return }
    } catch { /* transient — keep polling */ }
  }
}

export function ReelRemixSheet({ reel, lang, onClose, onReady }) {
  const T = (k, v) => reelText(k, lang, v)
  const [file, setFile] = React.useState(null)
  const [previewUrl, setPreviewUrl] = React.useState(null)
  const [audio, setAudio] = React.useState('BOTH')
  const [caption, setCaption] = React.useState('')
  const [phase, setPhase] = React.useState('source') // source | recording | ready-to-post | uploading | processing | done | failed
  const [pct, setPct] = React.useState(0)
  const [problem, setProblem] = React.useState(null)
  const [result, setResult] = React.useState(null)
  const camRef = React.useRef(null)
  const origRef = React.useRef(null)                // the ORIGINAL reel, playing muted beside your clip
  const mineRef = React.useRef(null)                // your picked / recorded clip in preview
  const streamRef = React.useRef(null)
  const recRef = React.useRef(null)
  const stopTimer = React.useRef(null)
  const abortRef = React.useRef(null)
  const alive = React.useRef(true)
  const maxBytes = getVideoMaxBytes()
  const limitMs = Math.max(3000, Math.min(Number(reel?.durationMs) || 60000, 180000))

  const stopStream = () => {
    clearTimeout(stopTimer.current)
    streamRef.current?.getTracks?.().forEach(t => t.stop())
    streamRef.current = null
  }
  React.useEffect(() => () => { alive.current = false; stopStream(); abortRef.current?.abort() }, [])
  React.useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

  const takeFile = (f) => {
    const why = remixFileProblem(f, { maxBytes })
    if (why) { setProblem(why === 'size' ? T('fileTooBig', { max: formatMb(maxBytes) }) : T('fileType')); return }
    setProblem(null)
    setFile(f)
    setPreviewUrl(URL.createObjectURL(f))
    setPhase('ready-to-post')
  }

  const startRecording = async () => {
    setProblem(null)
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { setProblem(T('cameraFailed')); return }
    let stream
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 1280 } }, audio: true }) }
    catch (e) { setProblem(T(cameraErrorKey(e))); return }
    if (!alive.current) { stream.getTracks().forEach(t => t.stop()); return }
    streamRef.current = stream
    setPhase('recording')
    requestAnimationFrame(() => { if (camRef.current) { camRef.current.srcObject = stream; camRef.current.play?.().catch(() => {}) } })
    const mime = pickRecorderMime((m) => MediaRecorder.isTypeSupported(m))
    const chunks = []
    let rec
    try { rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 4_000_000 } : undefined) }
    catch { stopStream(); setPhase('source'); setProblem(T('cameraFailed')); return }
    recRef.current = rec
    rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data) }
    rec.onstop = () => {
      stopStream()
      if (!alive.current) return
      const type = rec.mimeType || mime || 'video/webm'
      const blob = new Blob(chunks, { type: type.split(';')[0] })
      takeFile(new File([blob], `remix.${recorderExt(type)}`, { type: type.split(';')[0] }))
    }
    rec.start(1000)
    // The original starts with you, from 0, muted — so you can react to it in time.
    playOriginalFrom(0)
    stopTimer.current = setTimeout(() => { if (rec.state === 'recording') rec.stop() }, limitMs)
  }
  const stopRecording = () => { clearTimeout(stopTimer.current); origRef.current?.pause?.(); if (recRef.current?.state === 'recording') recRef.current.stop() }

  /* ---- the original, kept in step with your clip (muted; the server mixes the real sound) ---- */
  const playOriginalFrom = (t) => {
    const o = origRef.current
    if (!o) return
    try { o.currentTime = Math.max(0, t || 0) } catch { /* not seekable yet */ }
    const p = o.play?.(); if (p && p.catch) p.catch(() => {})
  }
  const syncOriginal = () => {
    const o = origRef.current, m = mineRef.current
    if (!o || !m) return
    const t = syncTarget(m.currentTime, o.currentTime, o.duration)
    if (t != null) { try { o.currentTime = t } catch { /* not seekable yet */ } }
  }

  const retake = () => { setFile(null); setPreviewUrl(null); setPhase('source') }

  const post = async () => {
    if (!file) return
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setPhase('uploading'); setPct(0); setProblem(null)
    try {
      const up = await api.media.upload(file, { type: 'VIDEO', signal: ctrl.signal, onProgress: (f) => { if (alive.current) setPct(Math.round(f * 100)) } })
      const r = await api.reelsViewer.remix(reel.id, { mediaId: up?.mediaId, audio, caption: caption.trim() })
      if (!alive.current) return
      setPhase('processing')
      const settled = (s, res) => {
        if (s === 'ready') { showToast(reelText('remixReady', lang)); onReady?.(res.reelId) }
        else showToast(reelErrorText(res?.error, lang, reelText('remixFailed', lang)), 'err')
        if (alive.current) { setResult(res); setPhase(s === 'ready' ? 'done' : 'failed') }
      }
      if (remixState(r) !== 'processing') settled(remixState(r), r)
      else if (r?.remixId) waitForRemix(r.remixId, settled)
    } catch (e) {
      if (!alive.current || e?.name === 'AbortError') return
      setPhase('ready-to-post')
      setProblem(reelErrorText(e, lang, e?.message || T('remixFailed')))
    }
  }

  const author = reel?._author?.handle ? '@' + reel._author.handle : ''
  const poster = reel?.media?.[0]?.poster
  const originalUrl = remixSourceUrl(reel)

  return (
    <ReelSheet title={T('remixTitle')} onClose={() => { stopRecording(); onClose() }} wide>
      <div className="rvrx">
        <div className="rvrx-stage" aria-hidden={phase === 'recording' ? undefined : true}>
          <div className="rvrx-pane" style={poster ? { backgroundImage: `url(${poster})` } : undefined}>
            {originalUrl && (
              <PlayableVideo src={originalUrl} poster={poster || undefined} videoRef={origRef} className="rvrx-cam"
                controls={false} muted playsInline preload="auto" loop={false} allowFullscreen={false} title={T('remixTitle')}
                style={{ borderRadius: 0 }}/>
            )}
            {author && <span className="rvrx-tag"><bdi dir="ltr">{author}</bdi></span>}
          </div>
          <div className="rvrx-pane mine">
            {phase === 'recording' ? <video ref={camRef} muted playsInline className="rvrx-cam live" aria-label={T('recordVideo')}/>
              : previewUrl ? (
                <video ref={mineRef} src={previewUrl} muted playsInline loop autoPlay className="rvrx-cam"
                  onPlay={(e) => playOriginalFrom(e.currentTarget.currentTime)} onPause={() => origRef.current?.pause?.()}
                  onSeeked={syncOriginal} onTimeUpdate={syncOriginal}/>
              )
              : <Icon name="camera"/>}
          </div>
        </div>

        {problem && <p className="rvrx-err" role="alert">{problem}</p>}

        {phase === 'source' && (
          <div className="rvrx-row">
            <label className="btn btn-secondary">
              <Icon name="upload" className="sm"/>{T('pickVideo')}
              <input type="file" accept="video/*" className="sr-only" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) takeFile(f) }}/>
            </label>
            <button type="button" className="btn btn-primary" onClick={startRecording}><Icon name="camera" className="sm"/>{T('recordVideo')}</button>
          </div>
        )}
        {phase === 'recording' && (
          <div className="rvrx-row">
            <button type="button" className="btn btn-danger" onClick={stopRecording}><Icon name="stop" className="sm"/>{T('stopRecording')}</button>
          </div>
        )}
        {phase === 'ready-to-post' && (
          <>
            <div className="rvs-choice" role="radiogroup" aria-label={T('audioChoice')}>
              <span className="rvs-cl">{T('audioChoice')}</span>
              <div className="rvs-opts">
                {REMIX_AUDIO.map(a => (
                  <button key={a} type="button" role="radio" aria-checked={audio === a} className={'rvs-opt' + (audio === a ? ' on' : '')} onClick={() => setAudio(a)}>{T('audio' + a)}</button>
                ))}
              </div>
            </div>
            <label className="rvrx-cap">
              <span className="rvs-cl">{T('remixCaption')}</span>
              <textarea className="input" rows={2} maxLength={2200} dir="auto" value={caption} onChange={e => setCaption(e.target.value)}/>
            </label>
            <div className="rvrx-row">
              <button type="button" className="btn btn-secondary" onClick={retake}>{T('retake')}</button>
              <button type="button" className="btn btn-primary" onClick={post}><Icon name="remix" className="sm"/>{T('postRemix')}</button>
            </div>
          </>
        )}
        {phase === 'uploading' && (
          <div className="rvrx-prog" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={T('uploading', { pct })}>
            <span style={{ width: pct + '%' }}/><small>{T('uploading', { pct })}</small>
          </div>
        )}
        {phase === 'processing' && <p className="rvs-note" aria-live="polite">{T('remixProcessing')}</p>}
        {phase === 'done' && result?.reelId && (
          <div className="rvrx-row"><p>{T('remixReady')}</p><a className="btn btn-primary" href={`/reels/${result.reelId}`}>{T('remixOpen')}</a></div>
        )}
        {phase === 'failed' && <p className="rvrx-err" role="alert">{reelErrorText(result?.error, lang, T('remixFailed'))}</p>}
      </div>
    </ReelSheet>
  )
}
