/* =========================================================
   EditPostDialog — edit your own post (docs/post-actions BRIEF 4.2 / 5.1). One dialog for every kind of post; the fields
   it shows are exactly the ones the post's kind may change (lib/postActions/editModel.js). The photos and the video are a
   READ-ONLY preview at full size: no replace, trim, add or reorder. Several photos may change layout and lose ONE (never the
   last). Save stays off until something changed; leaving with changes asks first (shadcn AlertDialog, focus on Keep editing);
   offline says so and queues nothing; a version conflict (409 / 412) says to reload; the text is checked again like a new post.
   ========================================================= */
import React from 'react'
import { cn } from '@/lib/utils'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Icon, showToast } from '../ui.jsx'
import { MentionBox } from '../MentionBox.jsx'
import { ModerationAlert } from '../Moderation.jsx'
import MediaLayoutView from '../media/MediaLayoutView.jsx'
import ArrangementPicker from '../media/ArrangementPicker.jsx'
import { api } from '../../api/index.js'
import { isNotFound, isVersionConflict, isFieldNotEditable, isCoverInvalid, isNotOwner, isRateLimited, isOffline } from '../../api/errors.js'
import { isModerationError } from '../../lib/moderation.js'
import { moderatedSubmit } from '../../lib/textmod/check.js'
import { writeToast } from '../../lib/textmod/outcome.js'
import { useBusy } from '../../lib/update/useBusy.js'
import { usePostActionText } from '../../lib/postActionStrings.js'
import { askAlert } from '../../lib/postActions/alerts.js'
import { emitPostUpdated, emitPostDeleted } from '../../lib/postActions/bus.js'
import {
  editKind, canEditField, draftFromPost, changedFields, isDirty, buildPatch, validate, coverUrlOk,
  canRemoveImage, mediaCount, layoutChoices,
} from '../../lib/postActions/editModel.js'
import { layoutFromKey } from '../../lib/create/arrangement.js'

const VISIBILITY = [['PUBLIC', 'post.audiencePublic'], ['FOLLOWERS', 'post.audienceFollowers'], ['ONLY_ME', 'post.audienceOnlyMe']]
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

/** The cover URL an upload answered with, untouched: the server only accepts a URL it gave for an approved picture of yours. */
const bestUrl = (res) => {
  const rs = Array.isArray(res?.renditions) ? res.renditions : []
  return res?.url || rs.find(r => r?.url)?.url || null
}

/** PATCH the post, then re-read it: the server's word is what the lists show. Reels go through the same route: the reel
 *  route (`PATCH /reels/{id}`) only reads caption / cover / reel settings and would drop audience and comments. */
async function writePost(post, body, version) {
  const patched = await api.posts.edit(post.id, body, { version })
  let fresh = null
  try { fresh = await api.posts.get(post.id) } catch { /* fall back to the PATCH answer below */ }
  return fresh || (patched && patched.id ? patched : { ...post, ...(body.textContent != null ? { body: body.textContent } : {}), ...(body.caption != null ? { body: body.caption } : {}) })
}

function Section({ id, label, hint, children }) {
  return (
    <section className="grid gap-2" aria-labelledby={id}>
      <h3 id={id} className="text-sm font-semibold text-foreground">{label}</h3>
      {children}
      {hint && <p className="text-footnote text-muted-foreground">{hint}</p>}
    </section>
  )
}

