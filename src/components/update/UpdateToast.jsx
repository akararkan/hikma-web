/* The soft prompt (docs/update/BRIEF.md 4.7): ONE persistent shadcn Sonner toast, "A new version of Nibras is ready",
   with Refresh and Later. It never stacks (a fixed id), never times out (a swipe counts as Later), and sits at the bottom:
   the start side on a wide screen (right-hand side in a right-to-left language), centred on a phone. */
import React from 'react'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { useIsMobile } from '@/hooks/use-mobile'
import { isRtlLang } from '../../lib/uiLang.js'
import { useUpdateText } from '../../lib/updateStrings.js'

export const UPDATE_TOAST_ID = 'nibras-update'

const BUTTON = 'rounded-pill! px-3! h-8! text-sm! font-medium!'

export function UpdateToast({ open, onRefresh, onLater }) {
  const { t, lang } = useUpdateText()
  const mobile = useIsMobile()
  const rtl = isRtlLang(lang)
  const refresh = React.useRef(onRefresh)
  const later = React.useRef(onLater)
  React.useEffect(() => { refresh.current = onRefresh; later.current = onLater })

  React.useEffect(() => {
    if (!open) { toast.dismiss(UPDATE_TOAST_ID); return undefined }
    /* Swiping the toast away counts as Later (it is the same wish). Taking it down from here (language change, the dialog
       taking over, unmount) must NOT: `quiet` marks those. Sonner only runs a Later button when the toast is dismissible. */
    let quiet = false
    toast(t('update.webToast'), {
      id: UPDATE_TOAST_ID,
      duration: Infinity,
      dismissible: true,
      closeButton: false,
      onDismiss: () => { if (!quiet) later.current() },
      action: { label: t('update.webRefresh'), onClick: (e) => { e.preventDefault(); refresh.current() } },
      cancel: { label: t('update.later'), onClick: (e) => { e.preventDefault(); later.current() } },
      classNames: {
        toast: 'rounded-card! border! border-border!',
        actionButton: `${BUTTON} bg-primary! text-primary-foreground!`,
        cancelButton: `${BUTTON} bg-transparent! text-foreground! border! border-border!`,
      },
    })
    return () => { quiet = true; toast.dismiss(UPDATE_TOAST_ID) }
  }, [open, t])

  return <Toaster
      position={mobile ? 'bottom-center' : rtl ? 'bottom-right' : 'bottom-left'}
      dir={rtl ? 'rtl' : 'ltr'}
      visibleToasts={1}
      mobileOffset={{ bottom: 'calc(76px + env(safe-area-inset-bottom))' }}   /* above the phone's tab bar, not over it */
    />
}
