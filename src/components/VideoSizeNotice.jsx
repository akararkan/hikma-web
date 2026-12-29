/* =========================================================
   VideoSizeNotice — the courteous half of the 30 MiB rule, shown where a video is picked.

   Shows "This video is 45 MB. The maximum size is 30 MB." plus how much of the clip fits (read from the file's own
   metadata through a hidden <video>), and the way out: trim it in the device's editor, then pick it again. There is
   deliberately no SILENT re-encode. Where the browser can capture and record video, an explicit "Trim to fit" button is
   offered (lib/trimVideo.js): it keeps the first part that fits, runs in real time, says so, and hands the result on
   only after it passes a self-check; otherwise only the guidance shows.

   `file` = the picked File. Renders nothing for a file that fits.
   ========================================================= */
import React from 'react'
import { Icon } from './ui.jsx'
import { checkVideoSize, trimAdvice, videoSizeLine, videoTooLargeText, currentVideoLang } from '../lib/videoLimit.js'
import { useVideoLimit } from './useVideoLimit.js'
import { trimSupport, planTrim, trimVideo } from '../lib/trimVideo.js'
import { useCreateText } from '../lib/createStrings.js'

function useDurationMs(file) {
  const [ms, setMs] = React.useState(null)
  React.useEffect(() => {
    setMs(null)
    if (!file) return undefined
    const url = URL.createObjectURL(file)
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.onloadedmetadata = () => { if (Number.isFinite(v.duration)) setMs(Math.round(v.duration * 1000)) }
    v.onerror = () => {}
    v.src = url
    return () => { v.onloadedmetadata = null; v.removeAttribute('src'); v.load?.(); URL.revokeObjectURL(url) }
  }, [file])
  return ms
}

export default function VideoSizeNotice({ file, className = '', onTrimmed }) {
  const max = useVideoLimit()
  const { t } = useCreateText()
  const over = file ? checkVideoSize(file, max) : null
  const durationMs = useDurationMs(over ? file : null)
  const [trim, setTrim] = React.useState(null)               // null | { p } running | { error }
  const ctl = React.useRef(null)
  React.useEffect(() => () => ctl.current?.abort(), [])
  React.useEffect(() => { setTrim(null) }, [file])
  const support = React.useMemo(() => trimSupport(), [])
  const plan = over && durationMs ? planTrim({ durationMs, bytes: file.size, maxBytes: max }) : null
  const canTrim = !!onTrimmed && support.ok && !!plan?.ok
  const run = async () => {
    ctl.current?.abort()
    const c = new AbortController(); ctl.current = c
    setTrim({ p: 0 })
    try {
      const res = await trimVideo(file, { maxBytes: max, keepMs: plan.keepMs, videoBps: plan.videoBps, audioBps: plan.audioBps, signal: c.signal, onProgress: (p) => setTrim({ p }) })
      setTrim(null)
      onTrimmed(res.file)
    } catch (e) { setTrim(e?.code === 'ABORTED' ? null : { error: e?.code || 'RECORDER' }) }
  }
  if (!over) return null
  return (
    <div className={'vsn ' + className} role="alert">
      <Icon name="alert" className="vsn-ico"/>
      <div>
        <strong>{videoTooLargeText(currentVideoLang(), max)}</strong>
        <p>{videoSizeLine(file.size, max)}</p>
        <p>{trimAdvice(file.size, durationMs, max)}</p>
        {canTrim && (
          <div className="vsn-trim">
            {trim && !trim.error ? (
              <>
                <div className="vsn-bar" role="progressbar" aria-label={t('trimRunning')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(trim.p * 100)}><i style={{ transform: `scaleX(${trim.p})` }}/></div>
                <p className="vsn-note" role="status">{t('trimRunningHelp', { n: Math.round(plan.keepMs / 1000) })}</p>
                <button type="button" className="cf-btn" onClick={() => ctl.current?.abort()}>{t('trimCancel')}</button>
              </>
            ) : (
              <>
                <button type="button" className="cf-btn primary" onClick={run}>{t('trimToFit')}</button>
                <p className="vsn-note">{t('trimToFitHelp', { n: Math.round(plan.keepMs / 1000) })}</p>
              </>
            )}
            {trim?.error && <p className="vsn-note" role="alert">{t('trimFailed')}</p>}
          </div>
        )}
      </div>
    </div>
  )
}
