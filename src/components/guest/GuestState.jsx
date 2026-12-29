/* The states every public screen shares (docs/guest/BRIEF.md E1, E19, E27): loading, the ONE "not available" screen, "No connection" with
   Retry, "Please wait N seconds" (the server's Retry-After), and a plain failure. Square card; buttons keep the app's radius. */
import React from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { NotAvailable } from './NotAvailable.jsx'
import { useGuestText, waitMessage } from '../../lib/guestStrings.js'

/** A counting-down "Please wait N seconds" that offers Retry when it reaches zero. */
function Wait({ seconds, onRetry }) {
  const { t, lang } = useGuestText()
  const [left, setLeft] = React.useState(Math.max(1, Math.ceil(seconds || 5)))
  React.useEffect(() => {
    if (left <= 0) return undefined
    const id = setTimeout(() => setLeft(n => n - 1), 1000)
    return () => clearTimeout(id)
  }, [left])
  return (
    <div className="nb mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-card border border-border bg-card p-6 text-center" role="status">
      <p className="text-base font-semibold text-foreground">{waitMessage(Math.max(1, left), lang)}</p>
      <Button type="button" className="h-11 cursor-pointer px-6 font-semibold" disabled={left > 0} onClick={onRetry}>{t('net.retry')}</Button>
    </div>
  )
}

export function GuestState({ state, error, onRetry, rows = 3 }) {
  const { t } = useGuestText()
  if (state === 'loading') {
    return (
      <div className="flex flex-col gap-3 p-4" role="status" aria-busy="true" aria-label={t('info.loading')}>
        {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-40 w-full rounded-card"/>)}
      </div>
    )
  }
  if (state === 'unavailable') return <NotAvailable/>
  if (state === 'wait') return <Wait seconds={error?.retryAfterSeconds} onRetry={onRetry}/>
  const offline = state === 'offline'
  return (
    <div className="nb mx-auto flex w-full max-w-md flex-col items-center gap-3 rounded-card border border-border bg-card p-6 text-center" role="alert">
      <h2 className="text-lg font-semibold text-foreground">{offline ? t('net.offline') : t('net.failed')}</h2>
      {offline && <p className="text-sm text-muted-foreground">{t('net.offlineBody')}</p>}
      <Button type="button" className="h-11 cursor-pointer px-6 font-semibold" onClick={onRetry}>{t('net.retry')}</Button>
    </div>
  )
}
