/* =========================================================
   My decisions — Settings → Safety (docs/moderation/DESIGN.md §5, BRIEF 4.4). The last 30 days of checks on the person's OWN writing, with
   "Ask for a review" where an appeal is possible and the plain answer once there is one. No text, no word, no reason, no score.
   An older server answers 404: the panel says "nothing here" and never an error the person cannot act on.
   ========================================================= */
import React from 'react'
import { Button } from '@/components/ui/button'
import { Icon, showToast } from '../ui.jsx'
import { SetCard, Skeleton, EmptyState, ErrorState, fmtWhen } from '../settings/shared.jsx'
import { api } from '../../api/index.js'
import { askAppeal } from '../../lib/textmod/hosts.js'
import { decisionPage, decisionTitle, appealAnswer, appealChip, canAskReview } from '../../lib/textmod/decisions.js'
import { useTextmodText } from '../../lib/textmodStrings.js'

export function MyDecisionsPanel() {
  const { t } = useTextmodText()
  const [rows, setRows] = React.useState(null)
  const [next, setNext] = React.useState(null)
  const [error, setError] = React.useState(false)
  const [busy, setBusy] = React.useState(false)

  const load = React.useCallback(() => {
    setError(false); setRows(null)
    let alive = true
    api.textmod.myDecisions({ limit: 30 })
      .then(res => { if (alive) { const p = decisionPage(res); setRows(p.rows); setNext(p.next) } })
      .catch(e => { if (!alive) return; if ([404, 405, 501].includes(e?.status)) { setRows([]); setNext(null) } else { setError(true); setRows([]) } })
    return () => { alive = false }
  }, [])
  React.useEffect(load, [load])

  const more = () => {
    if (busy || !next) return
    setBusy(true)
    api.textmod.myDecisions({ limit: 30, cursor: next })
      .then(res => { const p = decisionPage(res); setRows(cur => [...(cur || []), ...p.rows]); setNext(p.next) })
      .catch(() => showToast(t('ui.decisionsFailed'), 'err'))
      .finally(() => setBusy(false))
  }

  const ask = async (row) => {
    const res = await askAppeal({ decisionId: row.id })
    if (res?.sent) setRows(cur => (cur || []).map(r => (r.id === row.id ? { ...r, appeal: 'open' } : r)))
  }

  return (
    <SetCard id="decisions" icon="shield" title={t('ui.decisionsTitle')} sub={t('ui.decisionsIntro')}>
      {rows === null ? (
        <Skeleton rows={3}/>
      ) : error ? (
        <ErrorState message={t('ui.decisionsFailed')} onRetry={load} actionLabel={t('ui.decisionsRetry')}/>
      ) : rows.length === 0 ? (
        <EmptyState icon="check" title={t('ui.decisionsEmpty')}/>
      ) : (
        <>
          {rows.map(row => {
            const chip = appealChip(row.appeal)
            const answer = appealAnswer(row.appeal)
            return (
              <div key={row.id} className="stx-sess" data-decision="">
                <div className="stx-sess-ic"><Icon name="shield"/></div>
                <div className="stx-sess-info">
                  <b>{decisionTitle(row)}</b>
                  <small>{fmtWhen(row.createdAt)}</small>
                  {answer && <small data-appeal-answer="">{answer}</small>}
                </div>
                <div className="flex gap-2" style={{ alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  {chip && <span className={'stx-chip ' + chip.tone}>{chip.text}</span>}
                  {canAskReview(row) && <Button type="button" variant="outline" size="sm" className="min-h-12" onClick={() => ask(row)}>{t('mod.appeal')}</Button>}
                </div>
              </div>
            )
          })}
          {next && (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-separator py-3">
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={more}>{t('ui.decisionsMore')}</Button>
            </div>
          )}
        </>
      )}
    </SetCard>
  )
}

export default MyDecisionsPanel
