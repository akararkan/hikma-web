/* =========================================================
   Download (spec §5.1 P3, REELS_VIEWER.md v2 extras §C). Offered only when `permissions.download` is true (the creator
   allowed it). POST /reels/{id}/download starts the watermarked render, GET polls it; when READY the signed URL is
   offered as a real file download (<a download>); it is a 10-minute presigned link, renewed when it has expired.
   403 DOWNLOAD_DISABLED, 409 DOWNLOAD_NOT_READY, 429 RATE_LIMITED, DOWNLOAD_FAILED / DOWNLOAD_TOO_LARGE are shown in words.
   ========================================================= */
import React from 'react'
import { Icon } from '../ui.jsx'
import { api } from '../../api/index.js'
import { reelText, reelErrorText } from '../../lib/reelFormat.js'
import { downloadState, downloadPollDelay, downloadFileName, downloadUrlFresh, DOWNLOAD_MAX_POLLS } from '../../lib/reelExtras.js'
import { ReelSheet } from './ReelSheets.jsx'

export function ReelDownloadSheet({ reel, lang, onClose }) {
  const T = (k, v) => reelText(k, lang, v)
  const [st, setSt] = React.useState({ state: 'pending', url: null, expiresAt: null, error: null })
  const [nonce, setNonce] = React.useState(0)                 // bumping it asks the server again (expired link)
  const handle = reel?._author?.handle || ''

  React.useEffect(() => {
    let alive = true
    let timer = null
    let rerequested = false
    const settle = (r) => {
      const d = downloadState(r)
      if (alive) setSt(d.state === 'none' ? { state: 'pending', url: null, expiresAt: null, error: null } : d)
      return d
    }
    const start = () => api.reelsViewer.requestDownload(reel.id)
      .then(r => { const d = settle(r); if (d.state === 'pending' || d.state === 'none') timer = setTimeout(() => poll(0), downloadPollDelay(0)) })
      .catch(e => { if (alive) setSt({ state: 'failed', url: null, expiresAt: null, error: e }) })
    const poll = async (attempt) => {
      if (!alive) return
      if (attempt >= DOWNLOAD_MAX_POLLS) { setSt({ state: 'failed', url: null, expiresAt: null, error: 'DOWNLOAD_FAILED' }); return }
      try {
        const d = settle(await api.reelsViewer.downloadStatus(reel.id))
        // NONE after we asked = the job was lost (e.g. a server restart): ask once more, then keep polling.
        if (d.state === 'none' && !rerequested) { rerequested = true; start(); return }
        if (d.state === 'pending' || d.state === 'none') timer = setTimeout(() => poll(attempt + 1), downloadPollDelay(attempt))
      } catch (e) { if (alive) setSt({ state: 'failed', url: null, expiresAt: null, error: e }) }
    }
    start()
    return () => { alive = false; clearTimeout(timer) }
  }, [reel.id, nonce])

  /* The link is a 10-minute presigned URL: an expired one is renewed (same copy, new link) instead of failing. */
  const onSave = (e) => {
    if (!downloadUrlFresh(st.expiresAt)) { e.preventDefault(); setSt({ state: 'pending', url: null, expiresAt: null, error: null }); setNonce(n => n + 1); return }
    setTimeout(onClose, 300)
  }

  return (
    <ReelSheet title={T('download')} onClose={onClose}>
      <div className="rvdl" aria-live="polite">
        {st.state === 'pending' && (<><span className="rvdl-spin" aria-hidden="true"/><p>{T('preparingDownload')}</p></>)}
        {st.state === 'ready' && (
          <>
            <p>{T('downloadReady')}</p>
            <a className="btn btn-primary" href={st.url} download={downloadFileName(reel)} rel="noopener" onClick={onSave}>
              <Icon name="download" className="sm"/>{T('saveFile')}
            </a>
          </>
        )}
        {st.state === 'failed' && <p className="rvdl-err">{reelErrorText(st.error, lang, T('downloadFailed'))}</p>}
        {handle && <p className="rvs-note">{T('downloadWatermark', { handle })}</p>}
      </div>
    </ReelSheet>
  )
}
