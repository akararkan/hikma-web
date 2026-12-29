/* Settings > What I want to see — the same topic picker as sign-up step 7, for later. Saving REPLACES the earlier choice
   (PUT /me/interests); "Clear my choice" sends an empty list, which makes the feed start from popular posts again.
   Interests are personal data: they are shown to nobody else. */
import React from 'react'
import { Button } from '@/components/ui/button'
import { Icon, showToast } from '../ui.jsx'
import { uiConfirm } from './dialogs.jsx'
import { ErrorState, Loader, SetCard, ACTIONS } from './shared.jsx'
import { InterestsPicker } from '../nibras/onboarding/InterestsPicker.jsx'
import { useInterestData } from '../nibras/onboarding/useInterestData.js'
import { api } from '../../api/index.js'
import { checkInterests, onboardErrorInfo, sameChoice } from '../../lib/onboardFlow.js'
import { onboardErrorText, useOnboardText } from '../../lib/onboardStrings.js'

export function InterestsPanel() {
  const { t } = useOnboardText()
  const data = useInterestData()
  const [value, setValue] = React.useState({ more: [], less: [] })
  const [saved, setSaved] = React.useState({ more: [], less: [] })
  const [filled, setFilled] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [note, setNote] = React.useState({ kind: '', text: '' })
  if (data.status === 'ready' && !filled) { setFilled(true); setValue(data.saved); setSaved(data.saved) }

  const title = t('setIntTitle')
  if (data.status === 'error') return <SetCard id="interests" icon="feed" title={title}><ErrorState message={t('loadFailed')} onRetry={() => { setFilled(false); data.retry() }}/></SetCard>
  if (data.status === 'loading' || !filled) return <SetCard id="interests" icon="feed" title={title}><Loader label={t('loading')}/></SetCard>

  const check = checkInterests(value, data.topics)
  const changed = !sameChoice(value, saved)
  const nothing = value.more.length === 0 && value.less.length === 0

  const write = async (next, okText) => {
    setBusy(true); setNote({ kind: '', text: '' })
    try {
      await api.onboarding.saveInterests(next)
      setSaved(next); setValue(next)
      setNote({ kind: 'ok', text: okText }); showToast(okText)
    } catch (err) {
      setNote({ kind: 'err', text: onboardErrorText(onboardErrorInfo(err), t) })
    } finally { setBusy(false) }
  }
  const save = () => { if (check.ok) write(check.value, t('setIntSavedMsg')) }
  const clear = async () => {
    const ok = await uiConfirm({ title: t('setIntClearTitle'), message: t('setIntClearMsg'), confirmLabel: t('setIntClearAction'), danger: true, icon: 'trash' })
    if (ok) write({ more: [], less: [] }, t('setIntCleared'))
  }

  return (
    <SetCard id="interests" icon="feed" title={title} sub={t('setIntSub')}>
      <div className="py-4"><InterestsPicker topics={data.topics} value={value} onChange={(v) => { setValue(v); setNote({ kind: '', text: '' }) }} idPrefix="settings-interests"/></div>
      <p role="status" aria-live="polite" className={`min-h-5 pb-2 text-footnote ${note.kind === 'err' ? 'text-danger' : 'text-muted-foreground'}`}>
        {note.text || (changed && !check.ok && !nothing ? t('setIntNeed') : '')}
      </p>
      <div className={ACTIONS}>
        <Button type="button" variant="ghost" size="sm" className="max-sm:h-11" disabled={busy || (saved.more.length === 0 && saved.less.length === 0)} onClick={clear}><Icon name="trash"/>{t('setIntClear')}</Button>
        <Button type="button" size="sm" className="max-sm:h-11" disabled={busy || !changed || !check.ok} onClick={save}>{busy ? t('setIntSaving') : t('setIntSave')}</Button>
      </div>
    </SetCard>
  )
}
