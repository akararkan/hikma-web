/* Password input with a Show / Hide button (a real button with a name, 44px, reachable by Tab) and a Caps Lock note.
   Paste is allowed and the field is a normal password input, so password managers can fill and save it. */
import React from 'react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Icon } from '../../ui.jsx'
import { useSignupText } from '@/lib/signupStrings'

export function PasswordField({ id, value, onChange, onBlur, ...aria }) {
  const { t } = useSignupText()
  const [show, setShow] = React.useState(false)
  const [caps, setCaps] = React.useState(false)
  const keys = (e) => setCaps(e.getModifierState?.('CapsLock') ?? false)
  return (
    <div className="grid gap-1.5">
      <div className="relative">
        <Input id={id} type={show ? 'text' : 'password'} value={value} className="h-11 rounded-lg pe-12" autoComplete="new-password"
          autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={256} autoFocus
          onChange={e => onChange(e.target.value)} onBlur={(e) => { setCaps(false); onBlur?.(e) }} onKeyDown={keys} onKeyUp={keys} {...aria}/>
        <Button type="button" variant="ghost" size="icon" className="absolute end-0.5 top-1/2 size-10 -translate-y-1/2 text-muted-foreground [&_.ico]:size-4"
          aria-pressed={show} aria-label={show ? t('pwHide') : t('pwShow')} title={show ? t('pwHide') : t('pwShow')} onClick={() => setShow(s => !s)}>
          <Icon name={show ? 'eyeoff' : 'eye'}/>
        </Button>
      </div>
      {caps ? <p className="text-footnote font-medium text-foreground" role="status">{t('pwCaps')}</p> : null}
    </div>
  )
}
