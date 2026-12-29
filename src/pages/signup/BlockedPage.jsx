/* The neutral stop screen (under 13, or a number / device in the 24-hour cooldown). It says the same thing in every case,
   never mentions a birth date or an age, and offers no way back into the form: the only exit is the sign-in page. */
import React from 'react'
import { Link } from 'react-router-dom'
import { AuthFrame } from '../../components/nibras/AuthFrame.jsx'
import { Button } from '@/components/ui/button'
import { useSignupText } from '@/lib/signupStrings'
import { resetFlow } from '@/lib/signupFlow'

export function BlockedPage() {
  const { t } = useSignupText()
  const head = React.useRef(null)
  React.useEffect(() => { resetFlow(); document.title = `${t('blockedTitle')} · Nibras`; head.current?.focus() }, [t])
  return (
    <AuthFrame>
      <div className="grid gap-4">
        <h1 ref={head} tabIndex={-1} className="text-2xl font-bold leading-tight text-foreground outline-none">{t('blockedTitle')}</h1>
        <p className="text-sm text-muted-foreground" role="status">{t('blockedLede')}</p>
        <Button asChild size="lg" variant="secondary" className="h-11 w-full"><Link to="/login">{t('blockedAction')}</Link></Button>
      </div>
    </AuthFrame>
  )
}
