/* =========================================================
   Wires the pure pieces (deleteFlow, editModel, bus, alerts) to the real app: the API, Sonner, the toast pill, the
   update prompt's busy registry. Every surface calls these; none keeps its own copy.
   ========================================================= */
import { toast as sonner } from 'sonner'
import { api } from '../../api/index.js'
import { isNotFound, isOffline } from '../../api/errors.js'
import { showToast } from '../../components/ui.jsx'
import { holdBusy } from '../update/busy.js'
import { createDeleteFlow, UNDO_MS } from './deleteFlow.js'
import { askAlert } from './alerts.js'
import { emitPostDeleted, emitPostRestored } from './bus.js'
import { postActionText } from '../postActionStrings.js'

export const TOASTER_ID = 'post-actions'

const online = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)

/** The Undo toast: Sonner, our own toaster (so the update prompt's one-toast host never hides it), 10 seconds. */
export function showUndoToast({ id, message, undoLabel, duration = UNDO_MS, onUndo }) {
  sonner(message, {
    id, toasterId: TOASTER_ID, duration, dismissible: true,
    action: { label: undoLabel, onClick: (e) => { e?.preventDefault?.(); onUndo?.() } },
    classNames: { actionButton: 'rounded-pill! px-3! h-8! text-sm! font-medium! bg-primary! text-primary-foreground!' },
  })
}

const flow = createDeleteFlow({
  remove: (id) => api.posts.remove(id),
  restore: (id) => api.posts.restore(id),
  confirm: (o) => askAlert(o),
  emit: { deleted: emitPostDeleted, restored: emitPostRestored },
  toast: { undo: showUndoToast, ok: (t) => showToast(t), err: (t) => showToast(t, 'err') },
  text: postActionText,
  isNotFound, isOffline, online,
  busy: () => holdBusy('post-delete'),
})

/** Delete a post (or reel) through the one shared flow. */
export const deletePost = (post, opts) => flow.run(post, opts)
/** Undo / restore by id (the toast calls this; Recently deleted uses `api.posts.restore` itself). */
export const undoDelete = (post) => flow.undo(post.id, post)

/** Open the edit dialog for a post (the host mounts it; Layout and PostActionsHost listen for this event). */
export const EDIT_EVENT = 'ika:post-edit'
export const openPostEdit = (post) => { try { window.dispatchEvent(new CustomEvent(EDIT_EVENT, { detail: { post } })) } catch { /* no window */ } }
