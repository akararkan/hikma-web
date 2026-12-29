/* /create/uploads — the full upload queue, including paused and failed jobs (Create-flow brief §5.5). */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { JobCard, JobDetailsSheet } from '../components/create/jobUi.jsx'
import { useJobs } from '../hooks/usePublish.js'
import { useCreateText } from '../lib/createStrings.js'
import { isActive, isTerminal } from '../lib/publish/states.js'
import { usePublisher } from '../hooks/usePublish.js'
import { Button } from '@/components/ui/button'
import { Page, PageHeader, EmptyState } from '@/components/nibras/kit'
import { BackButton } from './FollowRequestsPage.jsx'

export function UploadsPage() {
  const { t } = useCreateText()
  const nav = useNavigate()
  const jobs = useJobs()
  const pub = usePublisher()
  const [openId, setOpenId] = React.useState(null)
  const active = jobs.filter(j => isActive(j.state) || j.state === 'FAILED_FINAL')
  const finished = jobs.filter(j => !isActive(j.state) && j.state !== 'FAILED_FINAL')
  const open = jobs.find(j => j.id === openId) || null
  const saveData = typeof navigator !== 'undefined' && navigator.connection?.saveData === true
  const label = 'px-4 pb-2 pt-4 text-callout font-bold text-foreground sm:px-0'
  return (
    <Page>
      <PageHeader title={t('uploadsTitle')} subtitle={t('uploadsWifiNote') + (saveData ? ` ${t('uploadsSavedData')}` : '')}
        back={<BackButton label={t('back')} onClick={() => nav(-1)}/>}
        actions={finished.some(j => isTerminal(j.state) || j.state === 'FAILED_FINAL') && <Button type="button" variant="secondary" size="sm" className="h-9 cursor-pointer" onClick={() => pub?.manager.clearFinished()}>{t('clearFinished')}</Button>}/>
      {jobs.length === 0 && <EmptyState icon="upload" title={t('uploadsEmpty')} text={t('uploadsEmptySub')}/>}
      {/* The job cards are the Create flow's own component (create.css); only the frame around them is ported here. */}
      {active.length > 0 && <section aria-label={t('uploadsActive')}><h2 className={label}>{t('uploadsActive')}</h2><div className="cj-tracker px-4 sm:px-0">{active.map(j => <JobCard key={j.id} job={j} onOpen={setOpenId}/>)}</div></section>}
      {finished.length > 0 && <section aria-label={t('uploadsFinished')}><h2 className={label}>{t('uploadsFinished')}</h2><div className="cj-tracker px-4 sm:px-0">{finished.map(j => <JobCard key={j.id} job={j} onOpen={setOpenId}/>)}</div></section>}
      {open && <JobDetailsSheet job={open} onClose={() => setOpenId(null)}/>}
    </Page>
  )
}
export default UploadsPage
