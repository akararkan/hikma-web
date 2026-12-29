/* =========================================================
   QR share (spec §7.2 P3, REELS_VIEWER.md v2 extras §E). The code is drawn locally from the reel's public link with
   the installed `qrcode` package (Oxford Blue on white — never yellow), so it works even when the server QR endpoint
   is not deployed. Download as PNG; copy the image where the browser allows ClipboardItem, else copy the link.
   ========================================================= */
import React from 'react'
import { loadQr } from '../../lib/qr.js'
import { Icon, showToast } from '../ui.jsx'
import { reelText } from '../../lib/reelFormat.js'
import { reelLink } from '../../lib/reelView.js'
import { QR_OPTIONS, downloadFileName } from '../../lib/reelExtras.js'
import { ReelSheet } from './ReelSheets.jsx'
import { api } from '../../api/index.js'

export function ReelQrSheet({ reel, lang, onClose }) {
  const T = (k) => reelText(k, lang)
  const link = reelLink(reel.id)
  const [png, setPng] = React.useState(null)
  const [failed, setFailed] = React.useState(false)

  React.useEffect(() => {
    let alive = true
    loadQr().then(QRCode => QRCode.toDataURL(link, QR_OPTIONS))
      .then(url => { if (alive) setPng(url) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [link])

  const download = () => {
    if (!png) return
    const a = document.createElement('a')
    a.href = png
    a.download = downloadFileName(reel).replace(/\.mp4$/, '-qr.png')
    document.body.appendChild(a); a.click(); a.remove()
  }
  const copy = async () => {
    try {
      if (png && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const blob = await (await fetch(png)).blob()
        await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })])
        showToast(T('imageCopied'))
        return
      }
    } catch { /* fall through to the link */ }
    navigator.clipboard?.writeText(link).then(() => showToast(T('linkCopied'))).catch(() => {})
  }

  return (
    <ReelSheet title={T('qrCode')} onClose={onClose}>
      <div className="rvqr">
        {png ? (
          <img className="rvqr-img" src={png} width={QR_OPTIONS.width} height={QR_OPTIONS.width} alt={T('qrHint')}/>
        ) : failed ? (
          <img className="rvqr-img" src={api.reelsViewer.qrUrl(reel.id, 'svg')} width={QR_OPTIONS.width} height={QR_OPTIONS.width} alt={T('qrHint')}/>
        ) : <div className="rvqr-img rvqr-wait" aria-busy="true"/>}
        <p className="rvqr-hint">{T('qrHint')}</p>
        <p className="rvqr-link"><bdi dir="ltr">{link}</bdi></p>
        <div className="rvqr-row">
          <button type="button" className="btn btn-primary" onClick={download} disabled={!png}><Icon name="download" className="sm"/>{T('downloadPng')}</button>
          <button type="button" className="btn btn-secondary" onClick={copy}><Icon name="copy" className="sm"/>{T('copyImage')}</button>
        </div>
      </div>
    </ReelSheet>
  )
}
