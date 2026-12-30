/* =========================================================
   Your activity — /activity (docs/activity-manage). Three tabs (Posts, Comments, Likes) with counts, and the power to CONTROL what is
   listed: sort, type and date filters with removable chips, a row menu, Select mode, bulk delete / unlike with a confirm (focus on
   Cancel) and an Undo toast. The old history page (watched reels, searches, the v1 log) lives on at /activity/log.

   Tabs are shadcn Tabs (arrow keys). The tab is in the address (?tab=comments) and the filters are remembered per tab while the page
   is open. A comment delete is held for the 10 s Undo window and sent after it (or when this page is left, `pagehide` included).
   ========================================================= */
import React from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Page, PageHeader } from '@/components/nibras/kit'
import { Icon } from '../components/ui.jsx'
import { ManagePanel } from '../components/activity/ManagePanel.jsx'
import { RecentlyDeletedLink } from '../components/postActions/RecentlyDeletedLink.jsx'
import { api } from '../api/index.js'
import { MANAGE_TABS } from '../api/activityManage.js'
import { useActivityText } from '../lib/activityManageStrings.js'
import { defaultFiltersByTab } from '../lib/activityManage/filters.js'
import { formatCount } from '../lib/activityManage/list.js'
import { createActivityFlow } from '../lib/activityManage/runtime.js'
import { onPostEvents } from '../lib/postActions/bus.js'

const CommentEditDialog = React.lazy(() => import('../components/activity/CommentEditDialog.jsx'))

const ROW = 'flex min-h-16 items-center gap-3 px-4 py-2.5 sm:px-3'
const TILE = 'grid size-11 flex-none place-items-center rounded-lg bg-accent text-accent-foreground [&_.ico]:size-5'
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function ActivityManagePage() {
  const t = useActivityText()
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab')
  const [tab, setTab] = React.useState(MANAGE_TABS.includes(asked) ? asked : 'posts')
  const [filtersByTab, setFiltersByTab] = React.useState(defaultFiltersByTab)
  const [summary, setSummary] = React.useState(null)             // null until the first answer (or when it failed)

  const refreshSummary = React.useCallback(async () => {
    try { setSummary(await api.activityManage.summary()) } catch { /* the tabs just show their names */ }
  }, [])
  React.useEffect(() => { refreshSummary() }, [refreshSummary])

  /* ONE flow for the page. It talks to the list on show through `bridge.current` (the open panel registers itself there) and
     refreshes the counts through `bridge.counts`. */
  const [{ flow, bridge }] = React.useState(() => {
    let counts = null
    const b = { current: null, setCounts: (fn) => { counts = fn }, counts: () => counts?.() }
    return {
      bridge: b,
      flow: createActivityFlow({
        removeRows: (keys) => b.current?.removeRows(keys),
        restoreRows: (rows) => b.current?.restoreRows(rows),
        refresh: () => b.current?.refresh(),
        counts: () => b.counts(),
      }),
    }
  })
  React.useEffect(() => { bridge.setCounts(refreshSummary) }, [bridge, refreshSummary])

  /* The page is being left (another route, a closed tab): what waits in an Undo window is sent now. */
  React.useEffect(() => {
    const bye = () => { flow.flushPending({ keepalive: true }) }
    window.addEventListener('pagehide', bye)
    return () => { window.removeEventListener('pagehide', bye); flow.flushPending() }
  }, [flow])

  /* A post deleted or restored through the post's own flow (the row menu, the post page) changes the counts. */
  React.useEffect(() => onPostEvents({ deleted: () => bridge.counts(), restored: () => bridge.counts() }), [bridge])

  const [editing, setEditing] = React.useState(null)

  const changeTab = (next) => {
    if (!MANAGE_TABS.includes(next) || next === tab) return
    flow.flushPending()                                        // leaving a tab sends what waits (a comment delete must not reappear)
    setTab(next)
    setParams({ tab: next }, { replace: true })
  }
  const setFilters = React.useCallback((f) => setFiltersByTab(all => ({ ...all, [tab]: f })), [tab])

  const count = (name) => (summary ? formatCount(summary[name], summary.cap) : '')
  const full = (name) => (summary ? String(summary[name]) : '')

  return (
    <Page>
      <Tabs value={tab} onValueChange={changeTab} className="gap-0">
        <PageHeader title={t('activity.title')} subtitle={t('activity.subtitle')} className="pb-0">
          <TabsList variant="line" aria-label={t('activity.tabs')} className="group-data-[orientation=horizontal]/tabs:h-12 w-full justify-start gap-1 overflow-x-auto px-4 sm:px-0">
            {MANAGE_TABS.map(name => (
              <TabsTrigger key={name} value={name} data-tab={name}
                aria-label={summary ? t('activity.countLabel', { name: t(`activity.${name}`), count: full(name) }) : t(`activity.${name}`)}
                className="h-11 flex-none cursor-pointer px-4 text-callout">
                <span>{t(`activity.${name}`)}</span>
                {summary && <span className="text-xs tabular-nums text-muted-foreground" aria-hidden="true">{count(name)}</span>}
              </TabsTrigger>
            ))}
          </TabsList>
        </PageHeader>

        {MANAGE_TABS.map(name => (
          <TabsContent key={name} value={name} className="pt-3">
            {name === tab && (
              <ManagePanel key={name} tab={name} filters={filtersByTab[name]} onFilters={setFilters} flow={flow} uiRef={bridge} onEditComment={setEditing}/>
            )}
          </TabsContent>
        ))}
      </Tabs>

      {editing && (
        <React.Suspense fallback={null}>
          <CommentEditDialog row={editing} onClose={() => setEditing(null)} onGone={(row) => { bridge.current?.removeRows([row.key]); bridge.counts() }}
            onSaved={(row, text) => { bridge.current?.replaceRow(row.key, { text, comment: row.comment ? { ...row.comment, text } : row.comment, editedAt: new Date().toISOString() }) }}/>
        </React.Suspense>
      )}

      <nav aria-label={t('activity.title')} className="mt-8 border-t border-border pt-2">
        <RecentlyDeletedLink rowClass={ROW} tileClass={TILE}/>
        <Link to="/activity/log" data-activity-log-link className={cn(ROW, 'cursor-pointer text-start hover:bg-muted/60', FOCUS)}>
          <span className={TILE}><Icon name="clock"/></span>
          <span className="flex min-w-0 flex-1 flex-col"><b className="text-callout font-semibold text-foreground">{t('activity.fullLog')}</b><span className="truncate text-sm text-muted-foreground">{t('activity.fullLogHint')}</span></span>
          <span className="text-muted-foreground [&_.ico]:size-4 rtl:[&_.ico]:-scale-x-100"><Icon name="chevright"/></span>
        </Link>
      </nav>
    </Page>
  )
}

export default ActivityManagePage
