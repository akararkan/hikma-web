/* =========================================================
   useVoiceRecorder — the voice-message recorder as a state machine.
   ---------------------------------------------------------
   idle → (explain →) recording ⇄ paused → preview → (sent | deleted)
                         ↘ denied / unsupported

   Spec §3 behaviour, in the browser:
   - hold to record (release sends, slide away cancels, slide up locks) OR click to start hands-free (locked);
   - a live waveform from an AnalyserNode, a timer, a countdown over the last 30 s, auto-stop at the limit;
   - under one second is discarded with a hint; a silent recording is flagged ("No sound recorded") before sending;
   - the microphone permission is explained before the browser asks, and a denial gets a help state;
   - a hidden tab, a lost input device or a revoked track STOPS the recording and keeps it as a DRAFT (per
     conversation, IndexedDB) — the page never records in the background;
   - every exit path stops every track: a mic light left on after a cancelled recording is unacceptable.

   The server normalises every voice message (AAC/m4a mono, real duration, 64-value waveform), so the file produced
   here only has to be something the browser's MediaRecorder can make; the waveform sampled here is for the SENDER's
   instant preview.
   ========================================================= */
import React from 'react'
import { showToast } from '../ui.jsx'
import {
  CHAT_LIMITS, pickRecorderMime, extForMime, judgeRecording, voiceCountdown, chatText,
} from '../../lib/chatMedia.js'
import { currentVideoLang } from '../../lib/videoLimit.js'
import { saveVoiceDraft, loadVoiceDraft, clearVoiceDraft } from '../../lib/voiceDraft.js'

const EXPLAINED_KEY = 'ika.chat.micExplained'
const LEVEL_BARS = 48
const PEAK_BARS = 40

const t = (key, params) => chatText(key, params, currentVideoLang())

/** Blob → { waveform (base64 peaks), durationMs } — the decoder's EXACT length; fails soft with nulls. */
export async function waveformOf(blob) {
  try {
    const buf = await blob.arrayBuffer()
    const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(buf)
    const durationMs = Math.round((audio.duration || 0) * 1000) || null
    const data = audio.getChannelData(0)
    if (!data.length) return { waveform: null, durationMs }
    const step = Math.max(1, Math.floor(data.length / PEAK_BARS))
    let out = ''
    for (let i = 0; i < PEAK_BARS; i++) {
      let peak = 0
      const end = Math.min(data.length, (i + 1) * step)
      for (let j = i * step; j < end; j += 16) { const v = Math.abs(data[j]); if (v > peak) peak = v }
      out += String.fromCharCode(Math.min(255, Math.round(peak * 255)))
    }
    return { waveform: btoa(out), durationMs }
  } catch { return { waveform: null, durationMs: null } }
}

const supported = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

/**
 * @param {{conversationId:string, onActivity?:(on:boolean)=>void, onReady:(r:{file:File,durationMs:number,waveform:string|null})=>Promise<void>|void}} o
 */
