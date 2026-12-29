/* =========================================================
   Camera capture (picker "Camera", reel "Record", story "Camera") — getUserMedia + canvas / MediaRecorder, in an AppSheet.
   Permission states are explained, never a dead screen: asking → denied (how to allow it) → unavailable (use a file).
   Recording stops by itself at `maxSeconds`; the tracks are always released.
   ========================================================= */
import React from 'react'
import { Icon } from '../ui.jsx'
import { cn } from '@/lib/utils'
import { AppSheet } from '../AppSheet.jsx'
import { IconButton, PillButton } from './stepParts.jsx'
import { useCreateText } from '../../lib/createStrings.js'
import { useBusy } from '../../lib/update/useBusy.js'

const MIMES = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
const bestMime = () => (typeof MediaRecorder === 'undefined' ? '' : MIMES.find(m => MediaRecorder.isTypeSupported?.(m)) || '')

export function CameraCapture({ mode = 'photo', maxSeconds = 90, onCapture, onClose }) {
  const { t } = useCreateText()
  useBusy('camera')        // no update prompt over an open camera
  const videoRef = React.useRef(null)
  const streamRef = React.useRef(null)
  const recRef = React.useRef(null)
  const chunks = React.useRef([])
  const timer = React.useRef(null)
  const [state, setState] = React.useState('asking')          // asking | ready | denied | unavailable
  const [facing, setFacing] = React.useState('user')
  const [recording, setRecording] = React.useState(false)
  const [secs, setSecs] = React.useState(0)

  React.useEffect(() => {
    let alive = true
    const md = navigator.mediaDevices
    if (!md?.getUserMedia) { setState('unavailable'); return undefined }
    setState('asking')
    md.getUserMedia({ video: { facingMode: facing }, audio: mode === 'video' })
      .then(stream => {
        if (!alive) { stream.getTracks().forEach(tr => tr.stop()); return }
        streamRef.current = stream
        if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.play?.().catch(() => {}) }
        setState('ready')
      })
      .catch(e => { if (alive) setState(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied' : 'unavailable') })
    return () => {
      alive = false
      clearInterval(timer.current)
      streamRef.current?.getTracks().forEach(tr => tr.stop())
      streamRef.current = null
    }
  }, [facing, mode])

  const snap = () => {
    const v = videoRef.current
    if (!v?.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d').drawImage(v, 0, 0)
    c.toBlob(b => { if (b) onCapture(new File([b], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' })) }, 'image/jpeg', 0.92)
  }

  const stop = React.useCallback(() => { clearInterval(timer.current); try { recRef.current?.stop() } catch { /* already stopped */ } setRecording(false) }, [])
  const record = () => {
    if (!streamRef.current || typeof MediaRecorder === 'undefined') return
    const mime = bestMime()
    const rec = new MediaRecorder(streamRef.current, mime ? { mimeType: mime } : undefined)
    chunks.current = []
    rec.ondataavailable = (e) => { if (e.data?.size) chunks.current.push(e.data) }
    rec.onstop = () => {
      const type = rec.mimeType || mime || 'video/webm'
      const ext = type.includes('mp4') ? 'mp4' : 'webm'
      onCapture(new File([new Blob(chunks.current, { type })], `recording-${Date.now()}.${ext}`, { type }))
    }
    rec.start(500)
    recRef.current = rec
    setRecording(true); setSecs(0)
    const started = Date.now()
    timer.current = setInterval(() => {
      const s = Math.floor((Date.now() - started) / 1000)
      setSecs(s)
      if (s >= maxSeconds) stop()
    }, 250)
  }

  const mmss = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`
  const shutterLabel = mode === 'photo' ? t('pickCamera') : recording ? t('reelStop') : t('reelRecord')
  return (
    <AppSheet title={t('pickCamera')} detents={['full']} initialDetent="full" onClose={onClose}
      footer={state === 'ready' ? (
        /* Three equal slots keep the round shutter centred: switch camera · shutter · timer. */
        <div data-cf="camera-controls" className="nb grid w-full grid-cols-3 items-center">
          <div className="justify-self-start">
            <IconButton icon="refresh" label={t('cameraSwitch')} className="bg-muted" onClick={() => setFacing(f => (f === 'user' ? 'environment' : 'user'))} disabled={recording}/>
          </div>
          <button type="button" data-cf="shutter" aria-label={shutterLabel} title={shutterLabel} aria-pressed={mode === 'video' ? recording : undefined}
            onClick={mode === 'photo' ? snap : recording ? stop : record}
            className="grid size-[4.5rem] cursor-pointer place-items-center justify-self-center rounded-full border-4 border-foreground outline-none transition-transform focus-visible:ring-4 focus-visible:ring-ring active:scale-95">
            <span className={cn('block transition-all', mode === 'photo' ? 'size-14 rounded-full bg-foreground' : recording ? 'size-7 rounded-sm bg-danger' : 'size-14 rounded-full bg-danger')}/>
          </button>
          <div className="justify-self-end">
            {recording && <span role="timer" aria-live="off" className="inline-flex items-center gap-2 rounded-pill bg-danger-soft px-3 py-1.5 text-sm font-bold tabular-nums text-danger"><i className="size-2.5 rounded-full bg-danger"/>{mmss}</span>}
          </div>
        </div>
      ) : null}>
      {(state === 'denied' || state === 'unavailable') && (
        <div data-cf="camera-blocked" role="alert" className="nb flex flex-col items-center gap-2 px-4 py-12 text-center">
          <span className={cn('mb-2 grid size-16 place-items-center rounded-full [&_.ico]:size-7', state === 'denied' ? 'bg-danger-soft text-danger' : 'bg-muted text-muted-foreground')}><Icon name={state === 'denied' ? 'lock' : 'camera'}/></span>
          <p className="max-w-sm text-callout leading-normal text-foreground">{state === 'unavailable' ? t('pickCameraUnavailable') : mode === 'video' ? t('reelRecordingDenied') : t('pickCameraDenied')}</p>
          <div className="mt-3"><PillButton variant="outline" onClick={onClose}>{t('sheetClose')}</PillButton></div>
        </div>
      )}
      {(state === 'asking' || state === 'ready') && (
        <div data-cf="preview" className="nb relative grid min-h-64 place-items-center overflow-hidden rounded-card bg-sunken">
          <video ref={videoRef} muted playsInline autoPlay aria-label={t('pickCamera')} className="max-h-[62dvh] w-full object-contain" style={{ transform: facing === 'user' ? 'scaleX(-1)' : undefined }}/>
        </div>
      )}
    </AppSheet>
  )
}
