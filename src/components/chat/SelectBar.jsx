/* =========================================================
   Select-mode bar (brief §18.5): the count of selected messages and Forward · Copy · Delete · Close. Replaces nothing — it sits
   above the thread while select mode is on; Esc / the Close button leave it. Every action is a real button (the gesture that
   enters select mode — long press — always has the menu item "Select" as its alternative). Targets are 44 px.
   ========================================================= */
import { Icon } from '../ui.jsx'
import { useNscText } from '../../lib/nscStrings.js'

export function SelectBar({ count, onForward, onCopy, onDelete, onClose, canForward = true, canCopy = true, canDelete = true }) {
  const { t } = useNscText()
  return (
    <div className="chs-selbar" role="toolbar" aria-label={t('ch.select_bar')}>
      <button type="button" className="chs-selbar-b" onClick={onClose} aria-label={t('ch.sel.close')} title={t('ch.sel.close')}><Icon name="close"/></button>
      <span className="chs-selbar-n" role="status" aria-live="polite">{t('ch.select_count', { count })}</span>
      <span className="chs-selbar-sp"/>
      <button type="button" className="chs-selbar-b" onClick={onForward} disabled={!count || !canForward} aria-label={t('ch.sel.forward')} title={t('ch.sel.forward')}><Icon name="forward"/></button>
      <button type="button" className="chs-selbar-b" onClick={onCopy} disabled={!count || !canCopy} aria-label={t('ch.sel.copy')} title={t('ch.sel.copy')}><Icon name="copy"/></button>
      <button type="button" className="chs-selbar-b danger" onClick={onDelete} disabled={!count || !canDelete} aria-label={t('ch.sel.delete')} title={t('ch.sel.delete')}><Icon name="trash"/></button>
    </div>
  )
}