export function useVoiceRecorder({ conversationId, onActivity, onReady }) {
  const [phase, setPhase] = React.useState('idle')       // idle | explain | asking | recording | paused | preview | denied | unsupported
  const [mode, setMode] = React.useState('locked')       // 'hold' while the pointer is still down
  const [secs, setSecs] = React.useState(0)
  const [levels, setLevels] = React.useState(() => Array(LEVEL_BARS).fill(0.05))
  const [result, setResult] = React.useState(null)       // { blob, url, durationMs, waveform, silent }

  const R = React.useRef({
    recorder: null, stream: null, ctx: null, raf: 0, chunks: [], acc: 0, startedAt: 0, peak: 0,
    timer: null, finish: null, convo: conversationId, resultUrl: null, lastLevelAt: 0,
  })
  const cb = React.useRef({ onActivity, onReady })
  React.useEffect(() => { cb.current = { onActivity, onReady } })

  const elapsedMs = () => R.current.acc + (R.current.startedAt ? Date.now() - R.current.startedAt : 0)

  const releaseUrl = () => {
    if (R.current.resultUrl) { try { URL.revokeObjectURL(R.current.resultUrl) } catch { /* noop */ } R.current.resultUrl = null }
  }

  /* Stop everything that holds the microphone or a timer. Safe to call twice. */
  const teardown = React.useCallback(() => {
    const r = R.current
    clearInterval(r.timer); r.timer = null
    cancelAnimationFrame(r.raf); r.raf = 0
    r.stream?.getTracks?.().forEach(tr => { try { tr.onended = null; tr.stop() } catch { /* noop */ } })
    r.stream = null
    try { r.ctx?.close?.() } catch { /* noop */ }
    r.ctx = null
    r.recorder = null
    r.startedAt = 0
    cb.current.onActivity?.(false)
  }, [])

  const reset = React.useCallback(() => {
    const r = R.current
    teardown(); releaseUrl()
    r.chunks = []; r.acc = 0; r.peak = 0; r.finish = null
    setSecs(0); setResult(null); setMode('locked')
    setLevels(Array(LEVEL_BARS).fill(0.05))
    setPhase('idle')
  }, [teardown])

  /* Build the playable result (or discard it) once the recorder has fully stopped. */
  const finalize = React.useCallback(async (blob, { send, keepDraft }) => {
    const r = R.current
    const convo = r.convo
    const wanted = (r.finish ?? { send, keepDraft })
    const { waveform, durationMs: decoded } = await waveformOf(blob)
    const durationMs = decoded ?? elapsedMsRef(r)
    const verdict = judgeRecording({ durationMs, peak: r.peak })
    if (verdict === 'TOO_SHORT') {
      showToast(t('chat.voice.too_short'))
      teardown(); r.chunks = []; r.acc = 0; r.peak = 0; r.finish = null
      setSecs(0); setPhase('idle'); setMode('locked')
      return
    }
    const mime = (blob.type || 'audio/webm').split(';')[0]
    if (wanted.send && verdict === 'OK') {
      const file = new File([blob], `voice-${Date.now()}.${extForMime(blob.type)}`, { type: mime })
      teardown(); r.chunks = []; r.acc = 0; r.peak = 0; r.finish = null
      setSecs(0); setPhase('idle'); setMode('locked')
      clearVoiceDraft(convo)
      try { await cb.current.onReady?.({ file, durationMs, waveform }) } catch { /* the thread store reports it */ }
      return
    }
    // Preview (also the destination of a SILENT recording that was meant to be sent: warn, never send blind).
    const url = URL.createObjectURL(blob)
    releaseUrl(); r.resultUrl = url
    const res = { blob, url, durationMs, waveform, silent: verdict === 'NO_SOUND', mime }
    teardown(); r.finish = null
    setResult(res); setSecs(Math.round(durationMs / 1000)); setPhase('preview'); setMode('locked')
    saveVoiceDraft(convo, { blob, durationMs, waveform, mime })
  }, [teardown])

  /* Stop the recorder; `finalize` decides what happens to the result. */
  const stopInternal = React.useCallback((how) => {
    const r = R.current
    if (!r.recorder) return
    if (r.startedAt) { r.acc += Date.now() - r.startedAt; r.startedAt = 0 }
    r.finish = how
    clearInterval(r.timer); r.timer = null
    try { if (r.recorder.state !== 'inactive') r.recorder.stop() } catch { teardown(); setPhase('idle') }
  }, [teardown])

  /** Ask for the microphone and start. `hold` = the pointer is still down (release sends). */
  const begin = React.useCallback(async ({ hold = false } = {}) => {
    if (!supported()) { setPhase('unsupported'); return }
    if (phase !== 'idle' && phase !== 'explain' && phase !== 'denied') return
    try {
      const perm = await navigator.permissions?.query?.({ name: 'microphone' })
      if (perm?.state === 'denied') { setPhase('denied'); return }
      if (perm?.state === 'prompt' && !hold) {
        let explained = false
        try { explained = localStorage.getItem(EXPLAINED_KEY) === '1' } catch { /* noop */ }
        if (!explained && phase !== 'explain') { setPhase('explain'); return }
      }
    } catch { /* the Permissions API is optional */ }

    setPhase('asking')
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
    } catch (e) {
      setPhase(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied' : 'unsupported')
      if (e?.name === 'NotFoundError') showToast('No microphone was found.')
      return
    }
    try { localStorage.setItem(EXPLAINED_KEY, '1') } catch { /* noop */ }

    const r = R.current
    r.convo = conversationId
    const mime = pickRecorderMime((m) => MediaRecorder.isTypeSupported?.(m))
    let recorder
    try { recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 48_000 } : undefined) }
    catch { stream.getTracks().forEach(tr => tr.stop()); setPhase('unsupported'); return }

    r.stream = stream; r.recorder = recorder; r.chunks = []; r.acc = 0; r.peak = 0; r.finish = null
    recorder.ondataavailable = (e) => { if (e.data?.size) r.chunks.push(e.data) }
    recorder.onstop = () => {
      const blob = new Blob(r.chunks, { type: recorder.mimeType || mime || 'audio/webm' })
      const wanted = r.finish
      if (wanted?.discard || !blob.size) { teardown(); r.chunks = []; r.acc = 0; r.finish = null; setPhase('idle'); setSecs(0); return }
      finalize(blob, wanted || { send: false, keepDraft: true })
    }
    // A revoked permission, an unplugged headset or a call taking the microphone ends the track: keep what we have.
    stream.getAudioTracks().forEach(tr => { tr.onended = () => { if (r.recorder?.state === 'recording') stopInternal({ send: false }) } })

    // Live levels
    try {
      const AC = window.AudioContext || window.webkitAudioContext
      const ctx = new AC()
      const src = ctx.createMediaStreamSource(stream)
      const an = ctx.createAnalyser(); an.fftSize = 256
      src.connect(an)
      r.ctx = ctx
      const buf = new Uint8Array(an.fftSize)
      const loop = () => {
        r.raf = requestAnimationFrame(loop)
        an.getByteTimeDomainData(buf)
        let amp = 0
        for (let i = 0; i < buf.length; i++) amp = Math.max(amp, Math.abs(buf[i] - 128))
        const norm = Math.min(1, amp / 128)
        r.peak = Math.max(r.peak, Math.round(norm * 255))
        const now = performance.now()
        if (r.recorder?.state === 'recording' && now - r.lastLevelAt > 70) {
          r.lastLevelAt = now
          setLevels(prev => [...prev.slice(1), Math.max(0.05, norm)])
        }
      }
      loop()
    } catch { /* levels are cosmetic; the peak check falls back to "OK" when it never ran */ r.peak = 255 }

    recorder.start(250)
    r.startedAt = Date.now()
    setMode(hold ? 'hold' : 'locked')
    setSecs(0); setPhase('recording')
    cb.current.onActivity?.(true)
    r.timer = setInterval(() => {
      const s = Math.floor(elapsedMs() / 1000)
      setSecs(s)
      cb.current.onActivity?.(true)
      if (s >= CHAT_LIMITS.voiceMaxSeconds) stopInternal({ send: false })      // keep as a draft and ask to send
    }, 500)
  }, [phase, conversationId, finalize, teardown, stopInternal])

  const stop = React.useCallback((how = { send: false }) => stopInternal(how), [stopInternal])
  const send = React.useCallback(() => stopInternal({ send: true }), [stopInternal])
  const cancel = React.useCallback(() => {
    if (R.current.recorder) stopInternal({ discard: true })
    else reset()
    clearVoiceDraft(R.current.convo)
  }, [reset, stopInternal])
  const lock = React.useCallback(() => setMode('locked'), [])

  const pause = React.useCallback(() => {
    const r = R.current
    if (r.recorder?.state !== 'recording') return
    r.acc += Date.now() - r.startedAt; r.startedAt = 0
    try { r.recorder.pause() } catch { return }
    cb.current.onActivity?.(false)
    setPhase('paused')
  }, [])
  const resume = React.useCallback(() => {
    const r = R.current
    if (r.recorder?.state !== 'paused') return
    try { r.recorder.resume() } catch { return }
    r.startedAt = Date.now()
    cb.current.onActivity?.(true)
    setPhase('recording')
  }, [])

  /** Send the previewed recording (after the silent-recording warning was acknowledged). */
  const sendResult = React.useCallback(async () => {
    const res = result
    if (!res) return
    const file = new File([res.blob], `voice-${Date.now()}.${extForMime(res.blob.type)}`, { type: res.mime })
    const convo = R.current.convo
    reset()
    clearVoiceDraft(convo)
    try { await cb.current.onReady?.({ file, durationMs: res.durationMs, waveform: res.waveform }) } catch { /* reported by the store */ }
  }, [result, reset])

  const beginRef = React.useRef(null)
  React.useEffect(() => { beginRef.current = begin })

  /** Discard the preview and start over. */
  const rerecord = React.useCallback(() => {
    clearVoiceDraft(R.current.convo)
    reset()
    setTimeout(() => beginRef.current?.({ hold: false }), 0)
  }, [reset])

  const dismiss = React.useCallback(() => { if (phase === 'recording' || phase === 'paused') cancel(); else reset() }, [phase, cancel, reset])

  /* A hidden tab stops the recording and keeps it as a draft: never record in the background. */
  React.useEffect(() => {
    const onVis = () => { if (document.hidden && (R.current.recorder?.state === 'recording')) stopInternal({ send: false }) }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [stopInternal])

  /* Switching conversation: an in-flight recording is stopped and kept as the draft of the conversation it was made in;
     the new conversation loads its own draft. */
  const lastConvo = React.useRef(conversationId)
  React.useEffect(() => {
    const prev = lastConvo.current
    lastConvo.current = conversationId
    if (prev !== conversationId && R.current.recorder) {
      R.current.convo = prev
      stopInternal({ send: false })
    } else if (prev !== conversationId) {
      reset()
    }
    let alive = true
    loadVoiceDraft(conversationId).then(d => {
      if (!alive || !d?.blob || R.current.recorder) return
      const url = URL.createObjectURL(d.blob)
      releaseUrl(); R.current.resultUrl = url; R.current.convo = conversationId
      setResult({ blob: d.blob, url, durationMs: d.durationMs, waveform: d.waveform || null, silent: false, mime: d.mime || d.blob.type })
      setSecs(Math.round((d.durationMs || 0) / 1000)); setPhase('preview')
    })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId])

  /* Unmount: the microphone must be released whatever state we were in. */
  React.useEffect(() => () => { teardown(); releaseUrl() }, [teardown])

  const countdown = phase === 'recording' || phase === 'paused' ? voiceCountdown(secs) : null
  return { phase, mode, secs, levels, result, countdown, begin, lock, pause, resume, stop, send, cancel, sendResult, rerecord, dismiss, supported: supported() }
}

/** Elapsed ms of a finished recording when the decoder could not tell. */
function elapsedMsRef(r) { return r.acc }

export default useVoiceRecorder
