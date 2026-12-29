/* =========================================================
   NudgeDialog — "This may hurt someone" (BRIEF 4.2, DESIGN §2). Shown by <TextmodHost/> when lib/textmod/check.js asks for it.

     title (17 px, semibold) / body (15 px, muted) / Edit = primary navy, 48 px, full width / Post anyway = plain text button, 48 px

   Calm and short. It never says "toxic", never shows a word, never says why, never red. role="alertdialog", focus on the title, Edit first
   in reading order. Esc, a tap outside and the Back gesture all mean EDIT (the safe answer: nothing is posted). Not used for chat or search.
   ========================================================= */
import { Button } from '@/components/ui/button'
import { ModSheet } from './ModSheet.jsx'
import { useTextmodText } from '../../lib/textmodStrings.js'

export function NudgeDialog({ open, onChoose }) {
  const { t } = useTextmodText()
  return (
    <ModSheet open={open} onOpenChange={(next) => { if (!next) onChoose('edit') }} alert name="nudge"
      title={t('mod.nudgeTitle')} description={t('mod.nudgeBody')}>
      <Button type="button" data-nudge="edit" className="h-12 w-full cursor-pointer text-base font-semibold" onClick={() => onChoose('edit')}>{t('mod.edit')}</Button>
      <Button type="button" variant="ghost" data-nudge="anyway" className="h-12 w-full cursor-pointer text-base font-medium text-muted-foreground" onClick={() => onChoose('anyway')}>{t('mod.postAnyway')}</Button>
    </ModSheet>
  )
}
