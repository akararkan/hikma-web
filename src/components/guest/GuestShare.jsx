/* The visitor's share sheet. Sharing a LINK is open to everyone (copy, the system share sheet); "send to a friend in Nibras" needs an account
   and opens the gate. Same entry point as members (openShare), so every Share button on every screen keeps working.
   Nothing is recorded: no share count is bumped for a visitor. Square (rounded-dialog token), logical classes only. */
import React from 'react'
import { Button } from '@/components/ui/button'
import { Icon, showToast } from '../ui.jsx'
import { registerShareHost } from '../ShareSheet.jsx'
import { GuestSheet } from './GuestSheet.jsx'
import { shareUrlFor } from '../../lib/guest/shareUrl.js'
import { requireAccount } from '../../lib/guest/requireAccount.js'
import { useGuestText } from '../../lib/guestStrings.js'

export function GuestShareHost() {
  const { t } = useGuestText()
  const [sheet, setSheet] = React.useState(null)
  React.useEffect(() => registerShareHost((s) => setSheet(s)), [])
  if (!sheet) return null
  const url = shareUrlFor(sheet)
  const close = () => setSheet(null)
  const copy = () => { navigator.clipboard?.writeText(url).then(() => showToast(t('share.copied'))).catch(() => {}); close() }
  const via = () => {
    if (typeof navigator !== 'undefined' && navigator.share) navigator.share({ title: sheet.title || 'Nibras', url }).catch(() => {})
    else copy()
    close()
  }
  const toFriend = (e) => {
    const opener = e.currentTarget
    const id = String(sheet.id)
    const kind = sheet.contentType === 'REEL' ? 'reel' : 'post'
    close()
    requireAccount('share_to_chat', { kind, id }, { opener })
  }
  const canNative = typeof navigator !== 'undefined' && !!navigator.share
  return (
    <GuestSheet open onOpenChange={(o) => { if (!o) close() }} title={t('share.title')}>
      <div className="flex flex-col gap-2 pb-2">
        <Button type="button" variant="secondary" className="h-11 cursor-pointer justify-start gap-3 font-semibold" onClick={copy}><Icon name="link"/>{t('share.copy')}</Button>
        {canNative && <Button type="button" variant="secondary" className="h-11 cursor-pointer justify-start gap-3 font-semibold" onClick={via}><Icon name="share"/>{t('share.via')}</Button>}
        <Button type="button" variant="secondary" className="h-11 cursor-pointer justify-start gap-3 font-semibold" onClick={toFriend}><Icon name="send"/>{t('share.toFriend')}</Button>
      </div>
    </GuestSheet>
  )
}
