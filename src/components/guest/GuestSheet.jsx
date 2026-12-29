/* One responsive sheet for the visitor's small surfaces (language and theme): a centred shadcn Dialog (max-w-sm) from 600 px,
   a shadcn Drawer below. Square (the rounded-dialog token), logical classes only, focus trap and focus return from Radix. */
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { useIsMobile } from '@/hooks/use-mobile'

export function GuestSheet({ open, onOpenChange, title, description, footer, children }) {
  const mobile = useIsMobile()
  if (mobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="nb">
          <DrawerHeader>
            <DrawerTitle className="text-lg">{title}</DrawerTitle>
            <DrawerDescription className={description ? undefined : 'sr-only'}>{description || title}</DrawerDescription>
          </DrawerHeader>
          <div className="px-4 pb-2">{children}</div>
          {footer && <DrawerFooter className="pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</DrawerFooter>}
        </DrawerContent>
      </Drawer>
    )
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="nb max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-lg">{title}</DialogTitle>
          <DialogDescription className={description ? undefined : 'sr-only'}>{description || title}</DialogDescription>
        </DialogHeader>
        {children}
        {footer && <DialogFooter className="flex-col gap-2 sm:flex-col sm:justify-stretch">{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  )
}
