/* What a step page shows while the guard asks the server, or when it could not: a calm skeleton (inside the same card, so the page
   does not jump) and a Retry button. Used by steps 3-6. */
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { SignupShell } from './SignupShell.jsx'
import { useSignupText } from '@/lib/signupStrings'

export function SessionGate({ step, title, guard, onBack }) {
  const { t } = useSignupText()
  if (guard.status === 'error') {
    return (
      <SignupShell step={step} title={title} onBack={onBack}>
        <p role="alert" className="text-sm text-danger">{t('sessionLoadFailed')}</p>
        <Button type="button" size="lg" className="h-11 w-full" onClick={guard.retry}>{t('tryAgain')}</Button>
      </SignupShell>
    )
  }
  return (
    <SignupShell step={step} title={title} onBack={onBack}>
      <div className="grid gap-3" role="status" aria-label={t('loading')}>
        <Skeleton className="h-11 w-full rounded-lg"/>
        <Skeleton className="h-11 w-full rounded-lg"/>
        <Skeleton className="h-11 w-full rounded-full"/>
      </div>
    </SignupShell>
  )
}
