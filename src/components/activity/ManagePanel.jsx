/* =========================================================
   Your activity: the body of one tab (Posts, Comments or Likes). The filter row, the Select mode bars, the rows grouped by
   month, cursor paging, and the empty / loading / error / offline states (BRIEF 4.1, 4.3, 9 AC12). It is mounted for the open tab
   only, so a tab change drops the list and the picks together (E4); the filters live one level up and are remembered.
   Every delete / unlike goes through the ONE flow (lib/activityManage/flow.js); this file never calls the API for those itself.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/nibras/kit'
import { Icon } from '../ui.jsx'
import { SortMenu, TypeMenu, DatesMenu, FilterChips } from './ManageFilters.jsx'
import { ManageRow } from './ManageRow.jsx'
import { useAuth } from '../../context/AuthContext.jsx'
import { useActivityText } from '../../lib/activityManageStrings.js'
import { filterKey, hasActiveFilters, clearFilters } from '../../lib/activityManage/filters.js'
import { groupByMonth } from '../../lib/activityManage/list.js'
import { selectionReducer, initialSelection, pickedRows, allPicked, MAX_SELECT } from '../../lib/activityManage/selection.js'
import { openPath } from '../../lib/activityManage/bulk.js'
import { useManageList } from '../../lib/activityManage/useManageList.js'
import { useListSync } from '../../lib/postActions/useListSync.js'
import { deletePost, openPostEdit } from '../../lib/postActions/runtime.js'

const noopSet = () => {}
const locale = () => (typeof document !== 'undefined' && document.documentElement.lang) || undefined

function useOnline() {
  const [on, setOn] = React.useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
  React.useEffect(() => {
    const a = () => setOn(true), b = () => setOn(false)
    window.addEventListener('online', a); window.addEventListener('offline', b)
    return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b) }
  }, [])
  return on
}

function RowsSkeleton({ label }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="flex flex-col">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-border px-4 py-3 sm:px-2">
          <Skeleton className="size-14 flex-none rounded-card"/>
          <div className="flex min-w-0 flex-1 flex-col gap-2"><Skeleton className="h-3.5 w-4/5"/><Skeleton className="h-3 w-2/5"/></div>
        </div>
      ))}
    </div>
  )
}

export function ManagePanel({ tab, filters, onFilters, flow, uiRef, onEditComment }) {
  const t = useActivityText()
  const navigate = useNavigate()
  const { user } = useAuth()
  const online = useOnline()
  const list = useManageList(tab, filters, { filterId: filterKey(tab, filters), hidden: () => flow.pendingKeys() })
  const { items, status, cursor, more, loadMore, load, refresh, removeRows, restoreRows, replaceRow, setItems } = list
  const [sel, dispatch] = React.useReducer(selectionReducer, undefined, initialSelection)
  const rowKeys = React.useMemo(() => items.filter(r => r.canDelete !== false).map(r => r.key), [items])

  /* The page's flow talks to the list on show through this handle. */
  React.useEffect(() => {
    /* A comment batch that settles after a tab change must not put its rows into another tab's list. */
    const handle = { removeRows, restoreRows: (rows) => restoreRows(rows.filter(r => r.tab === tab)), refresh, replaceRow }
    uiRef.current = handle
    return () => { if (uiRef.current === handle) uiRef.current = null }
  }, [uiRef, tab, removeRows, restoreRows, refresh, replaceRow])

  /* A post deleted or restored somewhere else (the row menu's single delete, the post page) leaves and returns here at once. */
  useListSync(tab === 'posts' ? setItems : noopSet, { idOf: (x) => x?.id })

  /* Rows that left the list drop out of the picks; rows that arrive later are never picked for the person (E5). */
  React.useEffect(() => { dispatch({ type: 'reconcile', keys: rowKeys }) }, [rowKeys])
  React.useEffect(() => { if (!sel.capped) return undefined; const id = setTimeout(() => dispatch({ type: 'uncap' }), 5000); return () => clearTimeout(id) }, [sel.capped])

  /* Auto-load the next page when the end of the list is near; the "Load more" button below stays for keyboards and fallbacks. */
  const sentinel = React.useRef(null)
  React.useEffect(() => {
    const el = sentinel.current
    if (!el || !cursor || status !== 'ok' || more !== 'idle' || typeof IntersectionObserver === 'undefined') return undefined
    const io = new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) loadMore() }, { rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [cursor, status, more, items.length, loadMore])

  const act = React.useCallback((id, row) => {
    switch (id) {
      case 'open': { const to = openPath(row, user?.id); if (to) navigate(to); break }
      case 'edit': if (row.tab === 'posts') openPostEdit({ id: row.id }); else onEditComment(row); break
      case 'audience': openPostEdit({ id: row.id }); break
      case 'delete':
        if (row.tab === 'posts' && row.kind !== 'story') deletePost({ id: row.id })          // the post's own flow: confirm, Undo, the same toast
        else flow.run(row.tab, [row])
        break
      case 'unlike': flow.run('likes', [row], { confirm: false }); break
      case 'remove': flow.run(row.tab, [row], { confirm: false, plain: true }); break
      default: break
    }
  }, [flow, navigate, onEditComment, user?.id])

  const toggle = React.useCallback((row) => dispatch({ type: 'toggle', key: row.key }), [])
  const picked = pickedRows(sel, items)
  const everything = allPicked(sel, rowKeys)

  const runBulk = async () => {
    if (!picked.length) return
    const out = await flow.run(tab, picked)
    if (out.status !== 'cancelled' && out.status !== 'busy') dispatch({ type: 'exit' })
  }

  const filtered = hasActiveFilters(tab, filters)
  const groups = React.useMemo(() => groupByMonth(items, locale()), [items])
  const setF = (patch) => onFilters({ ...filters, ...patch })
  const listLabel = t(`activity.${tab}`)

  return (
    <div data-manage-panel={tab}>
      {sel.on ? (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-2 sm:px-0" data-select-bar>
          <Button type="button" variant="ghost" className="h-10 cursor-pointer" onClick={() => dispatch({ type: 'exit' })}>{t('activity.cancel')}</Button>
          <span className="min-w-0 flex-1 text-callout font-semibold text-foreground" aria-live="polite" data-selected-count>{t('activity.selected', { count: sel.keys.length })}</span>
          <Button type="button" variant="secondary" className="h-10 cursor-pointer" onClick={() => dispatch(everything ? { type: 'none' } : { type: 'all', keys: rowKeys })}>
            {everything ? t('activity.deselectAll') : t('activity.selectAll')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 px-4 pb-2 sm:px-0">
          <SortMenu value={filters.sort} onChange={(v) => setF({ sort: v })}/>
          <TypeMenu tab={tab} value={filters.type} onChange={(v) => setF({ type: v })}/>
          <DatesMenu range={filters.range} onChange={(r) => setF({ range: r })}/>
          <Button type="button" variant="outline" className="ms-auto h-11 cursor-pointer sm:h-9" disabled={status !== 'ok' || !items.length} onClick={() => dispatch({ type: 'enter' })}>
            <Icon name="checks" className="xs"/>{t('activity.select')}
          </Button>
        </div>
      )}
      {sel.on && sel.capped && <p role="status" className="px-4 pb-2 text-sm font-medium text-foreground sm:px-0" data-cap-message>{t('activity.limit100')}</p>}
      {!sel.on && <FilterChips tab={tab} filters={filters} onChange={onFilters}/>}
      {!online && items.length > 0 && <p role="status" className="mx-4 mb-2 rounded-card bg-muted px-3 py-2 text-sm text-muted-foreground sm:mx-0" data-offline-banner>{t('activity.offlineBanner')}</p>}

      {status === 'loading' ? <RowsSkeleton label={t('activity.loading')}/>
        : status === 'error' ? (
          <div role="alert" className="flex flex-col items-center gap-3 px-6 py-14 text-center" data-load-error>
            <p className="text-callout text-foreground">{!online ? t('activity.offline') : t('activity.loadFailed')}</p>
            <Button type="button" variant="secondary" className="cursor-pointer" onClick={() => load()}>{t('activity.retry')}</Button>
          </div>
        ) : !items.length ? (
          filtered
            ? <EmptyState icon="filter" title={t('activity.noMatch')} text={t('activity.noMatchText')} action={<Button type="button" variant="secondary" className="cursor-pointer" onClick={() => onFilters(clearFilters(filters))}>{t('activity.clearFilters')}</Button>}/>
            : <EmptyState icon={tab === 'likes' ? 'heart' : tab === 'comments' ? 'comment' : 'compose'} title={t('activity.empty')} text={t(`activity.empty${tab.charAt(0).toUpperCase()}${tab.slice(1)}`)}
                action={<Button type="button" className="cursor-pointer" onClick={() => navigate('/home')}>{t('activity.emptyAction')}</Button>}/>
        ) : (
          <>
            {groups.map(g => (
              <section key={g.key} aria-label={g.label || undefined}>
                {g.label && <h2 className="bg-background px-4 pb-1.5 pt-4 text-callout font-bold text-foreground sm:px-2">{g.label}</h2>}
                <ul aria-label={`${listLabel}${g.label ? `, ${g.label}` : ''}`} className="m-0 list-none p-0">
                  {g.rows.map(r => <ManageRow key={r.key} row={r} selecting={sel.on} selected={sel.keys.includes(r.key)} onToggle={toggle} onAction={act} selfId={user?.id} locale={locale()}/>)}
                </ul>
              </section>
            ))}
            {cursor && (
              <div className="mt-4 flex flex-col items-center gap-2" ref={sentinel}>
                {more === 'error' && <p role="alert" className="text-sm text-muted-foreground">{!online ? t('activity.offline') : t('activity.moreFailed')}</p>}
                <Button type="button" variant="secondary" className="cursor-pointer" disabled={more === 'loading'} onClick={loadMore}>
                  {more === 'loading' ? t('activity.loadingMore') : more === 'error' ? t('activity.retry') : t('activity.loadMore')}
                </Button>
              </div>
            )}
          </>
        )}

      {sel.on && (
        <div role="region" aria-label={t('activity.bulkBar')} data-bulk-bar
          className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 mt-4 flex items-center justify-between gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:bottom-4 sm:rounded-card sm:border sm:px-3">
          <span className="text-sm text-muted-foreground">{t('activity.selected', { count: sel.keys.length })}{sel.keys.length >= MAX_SELECT ? ` \u00b7 ${t('activity.limit100')}` : ''}</span>
          {tab === 'likes'
            ? <Button type="button" variant="secondary" className="h-11 min-w-28 cursor-pointer" disabled={!picked.length} onClick={runBulk} data-bulk-action="unlike"><Icon name="heart" className="xs"/>{t('activity.unlike')}</Button>
            : <Button type="button" variant="destructive" className="h-11 min-w-28 cursor-pointer" disabled={!picked.length} onClick={runBulk} data-bulk-action="delete"><Icon name="trash" className="xs"/>{t('activity.delete')}</Button>}
        </div>
      )}
    </div>
  )
}

export default ManagePanel