/** The read-only picture(s). Photos use the feed's own renderer in the chosen layout; a video shows its poster (never a player). */
function MediaPreview({ post, draft, kind, t, coverPreview, onRemove, onKeep }) {
  const all = (post.media || []).filter(m => m && (m.type === 'IMAGE' || m.type === 'VIDEO'))
  const shown = all.filter(m => !draft.removedMedia || m.assetId !== draft.removedMedia)
  const count = shown.length
  const layout = React.useMemo(() => {
    const { mode, arrangement } = layoutFromKey(draft.layoutKey, count)
    return { mode, arrangement, frameMode: post.layout?.frameMode || 'FIRST' }
  }, [draft.layoutKey, count, post.layout?.frameMode])
  if (!all.length) return null
  const photos = shown.length > 0 && shown.every(m => m.type === 'IMAGE')
  const poster = coverPreview || shown[0]?.poster || shown.find(m => m.url && m.type === 'IMAGE')?.url || null
  return (
    <div className="grid gap-3" data-edit-media>
      <div className="overflow-hidden rounded-card bg-muted" aria-label={t('post.media')} role="group">
        {photos
          ? <MediaLayoutView items={shown} layout={count > 1 ? layout : post.layout} label={t('post.media')}/>
          : (
            <div className="relative grid aspect-video w-full place-items-center bg-muted" style={kind === 'REEL' ? { aspectRatio: '9/12', maxHeight: '60dvh', margin: '0 auto' } : undefined}>
              {poster && <img src={poster} alt="" className="absolute inset-0 size-full object-contain" decoding="async"/>}
              <span className="relative grid size-12 place-items-center rounded-full bg-background/80 text-foreground" aria-hidden="true"><Icon name="play"/></span>
            </div>
          )}
      </div>
      {/* One image can be taken out (never the last). Each picture is a small tile with its own button. */}
      {kind === 'IMAGES' && all.length >= 2 && (
        <ul className="flex flex-wrap gap-2" aria-label={t('post.media')}>
          {all.map((m, i) => {
            const gone = draft.removedMedia && m.assetId === draft.removedMedia
            const label = t('post.imageN', { n: i + 1, total: all.length })
            return (
              <li key={m.assetId || i} className="relative">
                <span className={cn('block size-16 overflow-hidden rounded-md bg-muted', gone && 'opacity-40')}>
                  {m.url && <img src={m.poster || m.url} alt="" className="size-full object-cover" loading="lazy"/>}
                </span>
                {m.assetId && (gone
                  ? <button type="button" onClick={onKeep} aria-label={`${t('post.undo')}: ${label}`} className={cn('absolute inset-0 grid cursor-pointer place-items-center rounded-md bg-background/60 text-foreground', FOCUS)}><Icon name="refresh"/></button>
                  : (
                    <button type="button" disabled={!canRemoveImage(post, draft) || !!draft.removedMedia} onClick={() => onRemove(m.assetId)}
                      aria-label={`${t('post.removeImage')}. ${label}`} title={t('post.removeImage')}
                      className={cn('absolute -end-1.5 -top-1.5 grid size-7 cursor-pointer place-items-center rounded-full border border-border bg-background text-foreground shadow-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40', FOCUS)}>
                      <Icon name="close" className="xs"/>
                    </button>
                  ))}
              </li>
            )
          })}
        </ul>
      )}
      {kind === 'IMAGES' && count < 2 && all.length >= 1 && <p className="text-footnote text-muted-foreground" role="note">{t('post.cantRemoveLast')}</p>}
      <p className="text-footnote text-muted-foreground">{t('post.mediaReadOnly')}</p>
    </div>
  )
}

