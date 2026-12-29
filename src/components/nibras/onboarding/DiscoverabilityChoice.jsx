/* "Who can find me by my phone number?" — everyone / mutual contacts / nobody, as three radios (one tab stop, arrows move and
   choose). A minor only has "nobody" and is told why. The result of a save is a polite status line. Shared by the contacts step
   and Settings. `view` is what useContactsStatus() returns. */
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { discoverableChoices, skipsContacts } from '@/lib/onboardFlow'
import { useOnboardText } from '@/lib/onboardStrings'

const TEXT = { everyone: ['discEveryone', 'discEveryoneDesc'], mutual: ['discMutual', 'discMutualDesc'], nobody: ['discNobody', 'discNobodyDesc'] }

export function DiscoverabilityChoice({ view, idPrefix = 'disc' }) {
  const { t } = useOnboardText()
  if (view.status === 'loading') return <div role="status" aria-label={t('discLoading')} className="grid gap-2"><Skeleton className="h-14 w-full rounded-lg"/><Skeleton className="h-14 w-full rounded-lg"/><Skeleton className="h-14 w-full rounded-lg"/></div>
  if (view.status === 'error') {
    return (
      <div className="grid gap-2">
        <p role="alert" className="text-sm text-danger">{t('setConLoadFailed')}</p>
        <Button type="button" variant="outline" className="h-11" onClick={view.retry}>{t('tryAgain')}</Button>
      </div>
    )
  }
  const minor = skipsContacts(view.data.ageGroup)
  const choices = discoverableChoices(view.data.ageGroup)
  const value = minor ? 'nobody' : (view.data.discoverableBy || 'nobody')
  return (
    <div className="grid gap-2">
      <p id={`${idPrefix}-label`} className="text-sm font-medium text-foreground">{t('discTitle')}</p>
      <RadioGroup value={value} onValueChange={view.choose} aria-labelledby={`${idPrefix}-label`} className="gap-2">
        {choices.map(id => (
          <div key={id} className="flex items-start gap-3 rounded-card border border-border p-3 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
            <RadioGroupItem id={`${idPrefix}-${id}`} value={id} className="mt-0.5 size-5" aria-describedby={`${idPrefix}-${id}-d`}/>
            <div className="grid min-w-0 gap-0.5">
              <Label htmlFor={`${idPrefix}-${id}`} className="text-sm font-medium">{t(TEXT[id][0])}</Label>
              <p id={`${idPrefix}-${id}-d`} className="text-footnote text-muted-foreground">{t(TEXT[id][1])}</p>
            </div>
          </div>
        ))}
      </RadioGroup>
      {minor ? <p className="text-footnote text-muted-foreground">{t('discMinor')}</p> : null}
      <p role="status" aria-live="polite" className={`min-h-5 text-footnote ${view.save === 'failed' ? 'text-danger' : 'text-muted-foreground'}`}>
        {view.save === 'saved' ? t('discSaved') : view.save === 'failed' ? t('discFailed') : view.save === 'saving' ? t('saving') : ''}
      </p>
    </div>
  )
}
