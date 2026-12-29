/* "Edited" next to the date (docs/post-actions BRIEF 4.2): small and muted. Tap, click or Enter shows the time of the last
   edit; hover shows the same in the title. It never shows what the old text said. */
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { usePostActionText } from '../../lib/postActionStrings.js'
import { editedTimeText } from '../../lib/postActions/format.js'

export function EditedLabel({ editedAt, className = '' }) {
  const t = usePostActionText()
  if (!editedAt) return null
  const when = editedTimeText(editedAt)
  const full = t('post.editedAt', { time: when })
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" title={full} aria-label={full} data-edited
          className={'pc-edited cursor-pointer rounded-sm border-0 bg-transparent p-0 text-inherit underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring ' + className}>
          {t('post.edited')}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto rounded-card px-3 py-2 text-sm" side="top" align="start" role="status">{full}</PopoverContent>
    </Popover>
  )
}