export default function EditPostDialog({ seed, onClose }) {
  const t = usePostActionText()
  const [post, setPost] = React.useState(null)       // the full post (feed rows carry only a preview of the text)
  const [loadErr, setLoadErr] = React.useState(null)
  const [start, setStart] = React.useState(null)
  const [draft, setDraft] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const [err, setErr] = React.useState(null)         // { kind, text } shown above the buttons
  const [modErr, setModErr] = React.useState(null)
  const [coverBusy, setCoverBusy] = React.useState(false)
  const [coverPreview, setCoverPreview] = React.useState(null)
  const fileRef = React.useRef(null)
  const savingRef = React.useRef(false)
  const ids = React.useId()

  const load = React.useCallback(async () => {
    setLoadErr(null)
    try {
      const full = await api.posts.get(seed.id)
      setPost(full); setStart(draftFromPost(full)); setDraft(draftFromPost(full)); setErr(null); setModErr(null); setCoverPreview(null)
    } catch (e) {
      if (isNotFound(e)) { showToast(t('post.unavailable'), 'err'); emitPostDeleted({ id: seed.id, own: false }); onClose(); return }
      setLoadErr(e)
    }
  }, [seed.id, onClose, t])
  React.useEffect(() => { load() }, [load])

  const kind = post ? editKind(post) : null
  const dirty = !!post && isDirty(post, start, draft)
  const invalid = post && draft ? validate(post, draft) : null
  const canSave = !!post && dirty && !invalid && !busy && !coverBusy
  useBusy('post-edit', busy || dirty)

  const set = (patch) => { setErr(null); setDraft(d => ({ ...d, ...patch })) }

  /* Every way out (✕, Escape, a click outside, the system back) comes through here. */
  const requestClose = async () => {
    if (busy) return
    if (dirty) {
      const discard = await askAlert({ title: t('post.discardTitle'), message: '', confirmLabel: t('post.discard'), cancelLabel: t('post.keepEditing'), danger: true })
      if (!discard) return
    }
    onClose()
  }

  const pickCover = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !/^image\//.test(file.type)) return
    setCoverBusy(true); setErr(null)
    try {
      const up = await api.media.upload(file, { type: 'IMAGE' })
      const url = bestUrl(up)
      if (!url || !coverUrlOk(url)) { setErr({ kind: 'cover', text: t('post.coverInvalid') }); return }
      setCoverPreview(prev => { if (prev) URL.revokeObjectURL(prev); return URL.createObjectURL(file) })
      set({ coverUrl: url })
    } catch (er) { setErr({ kind: 'cover', text: isOffline(er) ? t('post.offline') : t('post.editFailed') }) }
    finally { setCoverBusy(false) }
  }
  React.useEffect(() => () => { if (coverPreview) URL.revokeObjectURL(coverPreview) }, [coverPreview])

  const save = async () => {
    if (!canSave || savingRef.current) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { setErr({ kind: 'offline', text: t('post.offline') }); return }
    savingRef.current = true
    setBusy(true); setErr(null); setModErr(null)
    try {
      const body = buildPatch(post, start, draft)
      const write = () => writePost(post, body, post.version)
      const textChanged = changedFields(post, start, draft).includes('text')
      /* Text moderation v2: a changed caption is checked like a new post (the advisory nudge, then the write). A REFUSED edit is
         thrown by the server before anything is stored, so the old text stays live; a HELD edit answers 2xx and is said so. */
      const res = textChanged
        ? await moderatedSubmit({ surface: 'caption', text: draft.text, write })
        : { status: 'ok', value: await write() }
      if (res.status === 'edit') return                                   // the person chose Edit: the draft stays
      const saved = res.value
      const said = writeToast(saved, t('post.updated'))
      emitPostUpdated(saved)
      showToast(said.text, said.kind)
      onClose()
    } catch (e) {
      if (isModerationError(e)) setModErr(e)
      else if (isVersionConflict(e)) setErr({ kind: 'conflict', text: t('post.conflict') })
      else if (isNotFound(e)) { showToast(t('post.unavailable'), 'err'); emitPostDeleted({ id: post.id, own: false }); onClose() }
      else if (isOffline(e)) setErr({ kind: 'offline', text: t('post.offline') })
      else if (isCoverInvalid(e)) { setDraft(d => ({ ...d, coverUrl: null })); setCoverPreview(null); setErr({ kind: 'cover', text: t('post.coverInvalid') }) }
      else if (isFieldNotEditable(e)) setErr({ kind: 'field', text: t('post.fieldNotEditable') })
      else if (isNotOwner(e)) setErr({ kind: 'forbidden', text: t('post.notAllowed') })
      else if (isRateLimited(e)) setErr({ kind: 'slow', text: t('post.slow') })
      else setErr({ kind: 'failed', text: t('post.editFailed') })
    } finally { savingRef.current = false; setBusy(false) }
  }

  const has = (f) => post && canEditField(post, f)
  const textLabel = kind === 'TEXT' ? t('post.text') : t('post.caption')

  return (
    <Dialog open onOpenChange={(open) => { if (!open) requestClose() }}>
      <DialogContent showCloseButton={false} data-post-edit data-post-id={seed.id} data-post-version={post?.version ?? ''} onOpenAutoFocus={(e) => { if (!post) e.preventDefault() }}
        className="flex max-h-[94dvh] w-full max-w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden rounded-dialog p-0 sm:max-w-2xl">
        <header className="flex min-h-14 flex-none items-center gap-2 border-b border-border px-2 sm:px-3">
          <button type="button" onClick={requestClose} aria-label={t('post.close')}
            className={cn('grid size-11 flex-none cursor-pointer place-items-center rounded-full text-foreground hover:bg-muted', FOCUS)}><Icon name="close"/></button>
          <DialogTitle className="min-w-0 flex-1 truncate text-lg font-semibold">{t('post.editTitle')}</DialogTitle>
          <Button type="button" onClick={save} disabled={!canSave} aria-busy={busy || undefined} className="h-10 min-w-20 cursor-pointer px-5">
            {busy && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true"/>}
            {busy ? t('post.saving') : t('post.save')}
          </Button>
        </header>
        <DialogDescription className="sr-only">{t('post.mediaReadOnly')}</DialogDescription>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5" aria-busy={!post && !loadErr}>
          {loadErr ? (
            <div role="alert" className="grid justify-items-start gap-3 py-6">
              <p className="text-sm text-foreground">{isOffline(loadErr) ? t('post.offline') : t('post.loadFailed')}</p>
              <Button type="button" variant="secondary" className="cursor-pointer" onClick={load}>{t('post.retry')}</Button>
            </div>
          ) : !post || !draft ? (
            <div className="grid gap-4" role="status" aria-label={t('post.loading')}><Skeleton className="aspect-video w-full rounded-card"/><Skeleton className="h-24 w-full rounded-md"/><Skeleton className="h-10 w-2/3 rounded-md"/></div>
          ) : (
            <div className="grid gap-5">
              <MediaPreview post={post} draft={draft} kind={kind} t={t} coverPreview={coverPreview}
                onRemove={(assetId) => set({ removedMedia: assetId, layoutKey: null })} onKeep={() => set({ removedMedia: null })}/>

              {has('layout') && layoutChoices(post, draft).length > 0 && (
                <Section id={`${ids}-layout`} label={t('post.layout')}>
                  <ArrangementPicker count={mediaCount(post, draft)} value={draft.layoutKey} onChange={(k) => set({ layoutKey: k })}/>
                </Section>
              )}

              {has('text') && (
                <Section id={`${ids}-text`} label={textLabel} hint={t('post.captionHint')}>
                  <MentionBox as="textarea" rows={4} value={draft.text} aria-labelledby={`${ids}-text`} dir="auto" data-edit-text
                    onChange={(e) => { setErr(null); setModErr(null); setDraft(d => ({ ...d, text: e.target.value })) }}
                    className="field min-h-28 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm"/>
                  <ModerationAlert error={modErr} onRetry={save} onDismiss={() => setModErr(null)}/>
                </Section>
              )}

              {has('location') && (
                <Section id={`${ids}-loc`} label={t('post.location')}>
                  <Input value={draft.location} onChange={(e) => set({ location: e.target.value })} placeholder={t('post.locationHint')} aria-labelledby={`${ids}-loc`} maxLength={120} dir="auto"/>
                </Section>
              )}

              {has('visibility') && (
                <Section id={`${ids}-aud`} label={t('post.audience')}>
                  <RadioGroup value={draft.visibility} onValueChange={(v) => set({ visibility: v })} aria-labelledby={`${ids}-aud`} className="gap-1">
                    {VISIBILITY.map(([v, key]) => (
                      <Label key={v} htmlFor={`${ids}-v-${v}`} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 text-sm font-normal hover:bg-muted">
                        <RadioGroupItem id={`${ids}-v-${v}`} value={v}/>{t(key)}
                      </Label>
                    ))}
                  </RadioGroup>
                </Section>
              )}

              {has('commentsOff') && (
                <Section id={`${ids}-cmt`} label={t('post.comments')}>
                  <Label htmlFor={`${ids}-cmt-sw`} className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md px-2 text-sm font-normal hover:bg-muted">
                    <span>{draft.commentsOff ? t('post.commentsOff') : t('post.commentsOn')}</span>
                    <Switch id={`${ids}-cmt-sw`} checked={!draft.commentsOff} onCheckedChange={(on) => set({ commentsOff: !on })}/>
                  </Label>
                </Section>
              )}

              {has('cover') && (
                <Section id={`${ids}-cover`} label={t('post.cover')}>
                  <div className="flex items-center gap-3">
                    <span className="grid h-20 w-14 flex-none place-items-center overflow-hidden rounded-md bg-muted text-muted-foreground" aria-hidden="true">
                      {(coverPreview || post.media?.[0]?.poster) ? <img src={coverPreview || post.media[0].poster} alt="" className="size-full object-cover"/> : <Icon name="image"/>}
                    </span>
                    <Button type="button" variant="secondary" disabled={coverBusy} className="cursor-pointer" onClick={() => fileRef.current?.click()}>
                      {coverBusy ? t('post.saving') : t('post.coverChange')}
                    </Button>
                    <input ref={fileRef} type="file" accept="image/*" hidden tabIndex={-1} aria-hidden="true" onChange={pickCover}/>
                  </div>
                </Section>
              )}
            </div>
          )}
        </div>

        {(err || invalid) && post && (
          <div role="alert" className="flex flex-none flex-wrap items-center gap-3 border-t border-border bg-danger-soft px-4 py-3 text-sm text-danger sm:px-5" data-edit-error={err?.kind || 'invalid'}>
            <span className="min-w-0 flex-1">{err ? err.text : t(invalid)}</span>
            {err?.kind === 'conflict' && <Button type="button" size="sm" variant="secondary" className="cursor-pointer" onClick={load}>{t('post.reload')}</Button>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
