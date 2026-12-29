/* =========================================================
   Recently deleted — /activity/deleted (Settings → Your activity → Recently deleted, docs/post-actions BRIEF 4.3 step 4).
   The posts the person deleted in the last 30 days: a thumbnail, the kind, the days left, Restore and Delete forever (with a
   confirm). No caption text is ever listed. States: loading, empty, error with retry, and a calm "not available" when the
   server has no such feature (a 404).
   ========================================================= */
import React from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Page, PageHeader, EmptyState, ListSkeleton } from '@/components/nibras/kit'
import { ErrorState } from '../components/states.jsx'
import { Icon, showToast } from '../components/ui.jsx'
import { BackButton } from './FollowRequestsPage.jsx'
import { api } from '../api/index.js'
import { isNotFound, isOffline, isRateLimited } from '../api/errors.js'
import { askAlert } from '../lib/postActions/alerts.js'
import { emitPostRestored } from '../lib/postActions/bus.js'
import { setDeletedKnown } from '../lib/postActions/deletedSupport.js'
import { daysLeft, editedTimeText } from '../lib/postActions/format.js'
import { usePostActionText, daysLeftText } from '../lib/postActionStrings.js'
import { useBusy } from '../lib/update/useBusy.js'

const TYPE_ICON = { REEL: 'video', VIDEO: 'video', IMAGE: 'image', EMBEDDED: 'image', REPOST: 'repost', VOICE_POST: 'mic', VOICE: 'mic', TEXT: 'doc' }
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

function Row({ item, busy, onRestore, onForever, t }) {
  const left = daysLeft(item.purgeAfter)
  const kind = t(`post.type.${item.type}`) || t('post.type.OTHER')
  return (
    <li data-nb-row data-deleted-id={item.id} className="flex min-h-20 flex-wrap items-center gap-3 border-b border-border bg-background px-4 py-3 sm:px-2">
      <span className="grid size-16 flex-none place-items-center overflow-hidden rounded-card bg-muted text-muted-foreground [&_.ico]:size-6" aria-hidden="true">
        {item.thumbnail ? <img src={item.thumbnail} alt="" className="size-full object-cover" loading="lazy"/> : <Icon name={TYPE_ICON[item.type] || 'doc'}/>}
      </span>
      <span className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
        <b className="truncate text-callout font-semibold text-foreground">{kind}</b>
        {item.deletedAt && <span className="truncate text-sm text-muted-foreground">{t('post.deletedOn', { date: editedTimeText(item.deletedAt) })}</span>}
        {left != null && <span className={cn('text-sm', left <= 3 ? 'font-medium text-danger' : 'text-muted-foreground')}>{daysLeftText(left)}</span>}
      </span>
      <span className="flex flex-none flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" disabled={busy} className={cn('h-10 cursor-pointer', FOCUS)} onClick={() => onRestore(item)} aria-label={`${t('post.restore')}: ${kind}`}>{t('post.restore')}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => onForever(item)} aria-label={`${t('post.deleteForever')}: ${kind}`}
          className={cn('h-10 cursor-pointer text-danger hover:bg-danger-soft hover:text-danger', FOCUS)}>{t('post.deleteForever')}</Button>
      </span>
    </li>
  )
}

export function RecentlyDeletedPage() {
  const t = usePostActionText()
  const [items, setItems] = React.useState(null)       // null = loading
  const [cursor, setCursor] = React.useState(null)
  const [state, setState] = React.useState('loading')  // loading | ok | error | missing
  const [err, setErr] = React.useState(null)
  const [more, setMore] = React.useState(false)
  const [working, setWorking] = React.useState(() => new Set())
  const guard = React.useRef(new Set())
  useBusy('post-restore', working.size > 0)

  const load = React.useCallback(async () => {
    setState('loading'); setErr(null)
    try {
      const page = await api.posts.deletedList({ limit: 20 })
      setItems(page.items); setCursor(page.nextCursor); setState('ok'); setDeletedKnown(true)
    } catch (e) {
      if (isNotFound(e)) { setDeletedKnown(false); setState('missing') }
      else { setErr(e); setState('error') }
    }
  }, [])
  React.useEffect(() => { load() }, [load])

  const loadMore = async () => {
    if (!cursor || more) return
    setMore(true)
    try {
      const page = await api.posts.deletedList({ cursor, limit: 20 })
      setItems(prev => { const seen = new Set((prev || []).map(x => String(x.id))); return [...(prev || []), ...page.items.filter(x => !seen.has(String(x.id)))] })
      setCursor(page.nextCursor)
    } catch { showToast(t('post.recentlyDeletedFailed'), 'err') }
    finally { setMore(false) }
  }

  const mark = (id, on) => setWorking(s => { const n = new Set(s); on ? n.add(id) : n.delete(id); return n })
  const drop = (id) => setItems(prev => (prev || []).filter(x => String(x.id) !== String(id)))

  const restore = async (item) => {
    if (guard.current.has(item.id)) return                    // one request per post, however many clicks
    guard.current.add(item.id); mark(item.id, true)
    try {
      const post = await api.posts.restore(item.id)
      drop(item.id)
      emitPostRestored({ id: item.id, post })
      showToast(t('post.restored'))
    } catch (e) {
      if (isNotFound(e)) { drop(item.id); showToast(t('post.unavailable'), 'err') }
      else showToast(isOffline(e) ? t('post.offline') : isRateLimited(e) ? t('post.slow') : t('post.restoreFailed'), 'err')
    } finally { guard.current.delete(item.id); mark(item.id, false) }
  }

  const forever = async (item) => {
    if (guard.current.has(item.id)) return
    guard.current.add(item.id)
    try {
      const ok = await askAlert({ title: t('post.deleteForeverTitle'), message: t('post.deleteForeverBody'), confirmLabel: t('post.deleteForever'), cancelLabel: t('post.cancel'), danger: true })
      if (!ok) return
      mark(item.id, true)
      const before = items
      drop(item.id)
      try { await api.posts.purgeDeleted(item.id); showToast(t('post.deletedForever')) }
      catch (e) {
        if (!isNotFound(e)) { setItems(before); showToast(isOffline(e) ? t('post.offline') : t('post.deleteForeverFailed'), 'err') }
      }
    } finally { guard.current.delete(item.id); mark(item.id, false) }
  }

  return (
    <Page>
      <PageHeader back={<BackButton/>} title={t('post.recentlyDeleted')} subtitle={state === 'missing' ? undefined : t('post.recentlyDeletedIntro')}/>
      {state === 'loading' ? <div role="status" aria-label={t('post.loading')}><ListSkeleton rows={4}/></div>
        : state === 'missing' ? <EmptyState icon="trash" title={t('post.recentlyDeleted')} text={t('post.unavailable')}/>
        : state === 'error' ? <ErrorState message={isOffline(err) ? t('post.offline') : t('post.recentlyDeletedFailed')} onRetry={load}/>
        : !items.length ? <EmptyState icon="trash" title={t('post.recentlyDeletedNone')} text={t('post.recentlyDeletedEmpty')}/>
        : (
          <>
            <ul aria-label={t('post.recentlyDeleted')} className="m-0 list-none p-0">
              {items.map(it => <Row key={it.id} item={it} busy={working.has(it.id)} t={t} onRestore={restore} onForever={forever}/>)}
            </ul>
            {cursor && <div className="mt-4 flex justify-center"><Button type="button" variant="secondary" className="cursor-pointer" disabled={more} onClick={loadMore}>{more ? t('post.loading') : t('post.loadMore')}</Button></div>}
          </>
        )}
    </Page>
  )
}

export default RecentlyDeletedPage
