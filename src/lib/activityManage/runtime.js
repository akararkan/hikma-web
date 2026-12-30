/* =========================================================
   Wires the pure flow (flow.js) to the real app: the API, the one AlertDialog (focus on Cancel), the one Undo toast (Sonner, 10 s),
   the plain toast pill and the update prompt's busy registry. The page makes ONE flow and hands it the handles of whatever list is on show.
   ========================================================= */
import { toast as sonner } from 'sonner'
import { api } from '../../api/index.js'
import { isOffline, isRateLimited } from '../../api/errors.js'
import { showToast } from '../../components/ui.jsx'
import { holdBusy } from '../update/busy.js'
import { askAlert } from '../postActions/alerts.js'
import { showUndoToast } from '../postActions/runtime.js'
import { createManageFlow } from './flow.js'
import { activityText } from '../activityManageStrings.js'

const online = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)

/** @param ui { removeRows(keys), restoreRows(rows), refresh(), counts() } what the screen on show does */
export function createActivityFlow(ui) {
  return createManageFlow({
    api: api.activityManage,
    confirm: (o) => askAlert(o),
    toast: { undo: showUndoToast, ok: (t) => showToast(t), err: (t) => showToast(t, 'err'), dismiss: (id) => { if (id) sonner.dismiss(id) } },
    ui,
    text: activityText,
    isOffline, isRateLimited, online,
    busy: () => holdBusy('activity-manage'),
  })
}
