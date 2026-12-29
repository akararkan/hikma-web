/* =========================================================
   Reel flow (record → edit → details) and Story flow (camera → edit → audience) steps (Create-flow brief §3.7, §3.8).

   Web honesty: the browser cannot re-encode or trim video robustly, so a clip over the size limit gets the plain-text
   Trim guidance (VideoSizeNotice) instead of a half-working editor; recording uses MediaRecorder where supported.
   ========================================================= */
import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Icon } from '../ui.jsx'
import { cn } from '@/lib/utils'
import { Pills } from '@/components/nibras/kit'
import { StoryEditor } from '../StoryEditor.jsx'
import VideoSizeNotice from '../VideoSizeNotice.jsx'
import { CameraCapture } from './CameraCapture.jsx'
import { ItemMedia, AudiencePicker, StepCols, StepColumn, Group, Notice, DropZone, Stage, PillButton, fieldCls, hintCls } from './stepParts.jsx'
import { useFlow } from './flowContext.js'
import { useCreateText } from '../../lib/createStrings.js'
import { useObjectUrl } from '../../hooks/useObjectUrl.js'
import { getVideoMaxBytes } from '../../lib/videoLimit.js'
import { LIMITS, AUDIENCES, REPLY_POLICIES, REPLY_LABEL, AUDIENCE_LABEL } from '../../lib/create/flow.js'
import { captureFrame } from '../../lib/create/probe.js'
import { fetchVideoFile } from '../../lib/create/shareAsReel.js'
import { CARD_COLORS } from '../../lib/create/textCard.js'

