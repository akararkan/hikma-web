/* =========================================================
   AppealDialog — "Ask for a review" (BRIEF 4.4, DESIGN §5). One appeal per decision, an optional note of up to 500 characters.
   Opened with askAppeal({decisionId}) from: the composer's refusal (ModerationAlert), the author's own limited text, My decisions.

   Plain answers, never a reason: sent → "Thank you. A person will take another look."; 409 (one exists) → "You already asked for a review of
   this."; 404 (not theirs / not appealable) → "We can't find this decision any more."; anything else → "Could not send. Please try again."
   ========================================================= */
import React from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ModSheet } from './ModSheet.jsx'
import { api } from '../../api/index.js'
import { useTextmodText } from '../../lib/textmodStrings.js'

export const APPEAL_NOTE_MAX = 500

/** An error from the appeals endpoint → the key of the calm sentence for it. Exported for tests. */
export function appealErrorKey(err) {
  if (err?.status === 409) return 'ui.appealAlready'
  if (err?.status === 404) return 'ui.appealGone'
  return 'ui.appealFailed'
}

export function AppealDialog({ open, decisionId, onDone, send = (a) => api.textmod.appeal(a) }) {
  const { t } = useTextmodText()
  const [note, setNote] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [state, setState] = React.useState('form')     // 'form' | 'sent' | a ui.* error key
  const [errKey, setErrKey] = React.useState(null)

  React.useEffect(() => { if (open) { setNote(''); setBusy(false); setState('form'); setErrKey(null) } }, [open])

  const submit = async () => {
    if (busy || !decisionId) return
    setBusy(true); setErrKey(null)
    try { await send({ decisionId, note }); setState('sent') } catch (e) { setErrKey(appealErrorKey(e)) } finally { setBusy(false) }
  }
  const close = () => onDone({ sent: state === 'sent' })

  return (
    <ModSheet open={open} onOpenChange={(next) => { if (!next) close() }} name="appeal"
      title={state === 'sent' ? t('mod.appealSent') : t('ui.appealTitle')}
      description={state === 'sent' ? undefined : t('ui.appealIntro')}>
      {state === 'sent' ? (
        <Button type="button" className="h-12 w-full cursor-pointer text-base font-semibold" onClick={close}>{t('ui.appealClose')}</Button>
      ) : (
        <>
          <label className="text-sm font-medium" htmlFor="textmod-appeal-note">{t('mod.appealNote')}</label>
          <Textarea id="textmod-appeal-note" dir="auto" rows={4} maxLength={APPEAL_NOTE_MAX} value={note} aria-describedby="textmod-appeal-count"
            onChange={(e) => setNote(e.target.value.slice(0, APPEAL_NOTE_MAX))} className="min-h-24 rounded-dialog" />
          <div id="textmod-appeal-count" className="text-end text-xs text-muted-foreground" aria-live="off">{t('ui.appealCounter', { n: note.length })}</div>
          {errKey && <p role="alert" className="text-sm font-medium text-destructive">{t(errKey)}</p>}
          <Button type="button" className="h-12 w-full cursor-pointer text-base font-semibold" disabled={busy || !decisionId} onClick={submit}>{busy ? t('ui.appealSending') : t('ui.appealSend')}</Button>
          <Button type="button" variant="ghost" className="h-12 w-full cursor-pointer text-base font-medium" onClick={close}>{t('ui.appealCancel')}</Button>
        </>
      )}
    </ModSheet>
  )
}
