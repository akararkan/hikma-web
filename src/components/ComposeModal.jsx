/* =========================================================
   Compose modal — TEXT / EMBEDDED / REEL / VOICE / QUESTION / STORY
   ---------------------------------------------------------
   Real media upload: when files are attached we POST the
   MULTIPART create endpoint (POST_API §6.2) which streams the
   binaries to R2. Otherwise we POST the JSON create (§6.1).
   Only backend-supported fields are sent.
   ========================================================= */
import React from 'react'
import { Icon, Avatar, showToast } from './ui.jsx'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useModalFocus } from '../lib/useModalFocus.js'
import { MentionBox } from './MentionBox.jsx'
import { HashtagAssist } from './search/HashtagAssist.jsx'
import { SoundPicker } from './SoundPicker.jsx'
import { AudioMixSheet } from './AudioMixSheet.jsx'
import { DEFAULT_MIX, withMix, soundLabel } from '../lib/soundMix.js'
import { TagInput } from './TagInput.jsx'
import { CoverPicker } from './qna/CoverPicker.jsx'
import { uploadCoverPayload } from '../api/qna.js'
import { coverErrorText } from '../lib/qnaView.js'
import { uiLang } from '../lib/uiLang.js'
import { StoryEditor } from './StoryEditor.jsx'
import { ReelStudio } from './ReelStudio.jsx'
import { overlayFile, overlayText } from '../lib/reelOverlay.js'
import { ModerationAlert } from './Moderation.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/index.js'
import { normalizeTags } from '../api/tags.js'
import { isHeld, isModerationError, moderationText } from '../lib/moderation.js'
import { writeToast } from '../lib/textmod/outcome.js'
import { preflight, afterWrite } from '../lib/textmod/check.js'
import { MEDIA_MODERATION_UNAVAILABLE } from '../api/uploadErrors.js'
import { useCooldown } from '../hooks/useCooldown.js'
import { validateFiles } from '../lib/fileMeta.js'
import { isVideoUploadError, videoErrorText, currentVideoLang } from '../lib/videoLimit.js'
import VideoSizeNotice from './VideoSizeNotice.jsx'
import { useVideoLimit } from './useVideoLimit.js'
import { media as mediaApi } from '../api/media.js'
import { publishByImageIds } from '../lib/optimizedPublish.js'
import FileChip from './FileChip.jsx'
import { useDraftSaver } from '../lib/update/useBusy.js'

/* New-pipeline photo publishing (lib/optimizedPublish.js): presigned upload → create by id when the server says
   the optimized image API is on for this user; otherwise the legacy multipart create below runs unchanged. */
const OPT_DEPS = {
  capabilities: () => mediaApi.capabilities(),
  upload: (file, opts) => mediaApi.upload(file, opts),
  imageStatus: id => mediaApi.imageStatus(id),
}

const TABS = [
  { key:'TEXT',       icon:'compose', label:'Post' },
  { key:'EMBEDDED',   icon:'image',   label:'Photo' },
  { key:'REEL',       icon:'reels',   label:'Reel' },
  { key:'VOICE_POST', icon:'mic',     label:'Voice' },
  { key:'QUESTION',   icon:'qna',     label:'Ask' },
  { key:'STORY',      icon:'compose', label:'Story' },
]
const VIS = [
  { key:'PUBLIC',         icon:'globe', label:'Public' },
  { key:'FOLLOWERS_ONLY', icon:'users', label:'Followers' },
  { key:'ONLY_ME',        icon:'lock',  label:'Only me' },
]
const PLACEHOLDER = {
  TEXT:'Share knowledge with the community…',
  EMBEDDED:'Say something about your photos…',
  REEL:'Write a caption for your reel…',
  VOICE_POST:'Add a short description for your voice note…',
  QUESTION:"Add context, what you've already read, and what you're unsure about…",
  STORY:'Add text to your story…',
}
/* A reel is a video OR a photo: a still reel plays for STILL_SECS with whatever
   sound is attached, the same way Facebook turns a photo into a reel. */
const ACCEPT = { EMBEDDED:'image/*,video/*', REEL:'video/*,image/*', STORY:'image/*,video/*' }
const STILL_SECS = 30

/* Draft autosave (see the effect pair in the component). */
const DRAFT_KEY = 'ika:composeDraft'
const DRAFT_TTL = 48 * 3600 * 1000     // stale drafts die after two days
function writeComposeDraft({ tab, text, title, vis, qTags, qKeywords }) {
  try {
    if (!(text.trim() || title.trim() || qTags.length || qKeywords.trim())) { localStorage.removeItem(DRAFT_KEY); return }
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 1, at: Date.now(), tab, text, title, vis, qTags, qKeywords }))
  } catch { /* quota / private mode — drafts are best-effort */ }
}


// view visibility ('FOLLOWERS') → backend PostVisibility enum (for edit prefill)
const VIS_TO_ENUM = { PUBLIC:'PUBLIC', FOLLOWERS:'FOLLOWERS_ONLY', FOLLOWERS_ONLY:'FOLLOWERS_ONLY', ONLY_ME:'ONLY_ME', CLOSE_FRIENDS:'CLOSE_FRIENDS' }

/* Map the documented POST error envelopes (§3) + the multipart-create
   custom bodies (§6.2) to a friendly, accurate message for the toast. */
function composeError(e) {
  const code = e?.code, status = e?.status
  /* Moderation FIRST, and specifically before the `post_create_failed` arm
     below. The multipart create endpoint wraps the service call in a bare
     `catch (Exception)`, so a refusal comes back as that same 500 with the
     moderation sentence in `message` and no errorCode at all — the generic
     "uploaded but the post failed and was rolled back" line would then be a
     flat lie about a content decision. isBlocked() (via isModerationError)
     owns that discrimination; see the MULTIPART_BLOCK note in lib/moderation.js.
     The normal composer path never reaches here — a moderation failure renders
     as <ModerationAlert/> inside the modal — but this helper is the file's one
     error-to-copy funnel and must not be the thing that mistranslates it. */
  if (isModerationError(e)) return moderationText(e)
  /* Video upload contract (413 VIDEO_TOO_LARGE, SIZE_MISMATCH, …) and the HEIC refusal: the localized sentence. */
  if (isVideoUploadError(e)) return videoErrorText(e, currentVideoLang())
  if (code === 'IMAGE_HEIC_UNSUPPORTED') return e?.message || 'This photo format is not supported. Please choose a JPEG or PNG.'
  /* The image gate's scorer-down 503 (FAIL_CLOSED only). Transient, unlike the
     MEDIA_NSFW_BLOCKED refusal that isModerationError now owns: the right ask
     is "try again in a moment" with the files kept staged — which the generic
     error path already does. Server copy wins; this is the offline fallback. */
  if (code === MEDIA_MODERATION_UNAVAILABLE) return e?.message || 'Image screening is temporarily unavailable — please try again in a moment.'
  if (code === 'upload_failed')      return 'Media upload failed — nothing was published. Please try again.'        // §6.2 (502)
  if (code === 'post_create_failed') return 'Media uploaded but the post failed and was rolled back. Try again.'    // §6.2 (500)
  if (status === 401)                                      return 'Please sign in to publish.'                       // bare body (§2)
  if (status === 413 || code === 'FILE_TOO_LARGE')         return 'That file is too large.'                         // §3 (413)
  if (status === 415 || code === 'UNSUPPORTED_MEDIA_TYPE') return 'That file type is not supported.'                 // §3 (415)
  if (status === 429 || code === 'RATE_LIMITED')           return 'You are posting too fast — wait a moment.'        // §3 (429)
  if (code === 'VALIDATION_FAILED' && e?.fieldErrors?.length) return e.fieldErrors[0].message                       // §3 fieldErrors
  return e?.message || 'Could not publish'
}