/* ---------------------------------------------------------------- reel · 1 record / upload */
export function ReelRecordStep() {
  const { t } = useCreateText()
  const { flow, addFiles, notices } = useFlow()
  const inputRef = React.useRef(null)
  const [cam, setCam] = React.useState(false)
  const loc = useLocation()
  const nav = useNavigate()
  const [preload, setPreload] = React.useState(null)           // null | 'loading' | { error }
  /* "Share it as a Reel" from a post card: the router state carries the post's video; fetch it once and hand it to the
     same addFiles() a picked clip uses (validation, probe, cover frame, upload queue unchanged). */
  React.useEffect(() => {
    const pre = loc.state?.preloadVideo
    if (!pre || flow.items.length) return undefined
    const ctl = new AbortController()
    setPreload('loading')
    nav(loc.pathname, { replace: true, state: null })          // consume it: a reload or Back must not refetch
    fetchVideoFile(pre, { signal: ctl.signal, maxBytes: getVideoMaxBytes() }).then(async (file) => { await addFiles([file]); setPreload(null) })
      .catch((e) => { if (e?.name !== 'AbortError') setPreload({ error: e?.code === 'TOO_LARGE' ? 'reelPreloadTooLarge' : 'reelPreloadFailed' }) })
    return () => ctl.abort()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const clip = flow.items[0] || null
  const hasCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'
  const [over, setOver] = React.useState(false)
  const messages = (
    <>
      {notices.length > 0 && <Notice>{notices.map((n, i) => <div key={i}>{n}</div>)}</Notice>}
      {preload === 'loading' && <Notice>{t('reelPreloading')}</Notice>}
      {preload?.error && <Notice tone="danger" role="alert">{t(preload.error)}</Notice>}
    </>
  )
  const zone = (
    <DropZone icon="video" compact={!!clip} over={over} title={t('reelPick')} note={t('reelTooLong', { n: LIMITS.reelMaxSeconds })}
      onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false) }}
      onDrop={e => { e.preventDefault(); setOver(false); addFiles(Array.from(e.dataTransfer?.files || []).filter(f => /^video\//.test(f.type)).slice(0, 1)) }}>
      <PillButton onClick={() => inputRef.current?.click()}>{t('reelUpload')}</PillButton>
      {hasCamera && <PillButton variant="outline" onClick={() => setCam(true)}><Icon name="camera" className="sm"/> {t('reelRecord')}</PillButton>}
    </DropZone>
  )
  const extras = (
    <>
      <input ref={inputRef} type="file" accept="video/*" hidden onChange={e => { addFiles(Array.from(e.target.files || []).slice(0, 1)); e.target.value = '' }}/>
      {cam && <CameraCapture mode="video" maxSeconds={LIMITS.reelMaxSeconds} onCapture={f => { setCam(false); addFiles([f]) }} onClose={() => setCam(false)}/>}
    </>
  )
  if (!clip) return <StepColumn className="max-w-[44rem]">{messages}{zone}{extras}</StepColumn>
  return (
    <StepCols media={<Stage portrait><ItemMedia item={clip} controls fit="contain"/></Stage>}>
      {messages}
      <p className={cn(hintCls, 'text-callout text-foreground')}>{t('reelClipReady')}{clip.durationMs ? ` · ${t('reelLength', { n: Math.round(clip.durationMs / 1000) })}` : ''}</p>
      {clip.size > getVideoMaxBytes() && <VideoSizeNotice file={clip.file} onTrimmed={(f) => addFiles([f])}/>}
      {zone}
      {extras}
    </StepCols>
  )
}

/* ---------------------------------------------------------------- reel · 2 edit (cover frame; trimming is guidance only on the web) */
export function ReelEditStep() {
  const { t } = useCreateText()
  const { flow, patch, addFiles } = useFlow()
  const clip = flow.items[0] || null
  const url = useObjectUrl(clip?.file)
  const videoRef = React.useRef(null)
  const [coverUrl, setCoverUrl] = React.useState(null)
  const durMs = clip?.durationMs || 0
  const over = durMs > LIMITS.reelMaxSeconds * 1000
  const pick = async (ms) => {
    patch({ cover: { timeMs: ms } })
    if (videoRef.current) videoRef.current.currentTime = ms / 1000
  }
  const useFrame = async () => {
    const blob = clip?.file ? await captureFrame(clip.file, flow.cover.timeMs).catch(() => null) : null
    setCoverUrl(prev => { if (prev) URL.revokeObjectURL(prev); return blob ? URL.createObjectURL(blob) : null })
  }
  React.useEffect(() => () => { if (coverUrl) URL.revokeObjectURL(coverUrl) }, [coverUrl])
  if (!clip) return <StepColumn><p className={hintCls}>{t('reelNeedVideo')}</p></StepColumn>
  const frameText = t('reelCoverFrame', { n: (flow.cover.timeMs / 1000).toFixed(1) })
  return (
    <StepCols media={
      <Stage portrait>
        {url && <video ref={videoRef} src={url} controls playsInline preload="metadata" style={{ objectFit: 'contain' }}/>}
      </Stage>
    }>
      {over && <Notice tone="danger" role="alert">{t('reelOverLength', { n: LIMITS.reelMaxSeconds })} {t('reelTrimGuide')}</Notice>}
      {clip.size > getVideoMaxBytes() && <VideoSizeNotice file={clip.file} onTrimmed={(f) => addFiles([f])}/>}
      {durMs > 0 && (
        <Group title={t('reelCover')} htmlFor="cf-cover" hint={`${t('reelCoverHelp')} · ${frameText}`}>
          <input id="cf-cover" type="range" min="0" max={durMs} step="100" value={flow.cover.timeMs} className="min-h-11 w-full cursor-pointer accent-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-valuetext={frameText} onChange={e => pick(Number(e.target.value))}/>
          <div className="flex flex-wrap items-center gap-3">
            <PillButton variant="outline" onClick={useFrame}><Icon name="image" className="sm"/> {t('reelCoverUse')}</PillButton>
            {coverUrl && <img src={coverUrl} alt="" className="aspect-[9/16] h-28 rounded-card object-cover"/>}
          </div>
        </Group>
      )}
    </StepCols>
  )
}

/* ---------------------------------------------------------------- story · 1 camera / gallery / text card */
export function StoryCameraStep() {
  const { t } = useCreateText()
  const { flow, patch, addFiles, notices } = useFlow()
  const inputRef = React.useRef(null)
  const [cam, setCam] = React.useState(null)             // null | 'photo' | 'video'
  const [mode, setMode] = React.useState(flow.items.length || !flow.storyText ? 'media' : 'text')
  const color = flow.storyBg || CARD_COLORS[0]
  const hasCamera = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
  const item = flow.items[0] || null
  const [over, setOver] = React.useState(false)
  const modes = (
    <Pills label={t('stepCamera')} value={mode} onChange={setMode} className="px-0 pb-0"
      items={[{ value: 'media', label: t('storyModeMedia'), icon: 'image' }, { value: 'text', label: t('storyModeText'), icon: 'compose' }]}/>
  )
  const messages = notices.length > 0 && <Notice>{notices.map((n, i) => <div key={i}>{n}</div>)}</Notice>
  const camera = cam && <CameraCapture mode={cam} maxSeconds={LIMITS.storyMaxSeconds} onCapture={f => { setCam(null); addFiles([f]) }} onClose={() => setCam(null)}/>

  if (mode === 'text') {
    return (
      <StepCols media={<div data-cf="story-card" className="mx-auto grid aspect-[9/16] h-[min(68dvh,42rem)] max-w-full place-items-center overflow-hidden rounded-card p-6 text-center text-2xl font-semibold text-overlay-foreground [overflow-wrap:anywhere]" style={{ background: cardBg(color) }} dir="auto">{flow.storyText || t('storyTextPlaceholder')}</div>}>
        {modes}
        {messages}
        <Group>
          <textarea className={cn(fieldCls, 'min-h-32 resize-y leading-normal')} dir="auto" maxLength={400} placeholder={t('storyTextPlaceholder')} aria-label={t('storyModeText')} value={flow.storyText} onChange={e => patch({ storyText: e.target.value })}/>
          <div className="text-end text-xs tabular-nums text-muted-foreground" dir="ltr">{(flow.storyText || '').length}/400</div>
        </Group>
        <Group>
          <div className="flex flex-wrap gap-3" role="radiogroup" aria-label={t('storyBgColor', { n: '' })}>
            {CARD_COLORS.map((c, i) => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={t('storyBgColor', { n: i + 1 })}
                className={cn('size-11 cursor-pointer rounded-full outline-none ring-offset-2 ring-offset-background focus-visible:ring-2 focus-visible:ring-ring', color === c && 'ring-2 ring-primary')}
                style={{ background: c }} onClick={() => patch({ storyBg: c })}/>
            ))}
          </div>
        </Group>
        {camera}
      </StepCols>
    )
  }
  const zone = (
    <DropZone icon="image" compact={!!item} over={over} note={`${t('storyLifetime')} · ${t('reelTooLong', { n: LIMITS.storyMaxSeconds })}`}
      onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false) }}
      onDrop={e => { e.preventDefault(); setOver(false); addFiles(Array.from(e.dataTransfer?.files || []).slice(0, 1)) }}>
      <PillButton onClick={() => inputRef.current?.click()}>{t('pickBrowse')}</PillButton>
      {hasCamera && <PillButton variant="outline" onClick={() => setCam('photo')}><Icon name="camera" className="sm"/> {t('pickCamera')}</PillButton>}
      {hasCamera && typeof MediaRecorder !== 'undefined' && <PillButton variant="outline" onClick={() => setCam('video')}><Icon name="video" className="sm"/> {t('reelRecord')}</PillButton>}
    </DropZone>
  )
  const input = <input ref={inputRef} type="file" accept="image/*,video/*" hidden onChange={e => { addFiles(Array.from(e.target.files || []).slice(0, 1)); e.target.value = '' }}/>
  if (!item) return <StepColumn className="max-w-[44rem]">{modes}{messages}{zone}{input}{camera}</StepColumn>
  return (
    <StepCols media={<Stage portrait><ItemMedia item={item} controls fit="contain"/></Stage>}>
      {modes}
      {messages}
      {item.mediaKind === 'VIDEO' && item.size > getVideoMaxBytes() && <VideoSizeNotice file={item.file} onTrimmed={(f) => addFiles([f])}/>}
      {zone}
      {input}
      {camera}
    </StepCols>
  )
}

