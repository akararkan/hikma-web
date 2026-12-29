/* =========================================================
   LimitedText — text that sits behind a warning for other readers (`limited: true`, BRIEF 4.3, DESIGN §3).

     reader     one line "This may be hurtful." + Show. After Show the text appears normally, until the screen is left (local state only).
                The post, the profile and the media around it stay visible: only the text collapses.
     author     their own text, normally, with the small note "Hidden behind a warning for others" and "Ask for a review"
     guest      the same as a reader (reading is public). No auth context is read here, and no account is needed to Show.

   It never shows a word, a reason or a score, and it is not used for anything else: a held item has its own marker (HeldNote).
   ========================================================= */
import React from 'react'
import { Link } from 'react-router-dom'
import { askAppeal } from '../../lib/textmod/hosts.js'
import { useTextmodText } from '../../lib/textmodStrings.js'
import { cn } from '@/lib/utils'

/** The note under the author's own limited text. `decisionId` (when the server sent one with the item) opens the appeal dialog; without it the
 *  link goes to Settings → Safety → My decisions, where every appealable decision is listed. */
export function LimitedNote({ decisionId = null, className = '' }) {
  const { t } = useTextmodText()
  return (
    <span data-limited-note="" className={cn('mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground', className)}>
      <span>{t('mod.limited')}</span>
      {decisionId ? (
        <button type="button" className="min-h-12 cursor-pointer font-semibold text-primary underline underline-offset-2 dark:text-foreground" onClick={() => askAppeal({ decisionId })}>{t('mod.appeal')}</button>
      ) : (
        <Link className="inline-flex min-h-12 items-center font-semibold text-primary underline underline-offset-2 dark:text-foreground" to="/settings/safety">{t('mod.appeal')}</Link>
      )}
    </span>
  )
}

export function LimitedText({ limited = false, own = false, decisionId = null, children, className = '' }) {
  const { t } = useTextmodText()
  const [shown, setShown] = React.useState(false)
  if (!limited) return <>{children}</>
  if (own) return <>{children}<LimitedNote decisionId={decisionId} className={className}/></>
  if (shown) return <>{children}</>
  return (
    <span data-limited="" className={cn('inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground', className)}>
      <span>{t('mod.limitedReader')}</span>
      <button type="button" aria-expanded="false" className="inline-flex min-h-12 cursor-pointer items-center px-1 font-semibold text-primary underline underline-offset-2 dark:text-foreground" onClick={() => setShown(true)}>{t('mod.show')}</button>
    </span>
  )
}

export default LimitedText