/* Story preview chip inside the compose modal — shown after the user has
   designed something via <StoryEditor>. Clicking it reopens the editor. */
function StoryDraftPreview({ draft, onEdit, onClear }) {
  const [url, setUrl] = React.useState(null)
  React.useEffect(() => {
    if (!draft?.media) return
    const u = URL.createObjectURL(draft.media)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [draft?.media])
  return (
    <div className="flex items-center gap-4 rounded-card bg-muted p-3">
      <div className="relative aspect-[9/16] w-24 flex-none overflow-hidden rounded-card bg-sunken bg-cover bg-center" style={{ backgroundImage: url ? `url("${url}")` : undefined }}>
        {draft?.kind === 'VIDEO' && <span className="absolute start-1.5 top-1.5 inline-flex items-center gap-1 rounded-pill bg-scrim px-2 py-0.5 text-xs font-semibold text-overlay-foreground [&_.ico]:size-3"><Icon name="video"/>Video</span>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <b className="text-callout font-semibold text-foreground">Story ready</b>
        <small className="text-footnote text-muted-foreground">Tap to keep editing, or hit Publish.</small>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" className="h-9 cursor-pointer max-sm:h-11" onClick={onEdit}><Icon name="compose" className="xs"/>Edit</Button>
          <Button type="button" variant="ghost" size="sm" className="h-9 cursor-pointer text-danger hover:text-danger max-sm:h-11" onClick={onClear}><Icon name="close" className="xs"/>Discard</Button>
        </div>
      </div>
    </div>
  )
}

/* ---- presentation pieces of the dialog (Tailwind + shadcn; no behaviour of their own) ---- */
const cmField = 'w-full min-h-11 rounded-md border border-input bg-transparent px-3 py-2.5 text-base text-foreground outline-none placeholder:text-placeholder focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50'
const cmRound = 'grid size-11 flex-none cursor-pointer place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 sm:size-10 [&_.ico]:size-5'

/** The big dashed target of the photo / reel / story tabs. A real button: Enter and Space open the picker too. */
function ComposeDrop({ icon, title, note, over, onClick, ...drop }) {
  return (
    <button type="button" onClick={onClick} {...drop}
      className={cn('grid w-full cursor-pointer place-items-center gap-1.5 rounded-card border-2 border-dashed px-4 py-7 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
        over ? 'border-primary bg-accent ring-4 ring-ring/25' : 'border-border bg-sunken hover:bg-accent')}>
      <span className="mb-1 grid size-12 place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-6"><Icon name={icon}/></span>
      <b className="text-callout font-semibold text-foreground">{title}</b>
      <span className="text-footnote text-muted-foreground">{note}</span>
    </button>
  )
}

/** A row that opens one of the reel desks (audio mix, text & stickers). */
function ComposeRow({ icon, title, note, onClick }) {
  return (
    <button type="button" onClick={onClick}
      className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-card bg-muted px-3 py-2 text-start outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
      <span className="grid size-10 flex-none place-items-center rounded-full bg-background text-foreground [&_.ico]:size-5"><Icon name={icon}/></span>
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="text-callout font-semibold text-foreground">{title}</b>
        <small className="truncate text-footnote text-muted-foreground">{note}</small>
      </span>
      <span className="flex-none text-muted-foreground rtl:-scale-x-100 [&_.ico]:size-4"><Icon name="chevright"/></span>
    </button>
  )
}

/** The shell: a centred dialog (about 36rem) from 600 px, the whole screen on phones. It owns the three focus duties
 *  (lib/useModalFocus.js: focus in, Tab kept inside, focus back to the opener) and Escape. `overlay open` stay on the
 *  scrim on purpose: the story player and the create flow look for `.overlay.open` to know a dialog owns Escape. */
function ComposeShell({ labelledBy, onClose, children }) {
  const ref = React.useRef(null)
  useModalFocus(ref, '[data-compose-first]')
  const onKeyDown = (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return        // a mention / hashtag popup closes itself first
    if (document.querySelector('[data-appsheet]')) return       // a sheet on top (sound picker) owns Escape
    e.stopPropagation()
    onClose()
  }
  return (
    <div data-compose className="overlay open nb fixed inset-0 flex items-stretch justify-center overflow-hidden bg-scrim p-0 sm:items-center sm:p-6"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={labelledBy} onKeyDown={onKeyDown}
        className="flex w-full flex-col overflow-hidden bg-popover text-popover-foreground shadow-lg duration-200 animate-in fade-in-0 zoom-in-95 sm:h-auto sm:max-h-[min(90dvh,54rem)] sm:max-w-[36rem] sm:rounded-card sm:border sm:border-border">
        {children}
      </div>
    </div>
  )
}

export function ComposeModal({ type = 'TEXT', editPost = null, onClose, onPublished, onEdited }) {
  const { user } = useAuth()
  const me = user || { full: 'You', initials: 'Y', avc: 'linear-gradient(135deg,#1f4e7e,#00172f)' }
  const isEdit = !!editPost   // edit mode → PATCH /api/v1/posts/{id} (§6.4)

  const [tab, setTab] = React.useState(isEdit ? (editPost.type || 'TEXT') : type)
  const [text, setText] = React.useState(isEdit ? (editPost.body || '') : '')
  const [vis, setVis] = React.useState(isEdit ? (VIS_TO_ENUM[editPost.visibility] || 'PUBLIC') : 'PUBLIC')
  const [title, setTitle] = React.useState('')
  const [qTags, setQTags] = React.useState([])         // QUESTION tags — chip array (server caps at 30, §8.5)
  const [qKeywords, setQKeywords] = React.useState('') // QUESTION free-text search keywords
  const [qLocked, setQLocked] = React.useState(false)  // QUESTION answersLocked on create
  const [qMax, setQMax] = React.useState('')           // QUESTION maxAnswers ('' = unlimited)
  const [qCover, setQCover] = React.useState({ file: null, removed: false })   // QUESTION optional cover (cropped 16:9 File)
  const [files, setFiles] = React.useState([])
  const [sound, setSound] = React.useState(null)
  const [mix, setMix] = React.useState(DEFAULT_MIX)      // authored balance, set before publishing
  const [overlay, setOverlay] = React.useState(null)     // REEL: text / emoji / sticker layer
  const [studio, setStudio] = React.useState(false)
  const [voiceover, setVoiceover] = React.useState(null) // REEL: narration recorded in the mix sheet
  const [mixSheet, setMixSheet] = React.useState(false)
  const [recording, setRecording] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [cooldown, startCooldown] = useCooldown()       // 429 countdown — draft kept, Publish disabled for the hint
  const [storyEditor, setStoryEditor] = React.useState(false)   // STORY: open the rich editor
  const [storyDraft, setStoryDraft] = React.useState(null)      // editor result: { kind, media, thumbnail, textContent }
  /* Set when a story published but its poll sticker was REFUSED: the story id
     the reworded sticker must attach to. Publish becomes sticker-only while
     this is set; discarded with the modal. */
  const pollTarget = React.useRef(null)
  /* A moderation refusal is the one failure that must NOT close the modal or
     toast: the draft is the only copy of the text, the message is the only
     guidance the server gives, and a toast takes both away in 3.6s. It renders
     as a band under the header, beside the Publish button that produced it. */
  const [modErr, setModErr] = React.useState(null)

  /* ---- draft autosave --------------------------------------------------
     The TEXT side of the draft survives a refresh/accidental close via
     localStorage: body, question title/tags/keywords and the visibility
     choice, saved debounced and cleared on a successful publish. Files,
     recordings and story designs are deliberately NOT persisted — a File
     can't round-trip through storage, and pretending it did would restore a
     post missing its media. Edit mode never touches drafts: its source of
     truth is the post being edited. Restore only fires when the modal opens
     on the same tab the draft was written in, and only into pristine fields. */
  const draftBooted = React.useRef(false)
  React.useEffect(() => {
    if (isEdit || draftBooted.current) return
    draftBooted.current = true
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
      if (!d || d.v !== 1 || d.tab !== tab) return
      if (Date.now() - (d.at || 0) > DRAFT_TTL) { localStorage.removeItem(DRAFT_KEY); return }
      if (text || title) return
      if (typeof d.text === 'string' && d.text) setText(d.text)
      if (typeof d.title === 'string' && d.title) setTitle(d.title)
      if (VIS.some(v => v.key === d.vis)) setVis(d.vis)
      if (Array.isArray(d.qTags) && d.qTags.length) setQTags(d.qTags)
      if (typeof d.qKeywords === 'string' && d.qKeywords) setQKeywords(d.qKeywords)
      if (d.text || d.title) showToast('Draft restored')
    } catch { /* unreadable draft — start clean */ }
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (isEdit) return
    const t = setTimeout(() => writeComposeDraft({ tab, text, title, vis, qTags, qKeywords }), 400)
    return () => clearTimeout(t)
  }, [isEdit, tab, text, title, vis, qTags, qKeywords])
  /* A Refresh (update prompt, docs/update/WEB.md) writes the draft at once, without waiting for the 400 ms debounce above. */
  useDraftSaver(() => { if (!isEdit) writeComposeDraft({ tab, text, title, vis, qTags, qKeywords }) })

  const fileRef = React.useRef(null)
  const docRef = React.useRef(null)          // "Document/File" picker — any type
  const [upProg, setUpProg] = React.useState(null)   // multipart create progress (0..1)
  const upAbortRef = React.useRef(null)
  /* The preview tile stays the composer's audible copy of the clip — hover
     previews silently, a tap plays it out loud at the authored level. The full
     mixing surface is the "Mix your audio" sheet, which owns its own preview. */
  const clipRef = React.useRef(null)
  const recRef = React.useRef(null)
  const chunksRef = React.useRef([])
  const visOptions = tab === 'STORY' ? [...VIS, { key:'CLOSE_FRIENDS', icon:'users', label:'Close friends' }] : VIS
  const visMeta = visOptions.find(v => v.key === vis) || VIS[0]
  const heading = isEdit ? 'Edit post' : tab === 'QUESTION' ? 'Ask a question' : tab === 'STORY' ? 'Add to your story' : 'Create'

  // reset attachments when switching tabs
  React.useEffect(() => { setFiles([]); setRecording(false); setSound(null); setMix(DEFAULT_MIX); setOverlay(null); setVoiceover(null); if (vis === 'CLOSE_FRIENDS' && tab !== 'STORY') setVis('PUBLIC') }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps

  // live media thumbnails — images, videos AND audio get object URLs so the
  // gallery can show the real media (revoked on change/unmount)
  const previews = React.useMemo(
    () => files.map(f => ({
      name: f.name,
      size: f.size,
      mime: f.type,
      isImage: f.type.startsWith('image'),
      isVideo: f.type.startsWith('video'),
      isAudio: f.type.startsWith('audio'),
      url: /^(image|video|audio)\//.test(f.type) ? URL.createObjectURL(f) : null,
    })),
    [files],
  )
  React.useEffect(() => () => previews.forEach(p => p.url && URL.revokeObjectURL(p.url)), [previews])

  // a REEL whose attachment is a photo → the still-reel flow (30s + a sound)
  const stillReel = tab === 'REEL' && !!files[0] && files[0].type.startsWith('image')

  const pickFiles = () => fileRef.current?.click()
  const pickDocs = () => docRef.current?.click()
  const [oversizeVideo, setOversizeVideo] = React.useState(null)
  useVideoLimit()   // reads the server's limit once so the picker's courtesy check matches it
  const addFiles = (picked) => {
    if (!picked.length) return
    /* Fail fast (size caps, blocked types) before staging — the server
       re-checks everything authoritatively. */
    const { ok, errors } = validateFiles(picked, tab === 'STORY' ? 'story' : 'post')
    errors.forEach(({ file, reason }) => showToast(`${file.name}: ${reason}`))
    // An oversize video also gets the explanation + "how much of it fits" panel (VideoSizeNotice) until something else is picked.
    setOversizeVideo(errors.find(x => x.code === 'VIDEO_TOO_LARGE')?.file || null)
    if (!ok.length) return
    setFiles(prev => (tab === 'REEL' ? ok.slice(0, 1) : [...prev, ...ok]))
  }
  const onPicked = (e) => { addFiles(Array.from(e.target.files || [])); e.target.value = '' }
  // real drag & drop onto the drop zones (previously click-only)
  const [dragOver, setDragOver] = React.useState(false)
  const dropProps = {
    onDragOver: (e) => { e.preventDefault(); setDragOver(true) },
    onDragLeave: () => setDragOver(false),
    onDrop: (e) => { e.preventDefault(); setDragOver(false); addFiles(Array.from(e.dataTransfer?.files || [])) },
  }
  const removeFile = (i) => setFiles(fs => fs.filter((_, idx) => idx !== i))

  /* ---- voice recording ---- */
  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mr = new MediaRecorder(stream)
      chunksRef.current = []
      mr.ondataavailable = (e) => chunksRef.current.push(e.data)
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' })
        setFiles([new File([blob], 'voice-note.webm', { type: 'audio/webm' })])
        stream.getTracks().forEach(t => t.stop())
      }
      mr.start(); recRef.current = mr; setRecording(true)
    } catch {
      showToast('Microphone unavailable — upload an audio file instead')
      fileRef.current?.click()
    }
  }
  const stopRec = () => { try { recRef.current?.stop() } catch { /* ignore */ } setRecording(false) }
  const voiceTap = () => { if (recording) stopRec(); else if (files.length) setFiles([]); else startRec() }

  /* Every text setter goes through these: a refusal is about THIS text, so it
     dies the moment the text changes. Left standing it would keep accusing a
     draft the author has already rewritten — and rewriting is the ONLY way
     forward out of a block, so the panel must never look like a verdict on the
     new words. */
  const editText = (v) => { setModErr(null); setText(v) }
  const editTitle = (v) => { setModErr(null); setTitle(v) }

  /* The "it went up" line, told honestly.
     A held post comes back as an ordinary 200 whose `status` is PENDING_REVIEW:
     it exists, it carries our text, and it is visible to nobody but us until it
     clears. Saying "Published" there would claim something the author cannot
     check for themselves — held posts are dropped from EVERY list endpoint, the
     author's own profile and home feed included, so the card this composer hands
     to the feed is the only place that post can be seen at all until it clears.
     (PENDING and IN_REVIEW collapse into that one wire string, so a post can
     only ever reach the 'checking' state — never 'review'.) */
  const announce = (created) => {
    if (isHeld(created)) showToast('Posted — being checked. Only you can see it until it clears.', 'warn')
    else showToast('Published')
  }

  /* ---- publish ---- */
  const publish = async () => {
    setBusy(true)
    setModErr(null)
    try {
      /* Text moderation v2: when the person taps Publish (never while typing), ask the server whether this text would hurt someone. Only a
         `nudge` shows anything: "Edit" returns to the composer with the draft untouched; "Post anyway" carries on. Any trouble = carry on,
         and the write endpoint decides again. Not for stories' drawn text (it is baked into a picture) and not for media with no words. */
      const wording = tab === 'QUESTION' ? [title, text].filter(Boolean).join('\n') : (tab === 'STORY' ? (storyDraft?.textContent || text || '') : text)
      let pfDecision = null
      if ((wording || '').trim() && !(tab === 'STORY' && pollTarget.current)) {
        const pf = await preflight({ surface: isEdit || tab !== 'QUESTION' ? 'caption' : 'comment', text: wording })
        if (pf.status === 'edit') return
        pfDecision = pf.decision
      }
      if (isEdit) {
        // PATCH /api/v1/posts/{id} — EditPostCommand (§6.4). Every field is
        // nullable ("leave untouched"); the composer edits body + visibility.
        // The PATCH response shape has been a moving target (Jackson aliasing
        // fix landed May 2026), so we re-fetch the canonical state via GET
        // and broadcast THAT — guarantees the feed/post page show what the
        // server actually stored, including re-extracted hashtags.
        const patched = await api.posts.edit(editPost.id, { textContent: text, visibility: vis })
        let fresh
        try { fresh = await api.posts.get(editPost.id) } catch { /* fall back below */ }
        /* A HELD edit is a normal 200 that already APPLIED the new text and
           flipped `status` to PENDING_REVIEW — the post keeps our words and
           loses its audience until the verdict lands. A REJECTED edit never
           reached the row at all and arrives in the catch below, with the old
           text still live. Carry the status through the fallback too, or a
           failed re-read would silently downgrade a held post to "published". */
        const saved = fresh || {
          ...editPost,
          body: text,
          visibility: vis === 'FOLLOWERS_ONLY' ? 'FOLLOWERS' : vis,
          status: patched?.status || editPost.status,
        }
        const heldEdit = isHeld(saved)
        onEdited?.(saved)
        showToast(heldEdit ? 'Saved — being checked. Only you can see the change until it clears.' : 'Post updated',
          heldEdit ? 'warn' : 'ok')
        afterWrite(pfDecision)       // the care card (off unless the server flag is on), after a successful write only
        onClose(); return

      } else if (tab === 'QUESTION') {
        // CreateQuestionRequest (QNA_API §6.1): title, body, tags[], keywords, answersLocked, maxAnswers
        // Tags are already normalized by TagInput; re-normalize defensively (SEARCH_API §8.5).
        const tags = normalizeTags(qTags)
        const maxAnswers = qMax.trim() ? Math.max(1, parseInt(qMax, 10) || 0) || null : null
        // The cover goes up first: a refused image lands in the catch below with the question still unposted.
        const coverReq = qCover.file ? await uploadCoverPayload(qCover.file) : {}
        const created = await api.qna.create({ title, body: text, tags, keywords: qKeywords.trim() || undefined, answersLocked: qLocked, maxAnswers, ...coverReq })
        /* Text moderation v2: a held question answers 2xx with `held: true`. It is the author's alone for now, so the toast says it is
           being checked (never "posted"). The event still reaches the author's own list (the server shows an author their own held
           question); other pages never hear it as "new for everyone" because `held` rides in the detail. */
        const qt = writeToast(created, 'Question posted')
        showToast(qt.text, qt.kind)
        window.dispatchEvent(new CustomEvent('ika:question-created', { detail: created }))

      } else if (tab === 'STORY') {
        /* Second pass after a refused poll sticker: the STORY itself already
           exists (pollTarget holds its id), so only the reworded sticker is
           resubmitted — re-creating the story would post it twice. Media/text
           changes made in the editor meanwhile cannot apply to the published
           frame; the sticker is the only part still in flight. */
        if (pollTarget.current && storyDraft?.poll) {
          const { question, optionA, optionB, x, y } = storyDraft.poll
          try {
            await api.stories.attachPoll(pollTarget.current, { question, optionA, optionB, posX: Math.round(x), posY: Math.round(y) })
          } catch (e) {
            if (isModerationError(e)) { setModErr(e); return }   // still refused — keep the draft, try other words
            throw e
          }
          pollTarget.current = null
          showToast('Poll added to your story')
          window.dispatchEvent(new CustomEvent('ika:story-created'))
          try { localStorage.removeItem(DRAFT_KEY) } catch { /* best-effort */ }
          onClose()
          return
        }
        let created
        let pollErr = null      // a refused poll sticker, reported after the story's own line
        // Prefer the rich-editor result (flattened PNG with text layers baked
        // in) over a raw file. Falls back to a text-only story if nothing was
        // designed.
        if (storyDraft?.media) {
          const fd = new FormData()
          fd.append('storyType', storyDraft.kind || 'IMAGE')
          fd.append('visibility', vis)
          const caption = (storyDraft.textContent || text || '').trim()
          if (caption) fd.append('textContent', caption)
          fd.append('media', storyDraft.media)
          if (storyDraft.thumbnail) fd.append('thumbnail', storyDraft.thumbnail)
          /* A still image story can be published by id from the optimized pipeline; videos/thumbnails stay multipart. */
          const byId = (storyDraft.kind || 'IMAGE') === 'IMAGE' && !storyDraft.thumbnail
            ? await publishByImageIds([storyDraft.media], ids => api.stories.create({
                storyType: 'IMAGE', visibility: vis, textContent: caption || null, mediaId: ids[0],
              }), OPT_DEPS)
            : { fallback: true }
          created = byId.fallback ? await api.stories.createMultipart(fd) : byId.created
          // Attach the poll sticker (if any) once the story exists — best-effort,
          // a failed poll shouldn't sink the published story. posX/posY carry the
          // authored placement so the viewer can honour it once the backend stores them.
          if (storyDraft.poll && (created?.storyId || created?.id)) {
            const { question, optionA, optionB, x, y } = storyDraft.poll
            const req = { question, optionA, optionB, posX: Math.round(x), posY: Math.round(y) }
            /* Still best-effort — the story is up and a failed sticker must not
               sink it — but a REFUSED poll is a content decision, not a hiccup,
               and swallowing it made the sticker vanish with nothing said. Poll
               text is scored with submitOrRefuse, which turns even a merely
               borderline question (or the classifier simply being unreachable)
               into a hard 400, so this is the likeliest refusal in the whole
               story flow. Held here, not toasted here: there is one toast
               element, and the "Story added" line below would overwrite it. */
            await api.stories.attachPoll(created.storyId || created.id, req).catch(e => { pollErr = e })
          }
        } else if (files.length) {
          // Legacy path — user attached a file without opening the editor.
          const fd = new FormData()
          fd.append('storyType', files[0].type.startsWith('video') ? 'VIDEO' : 'IMAGE')
          fd.append('visibility', vis)
          if (text) fd.append('textContent', text)
          fd.append('media', files[0])
          const byId = files[0].type.startsWith('image')
            ? await publishByImageIds([files[0]], ids => api.stories.create({
                storyType: 'IMAGE', visibility: vis, textContent: text || null, mediaId: ids[0],
              }), OPT_DEPS)
            : { fallback: true }
          created = byId.fallback ? await api.stories.createMultipart(fd) : byId.created
        } else {
          created = await api.stories.create({ storyType: 'TEXT', visibility: vis, textContent: text })
        }
        /* Stories DO carry a marker (`moderationStatus: PENDING | IN_REVIEW`,
           null once approved) and, unlike posts, the author keeps getting the
           row back from /stories/by-author — so the honest line here is that it
           went up but nobody else has it yet. */
        const heldStory = isHeld(created)
        if (pollErr && isModerationError(pollErr)) {
          /* The STORY is up — only the sticker was refused, and refused text
             must keep its draft (rule 1's sibling: a toast destroys it). Keep
             the modal open with the poll intact, show the sentence inline, and
             remember the story id so Publish now retries JUST the sticker. */
          pollTarget.current = created.storyId || created.id
          window.dispatchEvent(new CustomEvent('ika:story-created', { detail: created }))   // the frame itself is real
          setModErr(pollErr)
          return
        }
        if (pollErr) {
          showToast('Your story is up, but the poll sticker could not be added', 'warn')
        } else {
          showToast(heldStory ? 'Story added — being checked. Only you can see it until it clears.' : 'Story added',
            heldStory ? 'warn' : 'ok')
        }
        // refresh the story tray in place — no reload needed
        window.dispatchEvent(new CustomEvent('ika:story-created', { detail: created }))

      } else if (files.length) {
        // multipart create — streams binaries to R2 (POST_API §6.2)
        const fd = new FormData()
        fd.append('postType', tab)               // PostType enum (§4)
        fd.append('visibility', vis)             // PostVisibility enum (§4)
        /* Words placed ON the reel are words the reel says, so they go into the
           text the server scores. overlay.json is opaque binary to moderation;
           without this, a sticker would be an unmoderated text channel. */
        const onFrame = tab === 'REEL' ? overlayText(overlay) : ''
        const body = [text, onFrame].filter(Boolean).join('\n')
        if (body) fd.append('textContent', body)
        // VOICE_POST carries a display label for the audio track (§5 / §6.1).
        if (tab === 'VOICE_POST') fd.append('audioTrackName', (files[0].name || 'Voice note').replace(/\.[^./\\]+$/, ''))
        /* A picked Sound needs BOTH halves. `soundId` is bookkeeping — it
           adopts the sound (§19) and bumps use_count — but the server never
           copies the sound's audio onto the post, so a post that sent only
           `soundId` comes back with `audioTrackUrl: null` and the viewer has
           nothing to play. The track url + label are what make it audible;
           the RAW url is stored so the value stays host-independent. */
        if (sound) {
          fd.append('soundId', sound.id)
          const url = sound.audioUrlRaw || sound.audioUrl
          // …#mix=orig,music,voice — the authored balance (see lib/soundMix.js)
          if (url) fd.append('audioTrackUrl', tab === 'REEL' ? withMix(url, mix) : url)
          fd.append('audioTrackName', soundLabel(sound))
        }
        files.forEach(f => fd.append('files', f)) // §6.2 accepts files/media/file/video/image
        /* AFTER the clip, always: the server takes mediaUrls in part order and
           the first entry is what every cover, repost and share preview uses.
           The voiceover is an ordinary audio part — classifyMedia types it
           AUDIO and the adapters lift it back out as `voiceoverUrl`. */
        if (tab === 'REEL' && voiceover) fd.append('files', voiceover)
        const ovFile = tab === 'REEL' && overlay ? overlayFile(overlay) : null
        if (ovFile) fd.append('files', ovFile)
        const controller = new AbortController()
        upAbortRef.current = controller
        setUpProg(0)
        let created
        try {
          /* Photo posts: by id through the optimized pipeline when it is on for this user (falls back silently). */
          const byId = tab === 'EMBEDDED' && !ovFile && !voiceover
            ? await publishByImageIds(files, ids => api.posts.create({
                postType: tab, visibility: vis, textContent: body || null,
                mediaIds: ids, mediaUrls: [], mediaTypes: [],
                soundId: sound?.id || null,
                audioTrackUrl: sound ? (sound.audioUrlRaw || sound.audioUrl || null) : null,
                audioTrackName: sound ? soundLabel(sound) : null,
              }), OPT_DEPS, { onProgress: setUpProg, signal: controller.signal })
            : { fallback: true }
          created = byId.fallback
            ? await api.posts.createMultipart(fd, { onProgress: setUpProg, signal: controller.signal })
            : byId.created
        } catch (e) {
          /* Deliberate cancel: keep the draft + files staged, no error UI. */
          if (e?.name === 'AbortError') return
          throw e
        } finally {
          setUpProg(null); upAbortRef.current = null
        }
        /* A dropped overlay part is invisible otherwise — the create still
           answers 200 and the author would only find out by opening the reel. */
        if (ovFile && !created?.overlayUrl) showToast('Your reel is up, but the text and stickers could not be attached', 'warn')
        onPublished?.(created); announce(created)

      } else {
        // text-only JSON create (POST_API §6.1)
        const created = await api.posts.create({
          postType: tab, visibility: vis, textContent: text, mediaUrls: [], mediaTypes: [],
          soundId: sound?.id || null,
          // see the multipart branch: `soundId` alone is silent
          audioTrackUrl: sound ? (sound.audioUrlRaw || sound.audioUrl || null) : null,
          audioTrackName: sound ? soundLabel(sound) : null,
        })
        onPublished?.(created); announce(created)
      }
      try { localStorage.removeItem(DRAFT_KEY) } catch { /* best-effort */ }
      afterWrite(pfDecision)
      onClose()
    } catch (e) {
      /* Moderation is not a failed request: nothing here is retriable by
         hammering it, and the text is worth more than the modal. Keep the modal
         open with the draft where it is and render the server's own words
         inline — verbatim, undecorated (rule 1 in lib/moderation.js). Everything
         else stays a toast, because everything else is worth re-trying. */
      if (isModerationError(e)) { setModErr(e); return }
      /* 429 → countdown, not a dead end (error guide §2.3): the draft stays
         where it is and Publish disables for the server's own retry hint. */
      startCooldown(e)
      showToast(coverErrorText(e, uiLang()) || composeError(e), 'err')
    } finally {
      setBusy(false)
    }
  }

  const disabled = busy || cooldown > 0 || (
    isEdit             ? (tab === 'TEXT' && !text.trim()) :
    tab === 'QUESTION' ? !title.trim() :
    tab === 'TEXT'     ? !text.trim() :
    tab === 'REEL'     ? !files.length :
    tab === 'VOICE_POST' ? !files.length :
    tab === 'STORY'    ? !storyDraft?.media :       // editor must produce a design
    /* EMBEDDED */ !files.length && !text.trim()
  )

  // Footer affordances append to the body text (the @ / # then trigger the
  // usual tag/mention flows as the user keeps typing).
  const insertToken = (ch) => { setModErr(null); setText(t => { const s = t || ''; return (s && !/\s$/.test(s) ? s + ' ' : s) + ch }) }

  /* Full-screen surfaces REPLACE the modal while open (the drafts live in
     this component's state, so nothing is lost by unmounting it). */
  if (mixSheet && files[0]) {
    return (
      <AudioMixSheet
        file={files[0]} sound={sound} mix={mix} voiceover={voiceover}
        onClose={(result) => {
          if (result) { setMix(result.mix); setVoiceover(result.voiceover) }
          setMixSheet(false)
        }}
      />
    )
  }
  if (studio && files[0]) {
    return (
      <ReelStudio
        file={files[0]}
        initial={overlay}
        onCancel={() => setStudio(false)}
        onSave={(doc) => { setOverlay(doc); setStudio(false) }}
      />
    )
  }

  // Story editor is a separate full-screen surface; render it instead of the
  // compose modal while it's open so the canvas gets the whole viewport.
  if (storyEditor) {
    return (
      <StoryEditor
        initialMedia={storyDraft?.media || files[0] || null}
        /* The refusal has to travel INTO the editor. A story's caption lives on
           the editor's stage, not in this modal's textarea, so the only way to
           act on "this text was refused" is to reopen the editor — which
           replaces this whole surface. Without these two props the author
           rewrites the caption with the sentence they are trying to satisfy no
           longer on screen. */
        error={modErr}
        onDismissError={() => setModErr(null)}
        onCancel={() => setStoryEditor(false)}
        onSave={(draft) => {
          setStoryDraft(draft)
          /* The draft just changed, so the standing refusal is about wording
             that no longer exists — the same rule editText/editTitle follow.
             Left standing it would accuse a caption the author already fixed. */
          setModErr(null)
          setStoryEditor(false)
        }}
      />
    )
  }

  const count = (tab === 'QUESTION' ? title : text).length
  const publishLabel = busy ? (isEdit ? 'Saving…' : 'Posting…') : cooldown > 0 ? `Wait ${cooldown}s` : isEdit ? 'Save' : tab === 'QUESTION' ? 'Post' : tab === 'STORY' ? 'Add' : 'Publish'
  const cycleVis = () => { const i = visOptions.findIndex(v => v.key === vis); setVis(visOptions[(i + 1) % visOptions.length].key) }
  const tabKey = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl'
    const step = (e.key === 'ArrowRight') !== rtl ? 1 : -1
    const next = TABS[(TABS.findIndex(x => x.key === tab) + step + TABS.length) % TABS.length]
    setTab(next.key)
    const list = e.currentTarget
    requestAnimationFrame(() => list.querySelector('[aria-selected="true"]')?.focus())
  }

  return (
    <ComposeShell labelledBy="compose-title" onClose={onClose}>
      <header className="flex min-h-14 flex-none items-center gap-2 border-b border-separator px-2 py-2 sm:px-3">
        <button type="button" className={cmRound} onClick={onClose} aria-label="Cancel" title="Cancel"><Icon name="close"/></button>
        <h2 id="compose-title" className="min-w-0 flex-1 truncate text-lg font-bold text-foreground">{heading}</h2>
        <Button type="button" data-compose-publish className="h-11 cursor-pointer px-5 sm:h-10" disabled={disabled} onClick={publish}>
          <Icon name="feather" className="sm"/>{publishLabel}
        </Button>
      </header>

      {/* postType is immutable on edit (§6.4 has no postType field) — hide the picker */}
      {!isEdit && (
        <div role="tablist" aria-label="Kind of post" onKeyDown={tabKey} className="flex flex-none gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none]">
          {TABS.map(t => {
            const on = tab === t.key
            return (
              <button key={t.key} type="button" role="tab" aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => setTab(t.key)}
                className={cn('inline-flex h-11 flex-none cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-pill px-4 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring sm:h-9 [&_.ico]:size-4',
                  on ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground hover:bg-accent')}>
                <Icon name={t.icon}/>{t.label}
              </button>
            )
          })}
        </div>
      )}

      {/* Between the header and the SCROLLING body on purpose: the alert has
          to stay next to the Publish button that produced it, and anything
          inside the body can be scrolled out of sight the moment the draft is
          longer than the modal. `onRetry` is inert for posts today — this
          module only ever throws CONTENT_REJECTED, and <ModerationAlert/>
          shows the button for CONTENT_UNDER_REVIEW alone — but a re-submit is
          exactly the right action on the day one of these paths starts
          answering "not yet" instead of "no". */}
      {modErr && (
        <div className="flex-none px-4 pt-3">
          <ModerationAlert error={modErr} onRetry={publish} onDismiss={() => setModErr(null)}/>
        </div>
      )}

      {upProg != null && (
        <div className="flex flex-none items-center gap-3 px-4 pt-3">
          <Progress value={Math.round(upProg * 100)} aria-label="Uploading" className="h-1.5 flex-1 bg-muted rtl:-scale-x-100"/>
          <span className="w-10 flex-none text-end text-footnote tabular-nums text-muted-foreground">{Math.round(upProg * 100)}%</span>
          <button type="button" className={cn(cmRound, 'size-9 sm:size-9 [&_.ico]:size-4')} onClick={() => upAbortRef.current?.abort()}
                  aria-label="Cancel upload" title="Cancel upload">
            <Icon name="close"/>
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-4">
        <div className="flex items-center gap-3">
          <Avatar initials={me.initials} color={me.avc} size={44} src={me.profileImage}/>
          <div className="flex min-w-0 flex-col items-start gap-1">
            <b className="max-w-full truncate text-callout font-semibold text-foreground">{me.full}</b>
            <button type="button" onClick={cycleVis} aria-label={`Audience: ${visMeta.label}. Activate to change.`} title="Change who can see this"
              className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-pill bg-muted px-2.5 text-footnote font-medium text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring max-sm:min-h-9 [&_.ico]:size-3.5">
              <Icon name={visMeta.icon}/>{visMeta.label}
            </button>
          </div>
        </div>

        {/* STORY tab: all text is added INSIDE the StoryEditor design surface
            (baked into the image), so the modal's plain textarea would be
            redundant and confusing. Hide it. Every other tab keeps it. */}
        {tab !== 'STORY' && (
          <div className="flex flex-col gap-2">
            {tab === 'QUESTION' && (
              <input data-compose-first className={cn(cmField, 'border-0 px-0 text-xl font-semibold focus-visible:ring-0')} dir="auto" aria-label="Question" placeholder="What would you like to ask?" value={title} onChange={e => editTitle(e.target.value)}/>
            )}
            {/* Tag help (docs/search/TAG_SEARCH.md §4.7): "#" suggestions with counts, auto-tag chips, state warnings.
                Posts, photos, reels and voice notes only — a question keeps its own tag chips. */}
            <HashtagAssist value={text} onChange={editText} enabled={tab === 'TEXT' || tab === 'EMBEDDED' || tab === 'REEL' || tab === 'VOICE_POST'}>
              <MentionBox as="textarea" data-compose-first={tab === 'QUESTION' ? undefined : ''} dir="auto" placeholder={PLACEHOLDER[tab]} value={text} onChange={e => editText(e.target.value)}
                className="block max-h-[45dvh] min-h-28 w-full resize-none bg-transparent text-lg leading-relaxed text-foreground outline-none [field-sizing:content] placeholder:text-placeholder"/>
            </HashtagAssist>
          </div>
        )}

        {/* hidden file inputs shared by drop zone + attach buttons: the
            Photo/Video picker (typed accept) and — WhatsApp/Telegram style —
            a separate Document/File picker with NO accept filter at all. */}
        {!isEdit && <input ref={fileRef} type="file" hidden accept={ACCEPT[tab] || (tab === 'VOICE_POST' ? 'audio/*' : '*/*')}
          multiple={tab === 'EMBEDDED' || tab === 'STORY'} onChange={onPicked}/>}
        {!isEdit && <input ref={docRef} type="file" hidden multiple onChange={onPicked}/>}

        {/* selected media — live preview gallery (real video frames, playable) */}
        {!isEdit && !!files.length && (
          <div className={cn('grid gap-2', tab === 'REEL' ? 'mx-auto w-full max-w-56 grid-cols-1' : 'grid-cols-2 sm:grid-cols-3')}>
            {previews.map((p, i) => {
              const lead = i === 0 && tab === 'EMBEDDED' && previews.length > 1
              const plain = !p.isImage && !p.isVideo
              return (
                <div key={i} className={cn('relative overflow-hidden rounded-card bg-muted', plain ? 'col-span-full' : tab === 'REEL' ? 'aspect-[9/16]' : 'aspect-square', lead && 'col-span-2 row-span-2')}>
                  {p.isImage && <img src={p.url} alt="" className="size-full object-cover"/>}
                  {p.isVideo && (
                    /* THE audible copy of the clip. It used to be hard-muted,
                       which meant an author could not hear their own video
                       before publishing it — and the sound panel below drives
                       THIS element rather than mounting a second one, because
                       two copies of the same file playing at once is exactly
                       the doubled, out-of-phase audio nobody can mix against.
                       Hover still previews silently; a tap plays it out loud. */
                    <video
                      ref={i === 0 ? clipRef : null}
                      className="size-full cursor-pointer object-cover"
                      src={p.url} playsInline loop preload="metadata"
                      onMouseEnter={e => { const v = e.currentTarget; if (v.paused) { v.muted = true; v.play().catch(() => {}) } }}
                      onMouseLeave={e => { const v = e.currentTarget; if (v.muted) { v.pause(); v.currentTime = 0 } }}
                      onClick={e => {
                        const v = e.currentTarget
                        if (!v.paused && !v.muted) { v.pause(); return }
                        v.muted = false
                        v.volume = mix.orig
                        v.play().catch(() => {})
                      }}
                    />
                  )}
                  {p.isAudio && (
                    <div className="flex items-center gap-3 p-3 pe-12">
                      <span className="grid size-10 flex-none place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-5"><Icon name="music"/></span>
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <b className="truncate text-sm font-semibold text-foreground">{p.name}</b>
                        <audio src={p.url} controls preload="metadata" className="h-9 w-full"/>
                      </div>
                    </div>
                  )}
                  {!p.isImage && !p.isVideo && !p.isAudio && (
                    <div className="p-2 pe-12"><FileChip name={p.name} size={p.size} mime={p.mime}/></div>
                  )}
                  {p.isVideo && <span className="pointer-events-none absolute bottom-1.5 start-1.5 inline-flex items-center gap-1 rounded-pill bg-scrim px-2 py-0.5 text-xs font-medium text-overlay-foreground [&_.ico]:size-3"><Icon name="video"/>hover to play</span>}
                  {lead && <span className="pointer-events-none absolute start-1.5 top-1.5 rounded-pill bg-scrim px-2 py-0.5 text-xs font-semibold text-overlay-foreground">Lead figure</span>}
                  <button type="button" className="absolute end-1.5 top-1.5 grid size-8 cursor-pointer place-items-center rounded-full bg-scrim text-overlay-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:size-11 [&_.ico]:size-4" onClick={() => removeFile(i)} aria-label="Remove"><Icon name="close"/></button>
                  {/* generic files carry their name/size inside the FileChip */}
                </div>
              )
            })}
            {tab === 'EMBEDDED' && (
              <button type="button" className="grid aspect-square cursor-pointer place-items-center content-center gap-1 rounded-card border-2 border-dashed border-border text-footnote font-medium text-muted-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-5" onClick={pickFiles} aria-label="Add more media">
                <Icon name="upload"/><span>Add more</span>
              </button>
            )}
          </div>
        )}

        {!isEdit && oversizeVideo && <VideoSizeNotice file={oversizeVideo}/>}
        {!isEdit && tab === 'EMBEDDED' && (
          <ComposeDrop icon="image" title="Attach figures — drag or browse" note="JPG, PNG, WebP or MP4 · figures appear plate-framed in your post"
            over={dragOver} onClick={pickFiles} {...dropProps}/>
        )}
        {!isEdit && tab === 'EMBEDDED' && (
          <button type="button" className="inline-flex min-h-11 cursor-pointer items-center gap-2 self-start rounded-pill px-3 text-start text-sm font-medium text-link outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-4"
                  onClick={(e) => { e.stopPropagation(); pickDocs() }}>
            <Icon name="paperclip"/>
            <span>Attach a document or file — PDF, dataset, archive, anything</span>
          </button>
        )}
        {!isEdit && tab === 'STORY' && (
          storyDraft?.media ? (
            <StoryDraftPreview draft={storyDraft} onEdit={() => setStoryEditor(true)} onClear={() => setStoryDraft(null)}/>
          ) : (
            <ComposeDrop icon="image" title="Design your story" note="Photo or gradient · add draggable text, fonts, colours, rotation"
              onClick={() => setStoryEditor(true)}/>
          )
        )}
        {!isEdit && tab === 'REEL' && (
          <ComposeDrop icon="reels" title="Attach your reel" note={`MP4 or WebM — or a photo, which plays for ${STILL_SECS} seconds · vertical 9:16`}
            over={dragOver} onClick={pickFiles} {...dropProps}/>
        )}
        {/* A photo reel has no sound of its own: whatever is picked below is
            the ONLY thing anyone will hear. Say so where the choice is made,
            rather than letting the author find out after publishing. */}
        {!isEdit && tab === 'REEL' && stillReel && (
          <p className="flex items-start gap-2 text-sm leading-normal text-muted-foreground [&_.ico]:mt-0.5 [&_.ico]:size-4 [&_.ico]:flex-none">
            <Icon name="clock"/>
            <span>This photo plays for {STILL_SECS} seconds.{' '}
              {sound || voiceover ? 'Your chosen audio plays over it.' : 'Add a sound or record a voiceover below, or it goes out silent.'}</span>
          </p>
        )}
        {!isEdit && tab === 'VOICE_POST' && (
          <div data-compose-voice className="flex flex-col items-center gap-3 rounded-card bg-muted px-4 py-6 text-center">
            <div className={cn('inline-flex items-center gap-2 rounded-pill px-3 py-1 text-footnote font-semibold', recording ? 'bg-danger-soft text-danger' : 'bg-background text-foreground')}>
              <span className={cn('size-2 rounded-full', recording ? 'animate-pulse bg-danger' : files.length ? 'bg-success' : 'bg-muted-foreground')}/>{recording ? 'Recording…' : files.length ? 'Recorded' : 'Ready to record'}
            </div>
            <button type="button" aria-label={recording ? 'Stop recording' : files.length ? 'Discard and re-record' : 'Record a voice note'} onClick={voiceTap}
              className={cn('grid size-[4.5rem] cursor-pointer place-items-center rounded-full text-primary-foreground outline-none transition-transform focus-visible:ring-4 focus-visible:ring-ring active:scale-95 [&_.ico]:size-7', recording ? 'bg-danger' : 'bg-primary')}>
              <Icon name={recording ? 'pause' : files.length ? 'close' : 'mic'}/>
            </button>
            <small className="text-footnote text-muted-foreground">
              {recording ? 'Tap to stop' : files.length ? `${files[0].name} · tap to re-record` : 'Tap to record, or '}
              {!recording && !files.length && <button type="button" className="cursor-pointer rounded-sm font-semibold text-link underline outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={pickFiles}>upload an audio file</button>}
            </small>
          </div>
        )}

        {!isEdit && (tab === 'TEXT' || tab === 'EMBEDDED' || tab === 'REEL') && (
          <SoundPicker value={sound} onChange={setSound}/>
        )}
        {/* The sound desk. The balance is authored HERE and only here — the
            reels viewer has no sliders, so what this sheet sets is what
            every viewer hears (they can mute, nothing more). Also where a
            VOICEOVER is recorded, so it exists for photo reels too. */}
        {!isEdit && tab === 'REEL' && !!files.length && (
          <ComposeRow icon="volume" title="Mix your audio" onClick={() => setMixSheet(true)}
            note={[
              files[0].type.startsWith('video') ? `video ${Math.round(mix.orig * 100)}%` : null,
              sound ? `sound ${Math.round(mix.music * 100)}%` : null,
              voiceover ? `voiceover ${Math.round(mix.voice * 100)}%` : null,
            ].filter(Boolean).join(' · ') || 'Set the levels, or record a voiceover'}/>
        )}
        {/* The overlay studio (draggable text / emoji / stickers, rendered
            live by the reels viewer from overlay.json). */}
        {!isEdit && tab === 'REEL' && !!files.length && (
          <ComposeRow icon="compose" title="Text & stickers" onClick={() => setStudio(true)}
            note={overlay?.items?.length
              ? `${overlay.items.length} ${overlay.items.length === 1 ? 'layer' : 'layers'} placed — tap to edit`
              : 'Add draggable text, emoji and stickers to the clip'}/>
        )}

        {!isEdit && tab === 'QUESTION' && (
          <div data-compose-question className="flex flex-col gap-3 border-t border-separator pt-4">
            <TagInput value={qTags} onChange={setQTags} scope="QUESTION" placeholder="Add tag (e.g. fiqh), Enter to add"/>
            <CoverPicker onChange={setQCover} disabled={busy}/>
            <input className={cmField} aria-label="Search keywords" placeholder="Search keywords (optional, helps discovery)" value={qKeywords} onChange={e => setQKeywords(e.target.value)}/>
            <div className="flex flex-wrap items-center gap-2">
              <input className={cn(cmField, 'max-w-52')} type="number" min="1" aria-label="Max answers" placeholder="Max answers (optional)" value={qMax} onChange={e => setQMax(e.target.value)}/>
              <Button type="button" variant={qLocked ? 'default' : 'outline'} aria-pressed={qLocked} className="h-11 cursor-pointer" onClick={() => setQLocked(v => !v)}>
                <Icon name="lock" className="xs"/>{qLocked ? 'Answers locked' : 'Lock answers'}
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Attach bar + character count */}
      <footer className="flex flex-none items-center justify-between gap-2 border-t border-separator px-2 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:px-3">
        <div className="flex items-center gap-1">
          {!isEdit && <button type="button" className={cmRound} aria-label="Add photo / video" title="Add photo / video" onClick={pickFiles}><Icon name="image"/></button>}
          <button type="button" className={cn(cmRound, 'text-link')} aria-label="Mention someone" title="Mention someone" onClick={() => insertToken('@')}><Icon name="at"/></button>
          <button type="button" className={cn(cmRound, 'text-link')} aria-label="Add hashtag" title="Add hashtag" onClick={() => insertToken('#')}><Icon name="hash"/></button>
        </div>
        <span data-compose-count className={cn('px-2 text-footnote tabular-nums', count > 5000 ? 'font-semibold text-danger' : 'text-muted-foreground')} dir="ltr">{count}/5000</span>
      </footer>
    </ComposeShell>
  )
}
