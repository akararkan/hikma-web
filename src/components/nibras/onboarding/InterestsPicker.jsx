/* The topic picker, shared by sign-up step 7 and Settings > What I want to see. 24 topics as toggle buttons (aria-pressed, a check
   mark and the navy fill when picked), a counter that is a polite live region, and an optional "less of" list that is closed until
   asked for. The limits (3 to 10, up to 10 less, no topic in both) come from signup-core through lib/onboardFlow.js.
   The buttons are real buttons: Tab / Shift+Tab move between them, Space or Enter picks. At the maximum the unpicked ones are
   disabled and the counter says why. */
import React from 'react'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { INTEREST_RULES } from '@/lib/signup/index.js'
import { countLine, toggleLess, toggleMore } from '@/lib/onboardFlow'
import { topicLabel, useOnboardText } from '@/lib/onboardStrings'
import { TopicIcon } from './topicIcons.jsx'

const CHIP = 'h-auto min-h-11 w-full justify-start gap-2 whitespace-normal rounded-pill px-3 py-2 text-start text-sm font-medium'

function TopicChip({ id, picked, disabled, onToggle, label }) {
  return (
    <Button type="button" variant={picked ? 'default' : 'outline'} className={CHIP} aria-pressed={picked} disabled={disabled && !picked} onClick={() => onToggle(id)}>
      <TopicIcon id={id} className="size-4 flex-none"/>
      <span className="min-w-0 flex-1">{label}</span>
      {picked ? <CheckIcon aria-hidden="true" className="size-4 flex-none"/> : null}
    </Button>
  )
}

/** value: { more, less } · topics: [id] · onChange(next) · idPrefix: unique per page. */
export function InterestsPicker({ topics, value, onChange, idPrefix = 'interests' }) {
  const { t } = useOnboardText()
  const [lessOpen, setLessOpen] = React.useState(value.less.length > 0)
  const count = countLine(value.more.length)
  const atMax = value.more.length >= INTEREST_RULES.max
  const lessAtMax = value.less.length >= INTEREST_RULES.maxLess
  /* A topic you want to see is not offered as "less of". */
  const offered = topics.filter(id => !value.more.includes(id) || value.less.includes(id))
  return (
    <div className="grid gap-4">
      <div role="group" aria-labelledby={`${idPrefix}-heading`} aria-describedby={`${idPrefix}-count`} className="grid gap-3">
        <span id={`${idPrefix}-heading`} className="sr-only">{t('intGroup')}</span>
        <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
          {topics.map(id => <TopicChip key={id} id={id} label={topicLabel(id, t)} picked={value.more.includes(id)} disabled={atMax} onToggle={(x) => onChange(toggleMore(value, x))}/>)}
        </div>
        <p id={`${idPrefix}-count`} role="status" aria-live="polite" className="min-h-5 text-footnote text-muted-foreground">{t(count.key, count.vars)}</p>
      </div>

      <div className="grid gap-3">
        <Button type="button" variant="ghost" className="h-11 w-full justify-between rounded-lg px-3 text-sm font-medium" aria-expanded={lessOpen} aria-controls={`${idPrefix}-less`} onClick={() => setLessOpen(o => !o)}>
          <span className="min-w-0 text-start">{t('intLessToggle')}</span>
          <ChevronDownIcon aria-hidden="true" className={`size-4 flex-none transition-transform ${lessOpen ? 'rotate-180' : ''}`}/>
        </Button>
        {lessOpen ? (
          <div id={`${idPrefix}-less`} role="group" aria-label={t('intLessGroup')} className="grid gap-3">
            <p className="text-footnote text-muted-foreground">{t('intLessHelp', { max: INTEREST_RULES.maxLess })}</p>
            <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
              {offered.map(id => <TopicChip key={id} id={id} label={topicLabel(id, t)} picked={value.less.includes(id)} disabled={lessAtMax} onToggle={(x) => onChange(toggleLess(value, x))}/>)}
            </div>
            <p role="status" aria-live="polite" className="min-h-5 text-footnote text-muted-foreground">{t('intLessCount', { n: value.less.length, max: INTEREST_RULES.maxLess })}</p>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** The grid's skeleton: same footprint as the chips, so nothing jumps when the topics arrive. */
export function InterestsSkeleton() {
  const { t } = useOnboardText()
  return (
    <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2" role="status" aria-label={t('loading')}>
      {Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="h-11 w-full rounded-pill"/>)}
    </div>
  )
}
