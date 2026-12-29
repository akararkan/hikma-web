/* =========================================================
   Reels — creator defaults: Settings → Privacy (backend REELS_VIEWER.md v2 extras §C, `GET|PUT /reels/settings`).

   · Allow downloads by default — people who can see the reel may save a watermarked copy ("@you · Nibras").
   · Allow remix by default — side-by-side remixes, published as the remixer's reel and crediting you.
   Both are OFF until switched on, and apply to reels posted from now on; each reel can still be changed from its More
   menu. Hidden when the server has not deployed the setting.
   ========================================================= */
import React from 'react'
import { api, errorText } from '../../api/index.js'
import { showToast } from '../ui.jsx'
import { SetCard, ToggleRow, Skeleton, useWriteStatus } from './shared.jsx'
import { reelText } from '../../lib/reelFormat.js'
import { uiLang, UI_LANG_EVENT } from '../../lib/uiLang.js'

export function ReelDefaultsCard() {
  const [data, setData] = React.useState(undefined)          // undefined loading · null not deployed
  const [lang, setLang] = React.useState(uiLang)
  const { statusOf, track } = useWriteStatus()

  React.useEffect(() => {
    let alive = true
    api.reelsViewer.creatorSettings().then(d => { if (alive) setData(d || null) }).catch(() => { if (alive) setData(null) })
    const on = () => setLang(uiLang())
    window.addEventListener(UI_LANG_EVENT, on)
    return () => { alive = false; window.removeEventListener(UI_LANG_EVENT, on) }
  }, [])

  if (data === null) return null
  const T = (k) => reelText(k, lang)

  const write = async (key) => {
    const previous = data
    const next = { allowDownload: !!data.allowDownload, allowRemix: !!data.allowRemix, [key]: !data[key] }
    setData(next)
    try {
      const saved = await track(key, api.reelsViewer.saveCreatorSettings(next))
      if (saved) setData(saved)
    } catch (e) {
      setData(previous)
      showToast(errorText(e), 'err')
    }
  }

  return (
    <SetCard id="reel-defaults" icon="reels" title={T('reelDefaultsTitle')} sub={T('reelDefaultsSub')}>
      {data === undefined ? <Skeleton rows={2}/> : (
        <>
          <ToggleRow title={T('allowDownloads')} desc={T('allowDownloadsDesc')} on={!!data.allowDownload}
            status={statusOf('allowDownload')} onToggle={() => write('allowDownload')}/>
          <ToggleRow title={T('allowRemix')} desc={T('allowRemixDesc')} on={!!data.allowRemix}
            status={statusOf('allowRemix')} onToggle={() => write('allowRemix')}/>
        </>
      )}
    </SetCard>
  )
}
