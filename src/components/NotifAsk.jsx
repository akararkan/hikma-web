/* =========================================================
   Pre-permission sheet (brief §4): "Know when someone replies or sends you a message" — Allow / Not now. Only "Allow" opens the
   browser's own dialog (a user gesture, as Chrome and Safari require). It appears only after a meaningful moment fired by the app
   (`ika:notif-moment` with 'message' | 'follow' | 'post'), never at launch, and obeys the 14-day / 3-times rule in
   lib/notify/permission.js. Mounted once in Layout.
   ========================================================= */
/* eslint-disable react-refresh/only-export-components */
import { useEffect, useState } from 'react'
import { AppSheet } from './AppSheet.jsx'
import { Icon } from './ui.jsx'
import { permissionState, ensurePermission } from '../lib/desktopNotify.js'
import { shouldAsk, readStore, recordAsk } from '../lib/notify/permission.js'
import { useNscText } from '../lib/nscStrings.js'

export const NOTIF_MOMENT_EVENT = 'ika:notif-moment'

export function NotifAskHost() {
  const { t } = useNscText()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const on = (e) => {
      if (shouldAsk(e.detail, { browser: permissionState(), ...readStore() })) { recordAsk(); setOpen(true) }
    }
    window.addEventListener(NOTIF_MOMENT_EVENT, on)
    return () => window.removeEventListener(NOTIF_MOMENT_EVENT, on)
  }, [])
  if (!open) return null
  return (
    <AppSheet name="notif-ask" title={t('np.title')} detents={['fit']} onClose={() => setOpen(false)}>
      <div className="nsh-ask">
        <span className="nu-ic" aria-hidden="true"><Icon name="bell"/></span>
        <p>{t('np.sub')}</p>
        <div className="nu-acts">
          <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>{t('np.not_now')}</button>
          <button type="button" className="btn btn-primary" onClick={async () => { await ensurePermission(); setOpen(false) }}>{t('np.allow')}</button>
        </div>
      </div>
    </AppSheet>
  )
}

/** Fire a meaningful moment from anywhere (safe on the server and when nothing listens). */
export const notifMoment = (moment) => { try { window.dispatchEvent(new CustomEvent(NOTIF_MOMENT_EVENT, { detail: moment })) } catch { /* no window */ } }
