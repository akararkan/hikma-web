/* One screen of the sign-up: brand frame, back button, progress for ALL 11 steps, title, the error summary, then the form.
   The progress bar is a real progressbar ("Step 3 of 11"); steps 7-11 are not built here yet but are counted, so the bar is right
   from the first screen. Back is a real button at the start of the card, mirrored in RTL. Focus: the page puts the cursor in its
   first field itself (autoFocus); a polite live region says which step it is, for screen readers. */
import React from 'react'
import { AuthFrame } from '../AuthFrame.jsx'
import { Icon } from '../../ui.jsx'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useSignupText } from '@/lib/signupStrings'
import { stepPosition } from '@/lib/signupFlow'
import { ErrorSummary } from './ErrorSummary.jsx'

export function SignupShell({ step, title, lede, onBack, backLabel, errors, notice, children }) {
  const { t } = useSignupText()
  const { n, total } = stepPosition(step)
  const [announce, setAnnounce] = React.useState('')

  React.useEffect(() => {
    document.title = `${title} · Nibras`
    const id = setTimeout(() => setAnnounce(t('stepAnnounce', { n, total, title })), 150)
    return () => clearTimeout(id)
  }, [title, n, total, t])

  return (
    <AuthFrame>
      <div className="grid gap-5">
        <div className="flex items-center gap-3">
          {onBack ? (
            <Button type="button" variant="ghost" size="icon" className="-ms-2 size-11 flex-none [&_.ico]:size-5 rtl:[&_.ico]:-scale-x-100"
              onClick={onBack} aria-label={backLabel || t('back')} title={backLabel || t('back')}>
              <Icon name="chevleft"/>
            </Button>
          ) : null}
          <div className="grid min-w-0 flex-1 gap-1.5">
            <p className="text-footnote font-medium text-muted-foreground">{t('stepOf', { n, total })}</p>
            <Progress value={Math.round((100 * n) / total)} className="h-1.5" aria-label={t('progressLabel')} aria-valuetext={t('stepOf', { n, total })}/>
          </div>
        </div>

        <div className="grid gap-1">
          <h1 className="text-2xl font-bold leading-tight text-foreground">{title}</h1>
          {lede ? <p className="text-sm text-muted-foreground">{lede}</p> : null}
        </div>

        {notice ? <p role="status" className="rounded-card bg-info-soft px-3 py-2.5 text-sm text-info">{notice}</p> : null}
        <ErrorSummary errors={errors}/>

        {children}
      </div>
      <p className="sr-only" role="status" aria-live="polite">{announce}</p>
    </AuthFrame>
  )
}
