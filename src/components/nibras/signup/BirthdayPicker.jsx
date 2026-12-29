/* Date of birth as three Selects (day, month, year) in a fieldset. Never pre-filled. Nothing here is kept after the step,
   and autocomplete is OFF on purpose: a browser must not offer a saved birthday for a field that decides someone's age gate.
   Month names are English (the app is English-only for now). The day list follows the month and year chosen. */
import React from 'react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { daysInMonth } from '@/lib/signupFlow'
import { useSignupText } from '@/lib/signupStrings'

const MONTHS = Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, i, 1))))

export function BirthdayPicker({ ids, value, onChange, invalid, describedBy, thisYear }) {
  const { t } = useSignupText()
  const { day, month, year } = value
  const days = React.useMemo(() => Array.from({ length: daysInMonth(Number(year) || 2000, Number(month) || 1) }, (_, i) => String(i + 1)), [month, year])
  const years = React.useMemo(() => Array.from({ length: 121 }, (_, i) => String(thisYear - i)), [thisYear])
  const common = { 'aria-invalid': invalid ? true : undefined, 'aria-describedby': describedBy, className: 'h-11 w-full rounded-lg' }
  return (
    <fieldset className="grid min-w-0 gap-1.5 border-0 p-0">
      <legend className="mb-1.5 text-sm font-medium">{t('birthGroup')}</legend>
      <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
        <Select value={day} onValueChange={v => onChange({ ...value, day: v })} autoComplete="off">
          <SelectTrigger id={ids.day} aria-label={t('birthDay')} {...common} autoFocus><SelectValue placeholder={t('birthDayPick')}/></SelectTrigger>
          <SelectContent position="popper" className="max-h-72">{days.map(d => <SelectItem key={d} value={d} className="min-h-10">{d}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={month} onValueChange={v => onChange({ ...value, month: v })} autoComplete="off">
          <SelectTrigger id={ids.month} aria-label={t('birthMonth')} {...common}><SelectValue placeholder={t('birthMonthPick')}/></SelectTrigger>
          <SelectContent position="popper" className="max-h-72">{MONTHS.map((m, i) => <SelectItem key={m} value={String(i + 1)} className="min-h-10">{m}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={year} onValueChange={v => onChange({ ...value, year: v })} autoComplete="off">
          <SelectTrigger id={ids.year} aria-label={t('birthYear')} {...common}><SelectValue placeholder={t('birthYearPick')}/></SelectTrigger>
          <SelectContent position="popper" className="max-h-72">{years.map(y => <SelectItem key={y} value={y} className="min-h-10">{y}</SelectItem>)}</SelectContent>
        </Select>
      </div>
    </fieldset>
  )
}
