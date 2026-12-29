/* /create/drafts — saved drafts, newest first (Create-flow brief §3.3, §8.30): reopen with their files, delete one or all.
   A draft whose files were removed from storage still opens; the missing items are marked. */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Page, PageHeader, EmptyState } from '@/components/nibras/kit'
import { Icon } from '../components/ui.jsx'
import { BackButton } from './FollowRequestsPage.jsx'
import { uiConfirm } from '../components/Dialog.jsx'
import { usePublisher } from '../hooks/usePublish.js'
import { useCreateText } from '../lib/createStrings.js'
import { DRAFTS_CHANGED, draftsChanged } from '../lib/create/openCreate.js'
import { flowRoute, firstStep } from '../lib/create/flow.js'
import { uiLang } from '../lib/uiLang.js'

const KIND_ICON = { POST: 'image', REEL: 'reels', STORY: 'compose' }
const KIND_KEY = { POST: 'createPost', REEL: 'createReel', STORY: 'createStory' }

function when(ts) {
  try {
    const diff = Math.round((ts - Date.now()) / 60000)
    const rtf = new Intl.RelativeTimeFormat(uiLang() === 'kmr' ? 'ku' : uiLang(), { numeric: 'auto' })
    if (Math.abs(diff) < 60) return rtf.format(diff, 'minute')
    if (Math.abs(diff) < 1440) return rtf.format(Math.round(diff / 60), 'hour')
    return rtf.format(Math.round(diff / 1440), 'day')
  } catch { return '' }
}

export function DraftsPage() {
  const { t } = useCreateText()
  const nav = useNavigate()
  const pub = usePublisher()
  const [list, setList] = React.useState(() => pub?.drafts.list() ?? [])
  React.useEffect(() => {
    const read = () => setList(pub?.drafts.list() ?? [])
    read()
    window.addEventListener(DRAFTS_CHANGED, read)
    return () => window.removeEventListener(DRAFTS_CHANGED, read)
  }, [pub])

  const open = (d) => { pub.drafts.setActiveFlow(d.kind, d.draftId); nav(flowRoute(d.kind, d.step && d.step !== 'undefined' ? d.step : firstStep(d.kind))) }
  const del = async (d) => { await pub.drafts.remove(d.draftId); draftsChanged() }
  const delAll = async () => { if (await uiConfirm({ title: t('draftsDeleteAll'), message: t('draftsTitle'), confirmLabel: t('deleteItem'), danger: true })) { await pub.drafts.clearAll(); draftsChanged() } }

  return (
    <Page>
      <PageHeader title={t('draftsTitle')} subtitle={t('draftsCount', { n: list.length }, list.length)}
        back={<BackButton label={t('back')} onClick={() => nav(-1)}/>}
        actions={list.length > 0 && <Button type="button" variant="ghost" size="sm" className="h-9 cursor-pointer text-danger hover:bg-danger-soft hover:text-danger" onClick={delAll}>{t('draftsDeleteAll')}</Button>}/>
      {list.length === 0 ? (
        <EmptyState icon="compose" title={t('draftsEmpty')} text={t('draftsEmptySub')}/>
      ) : (
        <ul>
          {list.map(d => {
            const missing = (d.items || []).filter(i => !i.blobKey).length
            return (
              <li key={d.draftId} data-nb-row className="flex min-h-16 items-center gap-3 px-4 py-2.5 sm:-mx-3 sm:px-3">
                <span className="grid size-11 flex-none place-items-center rounded-lg bg-accent text-accent-foreground [&_.ico]:size-5" aria-hidden="true"><Icon name={KIND_ICON[d.kind] || 'image'}/></span>
                <div className="flex min-w-0 flex-1 flex-col">
                  <b dir="auto" className="truncate text-callout font-semibold text-foreground">{(d.caption || d.storyText || '').trim().slice(0, 60) || t('draftsUntitled')}</b>
                  <span className="line-clamp-2 text-sm text-muted-foreground">{t(KIND_KEY[d.kind] || 'createPost')} · {t('draftsItems', { n: (d.items || []).length }, (d.items || []).length)}{missing ? ` · ${t('draftsMissing', { n: missing }, missing)}` : ''} · {when(d.updatedAt)}</span>
                </div>
                <Button type="button" size="sm" className="h-9 cursor-pointer px-4 font-semibold" onClick={() => open(d)}>{t('draftsContinue')}</Button>
                <button type="button" aria-label={t('draftsDelete')} title={t('draftsDelete')} onClick={() => del(d)}
                  className="-me-2 grid size-11 flex-none cursor-pointer place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:size-9 [&_.ico]:size-4"><Icon name="trash"/></button>
              </li>
            )
          })}
        </ul>
      )}
    </Page>
  )
}
export default DraftsPage
