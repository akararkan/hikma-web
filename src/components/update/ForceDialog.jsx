/* The force dialog (docs/update/BRIEF.md 4.7): a shadcn AlertDialog with no X and ONE button, Refresh.
   Escape, a click outside, and the keyboard cannot close it: `open` is always true, onOpenChange does nothing, and the three
   dismiss events are cancelled on the content (Radix AlertDialog already ignores outside clicks; Escape is stopped here).
   Words are the brief's: "Please refresh to keep using Nibras." and "Your draft is saved." */
import {
  AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useUpdateText } from '../../lib/updateStrings.js'

const keep = (e) => e.preventDefault()

export function ForceDialog({ onRefresh }) {
  const { t } = useUpdateText()
  return (
    <AlertDialog open onOpenChange={() => {}}>
      <AlertDialogContent data-testid="update-force" size="sm" onEscapeKeyDown={keep} onPointerDownOutside={keep} onInteractOutside={keep}>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('update.webForce')}</AlertDialogTitle>
          <AlertDialogDescription>{t('update.webSaved')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction data-testid="update-force-refresh" className="col-span-2" onClick={(e) => { e.preventDefault(); onRefresh() }}>
            {t('update.webRefresh')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
