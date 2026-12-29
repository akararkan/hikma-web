/* =========================================================
   Post flow steps (Create-flow brief §3.3–§3.6): pick → edit → layout → details.
   Each step reads/writes the flow state (FlowContext); rules live in lib/create/flow.js.
   ========================================================= */
import React from 'react'
import { Icon } from '../ui.jsx'
import { cn } from '@/lib/utils'
import { MentionBox } from '../MentionBox.jsx'
import { HashtagAssist } from '../search/HashtagAssist.jsx'
import VideoSizeNotice from '../VideoSizeNotice.jsx'
import { CameraCapture } from './CameraCapture.jsx'
import {
  ItemMedia, AudiencePicker, ToggleRow, StepCols, StepColumn, Group, Notice, DropZone, Stage, Tile, PillButton, TextButton,
  fieldCls, hintCls, labelCls, tileGridCls, chipCls, badgeCls,
} from './stepParts.jsx'
import { useFlow } from './flowContext.js'
import { useCreateText } from '../../lib/createStrings.js'
import { useObjectUrls } from '../../hooks/useObjectUrl.js'
import { getVideoMaxBytes } from '../../lib/videoLimit.js'
import { fmtBytes } from '../../lib/fileMeta.js'
import {
  LIMITS, AUDIENCES, moveItem, removeItem, ratioLabel,
} from '../../lib/create/flow.js'
import { FILTERS, CROPS, editImage } from '../../lib/create/imageEdit.js'
import { probeFile } from '../../lib/create/probe.js'
import CwdLayoutStep from '../media/LayoutStep.jsx'
import LayoutRow from '../media/LayoutRow.jsx'
import MediaLayoutView from '../media/MediaLayoutView.jsx'
import { toLayoutInputs } from '../../lib/create/layoutApply.js'
import { draftItems } from '../../lib/layoutDraft.js'
import ArrangementPicker from '../media/ArrangementPicker.jsx'
import { initLayoutDraft, draftLayout, draftLayoutKey } from '../../lib/create/arrangement.js'

const numCls = 'absolute end-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-primary text-xs font-bold tabular-nums text-primary-foreground'

