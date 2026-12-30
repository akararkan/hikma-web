/* =========================================================
   Edit one of my comments or replies from Your activity. The write is the existing one (`api.posts.editComment`, the same
   PATCH the post page uses), checked first like any new comment (text moderation v2: the advisory nudge, a refused edit is thrown
   before anything is stored). Save stays off until the text changed and is not empty; leaving with changes asks first.
   ========================================================= */
import React from 'react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { ModerationAlert } from '../Moderation.jsx'
import { api } from '../../api/index.js'
import { isNotFound, isOffline } from '../../api/errors.js'
import { isModerationError } from '../../lib/moderation.js'
import { moderatedSubmit } from '../../lib/textmod/check.js'
import { askAlert } from '../../lib/postActions/alerts.js'
import { usePostActionText } from '../../lib/postActionStrings.js'
import { useActivityText } from '../../lib/activityManageStrings.js'
import { useBusy } from '../../lib/update/useBusy.js'

export default function CommentEditDialog({ row, onClose, onSaved, onGone }) {
  const t = useActivityText()
  const pa = usePostActionText()
  const [value, setValue] = React.useState(row.text)
  const [busy, setBusy] = React.useState(false)
  const [err, setErr] = React.useState(null)
  const [modErr, setModErr] = React.useState(null)
  const saving = React.useRef(false)
  const id = React.useId()
  const trimmed = value.trim()
  const dirty = trimmed !== row.text.trim()
  const canSave = dirty && trimmed.length > 0 && !busy
  useBusy('comment-edit', busy || dirty)

  const requestClose = async () => {
    if (busy) return
    if (dirty && !(await askAlert({ title: pa('post.discardTitle'), message: '', confirmLabel: pa('post.discard'), cancelLabel: pa('post.keepEditing'), danger: true }))) return
    onClose()
  }

  const save = async () => {
    if (!canSave || saving.current) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setErr(t('activity.offline')); return }
    saving.current = true; setBusy(true); setErr(null); setModErr(null)
    try {
      const out = await moderatedSubmit({ surface: row.kind === 'reply' ? 'reply' : 'comment', text: trimmed, parentId: row.comment?.parentId || undefined, write: () => api.posts.editComment(row.id, trimmed) })
      if (out.status === 'edit') return                                    // the person chose Edit in the nudge: the box stays
      onSaved(row, trimmed)
      onClose()
    } catch (e) {
      if (isModerationError(e)) setModErr(e)
      else if (isNotFound(e)) { onGone(row); onClose() }
      else setErr(isOffline(e) ? t('activity.offline') : t('activity.commentEditFailed'))
    } finally { saving.current = false; setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) requestClose() }}>
      <DialogContent showCloseButton={false} data-comment-edit className="flex w-full max-w-[calc(100%-1rem)] flex-col gap-4 rounded-dialog p-4 sm:max-w-lg sm:p-5">
        <DialogTitle className="text-lg font-semibold">{row.kind === 'reply' ? t('activity.editReplyTitle') : t('activity.editCommentTitle')}</DialogTitle>
        <DialogDescription className="sr-only">{t('activity.commentText')}</DialogDescription>
        <div className="grid gap-2">
          <Label htmlFor={`${id}-t`} className="text-sm font-semibold">{t('activity.commentText')}</Label>
          <Textarea id={`${id}-t`} value={value} onChange={(e) => { setErr(null); setValue(e.target.value) }} rows={4} dir="auto" className="min-h-28"
            onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); save() } }}/>
        </div>
        {modErr && <ModerationAlert error={modErr} onRetry={save} onDismiss={() => setModErr(null)}/>}
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" className="h-10 cursor-pointer" onClick={requestClose}>{t('activity.cancel')}</Button>
          <Button type="button" className="h-10 min-w-24 cursor-pointer" onClick={save} disabled={!canSave} aria-busy={busy || undefined}>{busy ? t('activity.saving') : t('activity.save')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
