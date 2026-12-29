/* =========================================================
   Follow requests — /follow-requests (backend docs/privacy/PRIVATE_ACCOUNTS.md §5).

   Incoming: people waiting to follow a private account — Approve, Decline (they are not told), Approve all.
   Sent:     my own pending requests to private accounts — Cancel.
   Approving turns the request into a follower; the row then offers "Follow back" when the reader doesn't follow them.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Page, PageHeader, Pills, EmptyState, ListSkeleton } from '@/components/nibras/kit'
import { Avatar, Icon, showToast } from '../components/ui.jsx'
import { uiConfirm } from '../components/Dialog.jsx'
import { ErrorState } from '../components/states.jsx'
import { FollowButton } from '../components/FollowButton.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { api, errorText } from '../api/index.js'
import { assetUrl } from '../api/config.js'
import { requestRowFrom, pageOf } from '../lib/followRequests.js'
import { usePrivacyText } from '../lib/privacyStrings.js'
import { followRequestsChanged } from '../lib/followRequestsBadge.js'

export function FollowRequestsPage() {
  const navigate = useNavigate()
  const { user: me } = useAuth()
  const { t } = usePrivacyText()
  const [tab, setTab] = React.useState('INCOMING')
  const [rows, setRows] = React.useState(null)
  const [page, setPage] = React.useState(0)
  const [last, setLast] = React.useState(true)
  const [error, setError] = React.useState(null)
  const [busy, setBusy] = React.useState({})            // requesterId → true
  const [done, setDone] = React.useState({})            // requesterId → 'APPROVED' | 'DECLINED' | 'CANCELLED'
  const [tick, setTick] = React.useState(0)

  React.useEffect(() => {
    let alive = true
    setRows(null); setError(null); setPage(0); setDone({})
    const req = tab === 'INCOMING' ? api.users.followRequests({ page: 0, size: 20 }) : api.users.sentFollowRequests({ page: 0, size: 20 })
    req.then(r => { if (!alive) return; const p = pageOf(r); setRows(p.items.map(requestRowFrom)); setLast(p.last) })
      .catch(e => { if (alive) { setError(e); setRows([]) } })
    return () => { alive = false }
  }, [tab, tick])

  const loadMore = () => {
    const next = page + 1
    const req = tab === 'INCOMING' ? api.users.followRequests({ page: next, size: 20 }) : api.users.sentFollowRequests({ page: next, size: 20 })
    req.then(r => { const p = pageOf(r); setRows(xs => [...(xs || []), ...p.items.map(requestRowFrom)]); setLast(p.last); setPage(next) }).catch(() => {})
  }

  const act = async (row, kind) => {
    const id = row.id
    if (busy[id]) return
    setBusy(b => ({ ...b, [id]: true }))
    try {
      if (kind === 'approve') {
        const r = await api.users.approveFollowRequest(id)
        // The answer carries the viewer → requester state after approving (FOLLOWS_YOU → offer "Follow back").
        if (r?.followState) setRows(xs => (xs || []).map(x => (x.id === id ? { ...x, followState: r.followState } : x)))
      } else if (kind === 'decline') await api.users.declineFollowRequest(id)
      else await api.users.cancelFollowRequest(id).catch(e => { if (e?.status === 404 || e?.status === 405) return api.users.unfollow(id); throw e })
      setDone(d => ({ ...d, [id]: kind === 'approve' ? 'APPROVED' : kind === 'decline' ? 'DECLINED' : 'CANCELLED' }))
      if (tab === 'INCOMING') followRequestsChanged(-1)
    } catch (e) {
      if (e?.code === 'FOLLOW_REQUEST_NOT_FOUND') setDone(d => ({ ...d, [id]: 'GONE' }))
      else showToast(errorText(e), 'err')
    } finally { setBusy(b => ({ ...b, [id]: false })) }
  }

  const approveAll = async () => {
    if (!await uiConfirm({ title: t('approveAllTitle'), message: t('approveAllMsg'), confirmLabel: t('approveAll') })) return
    try {
      const r = await api.users.approveAllFollowRequests()
      showToast(t('approvedCount', { n: r?.approved ?? 0 }, r?.approved ?? 0))
      followRequestsChanged()
      setTick(n => n + 1)
    } catch (e) { showToast(errorText(e), 'err') }
  }

  const pending = (rows || []).filter(r => !done[r.id])

  const note = 'text-sm text-muted-foreground'

  return (
    <Page>
      <PageHeader title={t('requestsTitle')} subtitle={tab === 'INCOMING' ? t('requestsSubIn') : t('requestsSubSent')}
        back={<BackButton label={t('back')} onClick={() => navigate(-1)}/>}
        actions={tab === 'INCOMING' && pending.length > 1 && <Button type="button" size="sm" className="h-9 cursor-pointer [&_.ico]:size-4" onClick={approveAll}><Icon name="checks"/>{t('approveAll')}</Button>}>
        <Pills label={t('requestsTitle')} value={tab} onChange={setTab} items={[{ value: 'INCOMING', label: t('tabRequests') }, { value: 'SENT', label: t('tabSent') }]}/>
      </PageHeader>
      {rows == null ? <div role="status" aria-label={t('loading')}><ListSkeleton rows={5}/></div>
        : error ? <ErrorState message={errorText(error)} onRetry={() => setTick(n => n + 1)}/>
        : !rows.length ? <EmptyState icon="follow" title={tab === 'INCOMING' ? t('emptyIn') : t('emptySent')}
            text={tab === 'INCOMING' ? t('emptyInSub') : t('emptySentSub')}/>
        : (
          <ul>
            {rows.map(r => {
              const st = done[r.id]
              return (
                <li key={r.id} data-nb-row className={cn('flex min-h-16 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:-mx-3 sm:px-3', st && 'opacity-80')}>
                  <button type="button" className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg py-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => navigate(`/u/${r.id}`)}>
                    <Avatar size={48} src={r.avatarUrl ? assetUrl(r.avatarUrl) : undefined} initials={(r.name || r.handle || '?').slice(0, 1).toUpperCase()}/>
                    <span className="flex min-w-0 flex-col">
                      <b className="flex min-w-0 items-center gap-1 text-callout font-semibold text-foreground"><bdi dir="auto" className="truncate">{r.name}</bdi>{r.verified && <span className="flex-none text-link [&_.ico]:size-3.5"><Icon name="check" aria-label="Verified"/></span>}</b>
                      <span className="truncate text-sm text-muted-foreground"><bdi dir="ltr">@{r.handle}</bdi>{r.when ? ' · ' + r.when : ''}</span>
                    </span>
                  </button>
                  <div className="flex flex-none items-center gap-2" aria-live="polite">
                    {st === 'APPROVED' ? (
                      <>
                        <span className={note}>{t('approved')}</span>
                        {me?.id && <FollowButton userId={r.id} meId={me.id} seed={r.followState === 'FOLLOWS_YOU' || r.followState === 'NONE' || !r.followState ? 'FOLLOWS_YOU' : r.followState}/>}
                      </>
                    ) : st === 'DECLINED' ? <span className={note}>{t('declined')}</span>
                      : st === 'CANCELLED' ? <span className={note}>{t('requestCancelled')}</span>
                      : st === 'GONE' ? <span className={note}>{t('noLongerPending')}</span>
                      : tab === 'INCOMING' ? (
                        <>
                          <Button type="button" size="sm" className="h-9 cursor-pointer px-4 font-semibold" disabled={busy[r.id]} onClick={() => act(r, 'approve')}>{t('approve')}</Button>
                          <Button type="button" size="sm" variant="secondary" className="h-9 cursor-pointer px-4 font-semibold" disabled={busy[r.id]} onClick={() => act(r, 'decline')}>{t('decline')}</Button>
                        </>
                      ) : (
                        <Button type="button" size="sm" variant="secondary" className="h-9 cursor-pointer px-4 font-semibold" disabled={busy[r.id]} onClick={() => act(r, 'cancel')}>{t('cancelRequest')}</Button>
                      )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      {rows && rows.length > 0 && !last && <div className="mt-4 flex justify-center"><Button type="button" variant="secondary" className="cursor-pointer" onClick={loadMore}>{t('loadMore')}</Button></div>}
    </Page>
  )
}

/* The round back button the small pages put in their header (the kit's PageHeader takes it as `back`). */
export function BackButton({ label = 'Back', onClick }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className="-ms-2 grid size-11 flex-none cursor-pointer place-items-center rounded-full text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:size-10 [&_.ico]:size-5 rtl:[&_.ico]:-scale-x-100">
      <Icon name="chevleft"/>
    </button>
  )
}

export default FollowRequestsPage