/* ---------------------------------------------------------------- 1 · pick */
export function PickStep() {
  const { t } = useCreateText()
  const { flow, addFiles, setItems, notices, dismissNotices } = useFlow()
  const inputRef = React.useRef(null)
  const [over, setOver] = React.useState(false)
  const [camera, setCamera] = React.useState(false)
  const [activeId, setActiveId] = React.useState(null)
  const items = flow.items
  const active = items.find(i => i.id === activeId) || items[items.length - 1] || null
  const full = items.length >= LIMITS.maxItems

  const onDrop = (e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer?.files) }
  const hasCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
  /* The whole step is the drop target (the same handler as before); the dashed zone shows the highlight. */
  const dropProps = {
    onDragOver: (e) => { e.preventDefault(); setOver(true) },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false) },
    onDrop,
  }

  const noticeBox = notices.length > 0 && (
    <Notice>
      {notices.map((n, i) => <div key={i}>{n}</div>)}
      <TextButton onClick={dismissNotices}>{t('dismiss')}</TextButton>
    </Notice>
  )
  const zone = (compact) => (
    <DropZone compact={compact} over={over} title={t('pickDrop')}
      note={full ? t('pickMax', { n: LIMITS.maxItems }) : t('pickSelected', { n: items.length }, items.length)}>
      <PillButton onClick={() => inputRef.current?.click()} disabled={full}>{t('pickBrowse')}</PillButton>
      {hasCamera && <PillButton variant="outline" onClick={() => setCamera(true)} disabled={full}><Icon name="camera" className="sm"/> {t('pickCamera')}</PillButton>}
    </DropZone>
  )
  const extras = (
    <>
      <input ref={inputRef} type="file" multiple accept="image/*,video/*" hidden onChange={e => { addFiles(e.target.files); e.target.value = '' }}/>
      {camera && <CameraCapture mode="photo" onCapture={f => { setCamera(false); addFiles([f]) }} onClose={() => setCamera(false)}/>}
    </>
  )

  if (!active) {
    return (
      <StepColumn className="max-w-[44rem]" {...dropProps}>
        {noticeBox}
        {zone(false)}
        {extras}
      </StepColumn>
    )
  }
  return (
    <div {...dropProps}>
      <StepCols media={
        <>
          <Stage label={t('pickPreviewOf', { name: active.name })}>
            <ItemMedia item={active} controls fit="contain"/>
            {active.width && active.height && <span data-cf="ratio" className={badgeCls} dir="ltr">{ratioLabel(active.width, active.height)}</span>}
          </Stage>
          {active.mediaKind === 'VIDEO' && active.size > getVideoMaxBytes() && <VideoSizeNotice file={active.file}/>}
        </>
      }>
        {noticeBox}
        <ul className={tileGridCls} aria-label={t('pickSelected', { n: items.length }, items.length)}>
          {items.map((it, i) => (
            <Tile key={it.id} active={active?.id === it.id} missing={it.missing}>
              <ItemMedia item={it}/>
              <button type="button" className="absolute inset-0 cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" aria-label={t('pickPreviewOf', { name: it.name })} onClick={() => setActiveId(it.id)}/>
              <button type="button" data-cf="num" className={cn(numCls, 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring')} aria-label={`${t('pickOrder', { n: i + 1 })}. ${t('pickRemove', { name: it.name })}`} title={t('pickRemove', { name: it.name })}
                onClick={() => setItems(list => removeItem(list, it.id))}>{i + 1}</button>
              {it.mediaKind === 'VIDEO' && it.size > getVideoMaxBytes() && <span className={cn(badgeCls, 'start-1.5 bottom-1.5')} title={t('pickTooLong')}>{fmtBytes(it.size)}</span>}
            </Tile>
          ))}
        </ul>
        {zone(true)}
        {extras}
      </StepCols>
    </div>
  )
}

/* ---------------------------------------------------------------- 2 · edit */
export function EditStep() {
  const { t } = useCreateText()
  const { flow, setItems, patchItem } = useFlow()
  const items = flow.items
  const [activeId, setActiveId] = React.useState(null)
  const [drag, setDrag] = React.useState(null)       // { from, to }
  const [working, setWorking] = React.useState(false)
  const active = items.find(i => i.id === activeId) || items[0] || null
  const activeIndex = active ? items.findIndex(i => i.id === active.id) : -1

  const apply = async (opts) => {
    if (!active || active.mediaKind !== 'IMAGE' || !active.file) return
    setWorking(true)
    try {
      const file = await editImage(active.file, opts)
      const meta = await probeFile(file)
      patchItem(active.id, { file, name: file.name, size: file.size, type: file.type, blobKey: null, ...(meta ? { width: meta.width, height: meta.height } : {}) })
    } catch { /* an unreadable image keeps its original */ } finally { setWorking(false) }
  }

  if (!items.length) return <StepColumn><p className={hintCls}>{t('editNone')}</p></StepColumn>
  return (
    <StepCols media={active && (
      <Stage label={t('pickPreviewOf', { name: active.name })} className={working ? 'opacity-70' : undefined}>
        <ItemMedia item={active} controls fit="contain"/>
        {active.width && active.height && <span className={badgeCls} dir="ltr">{ratioLabel(active.width, active.height)}</span>}
      </Stage>
    )}>
      <Group hint={t('editHint')}>
        <ul className={tileGridCls}>
          {items.map((it, i) => (
            <Tile key={it.id} draggable active={active?.id === it.id} dragging={drag?.from === i} dropTarget={!!drag && drag.to === i && drag.from !== i}
              onDragStart={() => setDrag({ from: i, to: i })} onDragOver={e => { e.preventDefault(); setDrag(d => (d ? { ...d, to: i } : d)) }}
              onDrop={e => { e.preventDefault(); if (drag) setItems(list => moveItem(list, drag.from, i)); setDrag(null) }} onDragEnd={() => setDrag(null)}>
              <ItemMedia item={it}/>
              <button type="button" className="absolute inset-0 cursor-pointer rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" aria-label={t('itemNumber', { n: i + 1 })} onClick={() => setActiveId(it.id)}/>
              <span className={numCls} aria-hidden="true">{i + 1}</span>
            </Tile>
          ))}
        </ul>
      </Group>

      {active && (
        <>
          <Group>
            <h3 className={labelCls}>{t('itemNumber', { n: activeIndex + 1 })} · <span dir="auto" className="font-normal text-muted-foreground [overflow-wrap:anywhere]">{active.name}</span></h3>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={chipCls} disabled={activeIndex <= 0} onClick={() => setItems(list => moveItem(list, activeIndex, activeIndex - 1))}>{t('moveEarlier')}</button>
              <button type="button" className={chipCls} disabled={activeIndex >= items.length - 1} onClick={() => setItems(list => moveItem(list, activeIndex, activeIndex + 1))}>{t('moveLater')}</button>
              <button type="button" className={cn(chipCls, 'text-danger')} onClick={() => setItems(list => removeItem(list, active.id))}>{t('pickRemove', { name: '' }).trim() || t('deleteItem')}</button>
            </div>
          </Group>

          {active.mediaKind === 'IMAGE' && (
            <>
              <Group title={t('editFilter')}>
                <div className="flex flex-wrap items-center gap-2">{FILTERS.map(f => <button key={f.key} type="button" className={chipCls} disabled={working} onClick={() => apply({ filter: f.key })}>{f.key === 'none' ? t('editFilterOriginal') : f.label}</button>)}</div>
              </Group>
              <Group title={t('editCrop')}>
                <div className="flex flex-wrap items-center gap-2">{CROPS.map(c => <button key={c.key} type="button" className={chipCls} disabled={working} onClick={() => c.ratio && apply({ crop: c.key })}>{c.label}</button>)}
                  <button type="button" className={chipCls} disabled={working} onClick={() => apply({ rotate: 3 })}>{t('editRotateLeft')}</button>
                  <button type="button" className={chipCls} disabled={working} onClick={() => apply({ rotate: 1 })}>{t('editRotateRight')}</button>
                </div>
                {working && <p className={hintCls} role="status">{t('editWorking')}</p>}
              </Group>
            </>
          )}
        </>
      )}
    </StepCols>
  )
}

/* ---------------------------------------------------------------- 3 · layout (the media-layout work: components/media/*) */
/** The flow's items in the layout panel's input shape, with local object URLs (revoked on change). */
function useLayoutItems(items) {
  /* The object URLs follow the FILES, not the item objects: autosave and every caption / alt-text edit hand back a new
     items array with the same files, and remaking the URLs then blanked the preview for a moment. */
  const [files, setFiles] = React.useState(() => items.map(i => i.file))
  if (files.length !== items.length || files.some((f, i) => f !== items[i].file)) setFiles(items.map(i => i.file))
  const urls = useObjectUrls(files)
  return React.useMemo(() => toLayoutInputs(items, urls), [items, urls])
}

export function LayoutStep() {
  const { t } = useCreateText()
  const { flow, patch } = useFlow()
  const inputs = useLayoutItems(flow.items)
  // The panel keeps its own draft and reports every change as a result; we store the latest and apply it when sharing.
  if (!inputs.length || inputs.some(i => !i.url)) return <StepColumn><p className={hintCls}>{t('layoutNoneNeeded')}</p></StepColumn>
  return (
    /* The panel lays itself out: preview on the start side, the options on the end side, once its box is wide enough
       (a container query in styles/nibras/create.css), one column otherwise — the same panel the layout sheet shows. */
    <div data-cf="body" className="nbc-layout-host">
      <CwdLayoutStep items={inputs} value={layoutValue(flow)} onChange={(r) => patch(layoutPatch(r))}/>
    </div>
  )
}

/* ---------------------------------------------------------------- 4 · details (post + reel) */
/* The layout result plus the picked arrangement (`flow.layoutKey` — it outlives a cleared result, so adding or removing
   an item keeps the pick while it still applies). */
const layoutValue = (flow) => ({ ...(flow.layoutResult || {}), layoutKey: flow.layoutKey ?? null })
const layoutPatch = (r) => ({ layoutResult: r, ...(r && 'layoutKey' in r ? { layoutKey: r.layoutKey } : {}) })

/** The post as the feed will draw it (the same MediaLayoutView), full size, from the layout chosen so far — and, for
 *  several items, the Columns / Rows / Grid / Slides picker right under it, as in the mobile composer. */
function PostPreview({ inputs, value, onLayoutKey }) {
  const draft = React.useMemo(() => initLayoutDraft(inputs, { ...(value || {}) }), [inputs, value])
  const shown = React.useMemo(() => draftItems(inputs, draft), [inputs, draft])
  return (
    <>
      <div data-cf="preview" className="overflow-hidden rounded-card bg-sunken">
        <MediaLayoutView items={shown} layout={draftLayout(draft, inputs)}/>
      </div>
      <ArrangementPicker count={shown.length} value={draftLayoutKey(draft, inputs)} onChange={onLayoutKey}/>
    </>
  )
}

export function DetailsStep() {
  const { t } = useCreateText()
  const { kind, flow, patch, patchItem } = useFlow()
  const set = (p) => patch(p)
  const inputs = useLayoutItems(flow.items)
  const layoutReady = inputs.length > 0 && !inputs.some(i => !i.url)
  const lv = React.useMemo(() => layoutValue({ layoutResult: flow.layoutResult, layoutKey: flow.layoutKey }), [flow.layoutResult, flow.layoutKey])
  const clip = kind === 'REEL' ? flow.items[0] : null

  const media = kind === 'POST'
    ? (layoutReady && (
      <>
        <PostPreview inputs={inputs} value={lv} onLayoutKey={(k) => patch({ layoutKey: k })}/>
        {/* The "Layout" row: current layout name + tiny preview; opens the layout sheet (components/media). */}
        <LayoutRow items={inputs} value={lv} onChange={(r) => patch(layoutPatch(r))}/>
      </>
    ))
    : clip ? <Stage portrait><ItemMedia item={clip} controls fit="contain"/></Stage> : null

  const form = (
    <>
      <Group title={t('detailsCaption')} htmlFor="cf-caption">
        <HashtagAssist value={flow.caption} onChange={v => set({ caption: v })} enabled>
          <MentionBox as="textarea" id="cf-caption" className={cn(fieldCls, 'min-h-32 resize-y leading-normal')} dir="auto" placeholder={t('detailsCaptionPlaceholder')} value={flow.caption} onChange={e => set({ caption: e.target.value })}/>
        </HashtagAssist>
        <div className={cn('text-end text-xs tabular-nums', flow.caption.length > LIMITS.captionMax ? 'text-danger' : 'text-muted-foreground')} dir="ltr">{flow.caption.length}/{LIMITS.captionMax}</div>
      </Group>

      <Group title={t('detailsAudience')}>
        <AudiencePicker options={AUDIENCES[kind]} value={flow.audience} onChange={v => set({ audience: v })}/>
      </Group>

      {kind === 'POST' && flow.items.length > 0 && (
        <Group title={t('detailsAlt')} hint={t('detailsAltHint')}>
          {flow.items.map((it, i) => (
            <div key={it.id} className="flex items-center gap-3">
              <div className="size-12 flex-none overflow-hidden rounded-md bg-muted [&>img]:size-full [&>video]:size-full"><ItemMedia item={it}/></div>
              <input className={fieldCls} dir="auto" maxLength={LIMITS.altMax} aria-label={`${t('detailsAlt')} · ${t('itemNumber', { n: i + 1 })}`} value={it.alt || ''} onChange={e => patchItem(it.id, { alt: e.target.value })}/>
            </div>
          ))}
        </Group>
      )}

      <Group title={t('detailsSettings')}>
        <div className="flex flex-col">
          <ToggleRow label={t('detailsNoComments')} checked={flow.settings.commentsOff} onChange={v => set(f => ({ settings: { ...f.settings, commentsOff: v } }))}/>
          <ToggleRow label={t('detailsHideLikes')} checked={flow.settings.hideLikes} onChange={v => set(f => ({ settings: { ...f.settings, hideLikes: v } }))}/>
          <ToggleRow label={t('detailsAllowDownload')} checked={flow.settings.allowDownload} onChange={v => set(f => ({ settings: { ...f.settings, allowDownload: v } }))}/>
        </div>
      </Group>
    </>
  )
  return media ? <StepCols media={media}>{form}</StepCols> : <StepColumn>{form}</StepColumn>
}
