/* =========================================================
   CareCard — the gentle card for the AUTHOR after a post whose check said `supportCard` (BRIEF 4.7). Never a block, a hold, a strike or a warning;
   it never hides the text and nobody else sees it. It ships OFF: lib/textmod/check.js shows it only when the server's app config says
   `supportCardEnabled: true`, and "See support options" needs the page the owner provides (`supportUrl` in the same config; no number is written here).
   ========================================================= */
import { Button } from '@/components/ui/button'
import { ModSheet } from './ModSheet.jsx'
import { useTextmodText } from '../../lib/textmodStrings.js'

export function CareCard({ open, url, onClose }) {
  const { t } = useTextmodText()
  return (
    <ModSheet open={open} onOpenChange={(next) => { if (!next) onClose() }} name="care" title={t('mod.supportTitle')} description={t('mod.supportBody')}>
      {url ? (
        <Button asChild className="h-12 w-full cursor-pointer text-base font-semibold">
          <a href={url} target="_blank" rel="noopener noreferrer" onClick={onClose}>{t('mod.supportCta')}</a>
        </Button>
      ) : null}
      <Button type="button" variant="ghost" className="h-12 w-full cursor-pointer text-base font-medium" onClick={onClose}>{t('mod.supportLater')}</Button>
    </ModSheet>
  )
}
