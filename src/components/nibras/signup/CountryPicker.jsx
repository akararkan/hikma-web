/* Country picker for the phone step: a combobox built from Popover + Command (shadcn has no combobox of its own).
   Iraq is first, then A-Z; typing filters by name, ISO code or dial code ("964", "+1", "iq"). The trigger shows flag and dial code,
   its accessible name carries the whole country. Enter picks the highlighted country, Escape closes and returns focus to the trigger. */
import React from 'react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Icon } from '../../ui.jsx'
import { flagOf } from '@/lib/dialCodes'
import { useSignupText } from '@/lib/signupStrings'

export function CountryPicker({ id, options, value, onChange, 'aria-describedby': describedBy }) {
  const { t } = useSignupText()
  const [open, setOpen] = React.useState(false)
  const current = options.find(c => c.iso2 === value) ?? options[0]
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} type="button" variant="outline" role="combobox" aria-expanded={open} aria-haspopup="listbox" aria-describedby={describedBy}
          aria-label={`${t('phoneCountry')}: ${current?.name ?? ''} +${current?.calling ?? ''}`}
          className="h-11 w-full justify-between gap-2 rounded-lg px-3 font-normal sm:w-auto sm:min-w-[9.5rem]">
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="text-lg leading-none">{current ? flagOf(current.iso2) : ''}</span>
            <span className="tabular-nums" dir="ltr">+{current?.calling}</span>
          </span>
          <Icon name="chevdown" className="size-4 flex-none text-muted-foreground"/>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] p-0">
        <Command>
          <CommandInput placeholder={t('phoneCountrySearch')} aria-label={t('phoneCountrySearch')}/>
          <CommandList>
            <CommandEmpty>{t('phoneCountryNone')}</CommandEmpty>
            {options.map(c => (
              <CommandItem key={c.iso2} value={`${c.name} ${c.iso2} +${c.calling} ${c.calling}`} className="min-h-11 gap-3"
                onSelect={() => { onChange(c.iso2); setOpen(false) }}>
                <span aria-hidden="true" className="text-lg leading-none">{flagOf(c.iso2)}</span>
                <span className="min-w-0 flex-1 truncate">{c.name}</span>
                <span className="text-muted-foreground tabular-nums" dir="ltr">+{c.calling}</span>
                {c.iso2 === value ? <Icon name="check" className="size-4 flex-none"/> : null}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