/** A text story's card: the chosen colour deepening towards the bottom (the colours are user content from lib/create/textCard.js). */
const cardBg = (color) => `linear-gradient(180deg, ${color}, color-mix(in oklch, ${color} 35%, var(--scrim)))`

/* ---------------------------------------------------------------- story · 2 edit (the existing rich editor, for photo/video stories) */
export function StoryEditStep() {
  const { t } = useCreateText()
  const { flow, patch, setItems } = useFlow()
  const item = flow.items[0] || null
  const [editing, setEditing] = React.useState(false)
  if (editing && item?.file) {
    return (
      <StoryEditor initialMedia={item.file} onCancel={() => setEditing(false)}
        onSave={(draft) => {
          if (draft?.media) setItems([{ ...item, file: draft.media, name: draft.media.name || item.name, size: draft.media.size, type: draft.media.type, blobKey: null, mediaKind: draft.kind === 'VIDEO' ? 'VIDEO' : 'IMAGE' }])
          patch({ caption: draft?.textContent || '', poll: draft?.poll || null, storyEdited: true })
          setEditing(false)
        }}/>
    )
  }
  if (!item) {
    return (
      <StepColumn>
        <div data-cf="story-card" className="mx-auto grid aspect-[9/16] h-[min(68dvh,42rem)] max-w-full place-items-center overflow-hidden rounded-card p-6 text-center text-2xl font-semibold text-overlay-foreground [overflow-wrap:anywhere]" style={{ background: cardBg(flow.storyBg || CARD_COLORS[0]) }} dir="auto">{flow.storyText}</div>
      </StepColumn>
    )
  }
  return (
    <StepCols media={<Stage portrait><ItemMedia item={item} controls fit="contain"/></Stage>}>
      <Group>
        <p className="text-callout leading-normal text-foreground">{t('storyEditorHelp')}{flow.storyEdited ? ` · ${t('storyEdited')}` : ''}</p>
        <div><PillButton onClick={() => setEditing(true)}><Icon name="compose" className="sm"/> {t('storyOpenEditor')}</PillButton></div>
      </Group>
    </StepCols>
  )
}

/* ---------------------------------------------------------------- story · 3 audience + replies + lifetime */
export function StoryAudienceStep() {
  const { t } = useCreateText()
  const { flow, patch } = useFlow()
  return (
    <StepColumn>
      <Group title={t('storyAudience')}>
        <AudiencePicker options={AUDIENCES.STORY} value={flow.audience} onChange={v => patch({ audience: v })} name="saud" label={t('storyAudience')}/>
      </Group>
      <Group title={t('storyReply')} >
        <AudiencePicker options={REPLY_POLICIES} labels={REPLY_LABEL} value={flow.replyPolicy} onChange={v => patch({ replyPolicy: v })} name="srep" label={t('storyReply')}/>
        <p className={hintCls}>{t('storyLifetime')}</p>
      </Group>
      <p className={cn(hintCls, 'rounded-card bg-muted px-3.5 py-3')} role="status">{t('storySummary', { audience: t(AUDIENCE_LABEL[flow.audience]), reply: t('storyReplyBy', { who: t(REPLY_LABEL[flow.replyPolicy]) }), life: t('storyLifetime') })}</p>
    </StepColumn>
  )
}
