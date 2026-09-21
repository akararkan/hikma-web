/* =========================================================
   Composer — everything below the thread.
   ---------------------------------------------------------
   Text, attachments (pick · paste · drop), voice notes, emoji,
   and the reply/edit context strip. It is a controlled shell
   around one autogrowing <textarea>; the parent owns sending.

   Decisions worth knowing:
   - Enter sends, Shift+Enter breaks a line — but ONLY on
     pointer-fine devices. On a phone the on-screen Return key
     must insert a newline (there is a send button right there),
     so the shortcut is gated behind a hover/fine-pointer check.
   - Typing pings are fired on keystroke and throttled INSIDE
     ChatContext (one ping / 3s / conversation); the composer
     also sends an explicit stop on submit and on unmount so a
     "…is typing" never sticks after the tab closes.
   - Voice notes record through MediaRecorder into a single Blob
     and are uploaded via the multipart endpoint. The stream's
     tracks are stopped in every exit path — a live mic light
     left on after a cancelled recording is unacceptable.
   - The draft is lifted to the parent by conversation id so
     switching chats and coming back keeps what you typed.
   ========================================================= */
import React from 'react'
import { Icon, showToast } from '../ui.jsx'
import { MentionBox } from '../MentionBox.jsx'
import { ModerationAlert } from '../Moderation.jsx'
import { isModerationError } from '../../lib/moderation.js'
import { Popover } from './Popover.jsx'
import { ACTIVITY, uploadActivityOf } from './activity.js'
import { validateFiles, fmtBytes } from '../../lib/fileMeta.js'
import FileChip from '../FileChip.jsx'

const EMOJI = [
  '😀', '😁', '😂', '🤣', '😊', '😇', '🙂', '😉',
  '😍', '🥰', '😘', '😋', '🤔', '🤫', '🤝', '🙏',
  '🤲', '👍', '👎', '👏', '💪', '✍️', '🕌', '📿',
  '📖', '📚', '✨', '🌙', '⭐', '☀️', '🌸', '🔥',
  '❤️', '💚', '💙', '🤍', '😢', '😭', '😮', '😴',
  '🎉', '✅', '❌', '⚠️', '💡', '🎯', '📌', '🔗',
]

/** Cap: the backend accepts 8000 chars for a message body. */
const MAX_BODY = 8000
/** Attachments per message — keeps one upload request sane. */
const MAX_FILES = 10

const isFinePointer = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(hover: hover) and (pointer: fine)').matches

/** seconds → "0:07" */
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** Bars sampled from a finished voice recording — matches VoiceNote's
 *  WAVE_BARS so the sender's bubble and every receiver draw the note's REAL
 *  amplitude shape instead of the id-seeded synthetic one. */
const VOICE_PEAKS = 40

/** Blob → { waveform, durationMs }. The waveform is base64 peak bytes
 *  (VoiceNote's `peaksOf` wire format: one byte per bar, 0–255), decoded at
 *  8kHz mono — peaks need no fidelity, only shape. `durationMs` is the
 *  decoder's EXACT length: the recording timer floor-counts whole seconds,
 *  and a 4.7s note reported as 4000ms makes the played line hit 100% with
 *  sound still playing. Fails soft: any decode problem returns nulls, the
 *  players fall back to the synthetic shape and the timer's count. */
async function waveformOf(blob) {
  try {
    const buf = await blob.arrayBuffer()
    const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(buf)
    const durationMs = Math.round((audio.duration || 0) * 1000) || null
    const data = audio.getChannelData(0)
    if (!data.length) return { waveform: null, durationMs }
    const step = Math.max(1, Math.floor(data.length / VOICE_PEAKS))
    let out = ''
    for (let i = 0; i < VOICE_PEAKS; i++) {
      let peak = 0
      const end = Math.min(data.length, (i + 1) * step)
      // Stride through the bin: a true max over every sample of a 5-minute
      // note is work the eye cannot see at 40-bar resolution.
      for (let j = i * step; j < end; j += 16) {
        const v = Math.abs(data[j])
        if (v > peak) peak = v
      }
      out += String.fromCharCode(Math.min(255, Math.round(peak * 255)))
    }
    return { waveform: btoa(out), durationMs }
  } catch { return { waveform: null, durationMs: null } }
}

/** seconds → "24h" / "7d" / "90d" — the disappearing-timer badge. */
function ttlLabel(secs) {
  const n = Number(secs) || 0
  if (n <= 0) return ''
  if (n % 86400 === 0) return `${n / 86400}d`
  if (n % 3600 === 0) return `${n / 3600}h`
  return `${Math.round(n / 60)}m`
}

/* Send-later presets. `scheduledAt` is a LOCAL wall-clock string
   (`yyyy-MM-ddTHH:mm:ss`) with no zone suffix, matching the documented
   ScheduleMessageRequest example — appending a `Z` would silently shift
   every scheduled message by the reader's UTC offset. */
function localStamp(d) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`
}

function schedulePresets() {
  const now = new Date()
  const inHour = new Date(now.getTime() + 3600 * 1000)

  const tonight = new Date(now); tonight.setHours(20, 0, 0, 0)
  const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(9, 0, 0, 0)
  const nextWeek = new Date(now); nextWeek.setDate(nextWeek.getDate() + 7); nextWeek.setHours(9, 0, 0, 0)

  const rows = [{ key: 'hour', label: 'In an hour', at: inHour }]
  // "Tonight" is meaningless once it is already past 20:00 — drop it rather
  // than offering a preset the server would reject as being in the past.
  if (tonight > now) rows.push({ key: 'tonight', label: 'Tonight', at: tonight })
  rows.push({ key: 'tomorrow', label: 'Tomorrow morning', at: tomorrow })
  rows.push({ key: 'week', label: 'Next week', at: nextWeek })
  return rows
}

/** The concrete time a preset resolves to, shown beside its label —
 *  "14:52" today/tomorrow, "Fri 09:00" further out. */
function presetTime(d) {
  const t = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  const now = new Date()
  const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1)
  if (d.toDateString() === now.toDateString() || d.toDateString() === tomorrow.toDateString()) return t
  return `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${t}`
}

export function Composer({
  conversationId,
  disabled,
  lockedReason,
  replyTo,
  editing,
  draft = '',
  onDraftChange,
  onSendText,
  onSendFiles,
  onCommitEdit,
  onCancelReply,
  onCancelEdit,
  /* An automated-moderation refusal for the last send/edit, lifted to the
     parent for the same reason `draft` is: the page owns what has to survive
     it (the draft, the reply target, the open edit box), so it also owns the
     one piece of state that says why. `null` when there is nothing to say. */
  moderationError = null,
  onClearModeration,
  /* Files handed back after a RETRY was refused. The composer clears its tray
     when a send fails on the wire, and the retry path then deletes the outbox
     entry that held the File objects — so without this the attachments are
     gone by the time the author is asked to reword the caption. Consumed once,
     then acknowledged through `onRestaged`. */
  restageFiles = null,
  onRestaged,
  onTyping,
  onSchedule,
  onOpenScheduled,
  onExtras,
  scheduledCount = 0,
  disappearingSeconds = 0,
  /* Slow mode: one message per window for NON-admins (the owner and admins
     are exempt server-side). `0` means off, and it is off for an exempt
     caller too — ChatPage resolves that before it reaches here, so this
     component never has to know who is an admin. */
  slowModeSeconds = 0,
  /* Channel admins can post without waking anyone. Only shown where the wire
     supports it (a channel you may post to) — elsewhere `silent` is a field
     the server ignores, and a control that does nothing is worse than none. */
  allowSilent = false,
  placeholder = 'Write a message…',
}) {
  const [files, setFiles] = React.useState([])
  const [emojiOpen, setEmojiOpen] = React.useState(false)
  const [schedOpen, setSchedOpen] = React.useState(false)
  const [customWhen, setCustomWhen] = React.useState('')
  /* The presets and the "no earlier than" floor are stamped ONCE, when the
     picker opens — reading the clock while rendering is impure and would also
     let "Tonight" quietly disappear out from under an open menu at 20:00. */
  const [schedWindow, setSchedWindow] = React.useState({ rows: [], min: '' })
  const [recording, setRecording] = React.useState(false)
  const [recSecs, setRecSecs] = React.useState(0)
  const [dragging, setDragging] = React.useState(false)
  // Send is async; without an in-flight flag the button swaps to the MIC as
  // soon as the draft clears, so a double-click's second hit started a
  // recording instead of being a harmless no-op.
  const [sending, setSending] = React.useState(false)
  /* Upload progress (0..1) while a file send runs; null otherwise. The
     AbortController lets the ✕ next to the bar cancel mid-flight. */
  const [progress, setProgress] = React.useState(null)
  const abortRef = React.useRef(null)
  /* Seconds left before slow mode lets the next message through. Armed
     locally after a successful send AND corrected by a 429 — the server is the
     authority on the window, and its `retryAfterSeconds` is what a second tab
     (or a clock that drifted) is reconciled against. */
  const [cooldown, setCooldown] = React.useState(0)
  const [silent, setSilent] = React.useState(false)

  const taRef = React.useRef(null)
  const dragDepthRef = React.useRef(0)   // dragenter/leave pair counter — see the root div
  const fileRef = React.useRef(null)
  const imageRef = React.useRef(null)
  const emojiWrapRef = React.useRef(null)
  const emojiBtnRef = React.useRef(null)
  const schedBtnRef = React.useRef(null)
  const recRef = React.useRef({ recorder: null, chunks: [], stream: null, timer: null, cancelled: false })
  const secsRef = React.useRef(0)          // `onstop` fires from a stale closure — read the ref
  const previewsRef = React.useRef([])

  const text = draft

  /* ---------- autogrow ---------- */
  /* Has the draft outgrown a single line? The envelope's border-radius turns
     on it: a pill is the right shape for one line and a lozenge for six (see
     `.ch-inputwrap.grown`). */
  const [grown, setGrown] = React.useState(false)
  const resize = React.useCallback(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = 'auto'
    const h = Math.min(160, ta.scrollHeight)
    ta.style.height = `${h}px`
    /* Measured from the element's OWN metrics, never a hard-coded pixel
       height, so changing the composer's font or padding cannot silently
       break the test. An empty box is never "grown": in a narrow composer the
       placeholder itself wraps, and squaring the corners of an empty envelope
       because of a placeholder would be a shape change nobody asked for. */
    const cs = getComputedStyle(ta)
    const line = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.45
    const oneLine = line + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom)
    setGrown(ta.value.length > 0 && h > oneLine + 4)
  }, [])
  React.useEffect(() => { resize() }, [text, resize])

  /* The height depends on the WIDTH as much as on the text, and the width
     moves on its own here: the info / search / starred panels slide into the
     same row as the thread, so the composer can lose 300px without a single
     keystroke. The measurement above only re-ran on `text`, so the box kept a
     height computed for the old width and the re-wrapped draft went on living
     behind an internal scrollbar — with the last lines simply not visible.
     Gated on the width having actually changed: reacting to the height we
     just set ourselves would be a feedback loop. */
  React.useEffect(() => {
    const ta = taRef.current
    if (!ta || typeof ResizeObserver === 'undefined') return undefined
    let lastWidth = ta.clientWidth
    const ro = new ResizeObserver(() => {
      if (ta.clientWidth === lastWidth) return
      lastWidth = ta.clientWidth
      resize()
    })
    ro.observe(ta)
    return () => ro.disconnect()
  }, [resize])

  /* ---------- focus + reset when the conversation or context changes ---------- */
  /* Mirrors the prop for the async tail of recorder.onstop: the waveform
     decode awaits AFTER cleanupRecorder has nulled recRef.recorder, so the
     abort below can no longer see that a recording (now an encode) is in
     flight. The ref lets onstop notice the switch itself. */
  const convoIdRef = React.useRef(conversationId)
  React.useEffect(() => {
    convoIdRef.current = conversationId
    setFiles([])
    setEmojiOpen(false)
    setSchedOpen(false)
    setCustomWhen('')
    /* Switching conversations must ABORT any recording in progress. The
       Composer does not unmount between chats (same element, new props), so
       the unmount teardown never fires here — without this an in-flight voice
       note would be delivered into whichever chat you happened to land on.
       Guarded on the ref so the first mount is a no-op. */
    const r = recRef.current
    if (r.recorder) {
      r.cancelled = true
      try { r.recorder.stop() } catch { /* onstop still runs cleanup */ }
    }
  }, [conversationId])

  React.useEffect(() => {
    if (replyTo || editing) taRef.current?.focus()
  }, [replyTo, editing])

  /* ---------- object-url hygiene for attachment previews ---------- */
  const previewFor = React.useCallback((file) => {
    const url = URL.createObjectURL(file)
    previewsRef.current.push(url)
    return url
  }, [])
  const revokeAll = React.useCallback(() => {
    previewsRef.current.forEach(u => { try { URL.revokeObjectURL(u) } catch { /* noop */ } })
    previewsRef.current = []
  }, [])
  React.useEffect(() => () => revokeAll(), [revokeAll])

  /* Revoke ONE tray's previews rather than all of them. The tray now outlives
     the request that is uploading it (see `submit`), so a file picked while
     that upload is still running would have its preview killed by a blanket
     revoke the moment the earlier send landed. */
  const revokeTray = React.useCallback((tray) => {
    const dead = new Set((tray || []).map(t => t.url).filter(Boolean))
    if (!dead.size) return
    dead.forEach(u => { try { URL.revokeObjectURL(u) } catch { /* noop */ } })
    previewsRef.current = previewsRef.current.filter(u => !dead.has(u))
  }, [])

  /* ---------- emoji popover dismissal ---------- */
  /* Dismissal is Popover's — the picker portals to <body>, so a
     contains() test against this wrapper would read every emoji click as an
     outside click and close before the character was inserted. */

  /* ---------- attachments ---------- */
  const addFiles = React.useCallback((incoming) => {
    const picked = Array.from(incoming || []).filter(Boolean)
    if (!picked.length) return
    /* Fail fast on doomed files (size cap / blocked type) BEFORE the tray:
       waiting through a 100MB upload the server is guaranteed to refuse is
       the worst version of this error. The server re-checks everything. */
    const { ok: list, errors } = validateFiles(picked, 'chat')
    errors.forEach(({ file, reason }) => showToast(`${file.name}: ${reason}`))
    if (!list.length) return
    setFiles(prev => {
      const room = MAX_FILES - prev.length
      if (room <= 0) { showToast(`Up to ${MAX_FILES} attachments per message`); return prev }
      if (list.length > room) showToast(`Only ${room} more attachment${room === 1 ? '' : 's'} fit`)
      const added = list.slice(0, room).map(f => ({
        file: f,
        url: f.type.startsWith('image/') || f.type.startsWith('video/') ? previewFor(f) : null,
      }))
      return [...prev, ...added]
    })
  }, [previewFor])

  /* Re-stage the files handed back by a refused RETRY. Consumed exactly once:
     onRestaged() clears the parent's copy, so `restageFiles` is null on the
     next render and the guard below stops a second staging even if addFiles
     changes identity in between. */
  React.useEffect(() => {
    if (!restageFiles?.length) return
    addFiles(restageFiles)
    onRestaged?.()
  }, [restageFiles, addFiles, onRestaged])

  const removeFile = (idx) => setFiles(prev => prev.filter((_, i) => i !== idx))

  const onPaste = (e) => {
    const items = Array.from(e.clipboardData?.files || [])
    if (items.length) { e.preventDefault(); addFiles(items) }
  }

  /* ---------- live activity (typing / recording / sending) ----------
     `onTyping` is an inline arrow from ChatPage, so its identity changes on
     every parent render. Timers and MediaRecorder callbacks read it through
     this latest-ref — depending on it directly is the documented landmine
     that killed recordings whenever the thread re-rendered. */
  const onTypingRef = React.useRef(onTyping)
  React.useEffect(() => { onTypingRef.current = onTyping })

  const stopTyping = React.useCallback(() => onTypingRef.current?.(false), [])

  /* Broadcast `activity` for the whole duration of `run` (an upload, say),
     re-pinging under the server's typing TTL, then always send the stop. */
  const withActivity = React.useCallback(async (activity, run) => {
    onTypingRef.current?.(true, activity)
    const iv = setInterval(() => onTypingRef.current?.(true, activity), 2000)
    try { return await run() }
    finally { clearInterval(iv); onTypingRef.current?.(false) }
  }, [])

  const submit = React.useCallback(async () => {
    if (sending) return
    const body = text.trim()

    if (editing) {
      if (!body) return
      /* AWAITED, and the box is emptied only once the server has taken it.
         `onCommitEdit` used to be fired and forgotten with the draft cleared on
         the next line, so a rejection — a moderation block above all, where the
         old wording survives and the NEW wording is the only copy in
         existence — arrived with the typed text already thrown away. The page
         keeps `editing` open on a failure for the same reason. */
      setSending(true)
      try {
        await onCommitEdit?.(body)
        onDraftChange?.('')
        stopTyping()
      } catch { /* the page renders the reason and keeps the box open */ }
      finally { setSending(false); taRef.current?.focus() }   // see the text branch's note
      return
    }

    if (files.length) {
      /* The tray is held until the request settles. On a moderation refusal the
         multipart controller has already DELETED the objects it put in R2, so
         there is nothing on the server to resume from and these exact files
         have to go up again — which is impossible if the tray was emptied
         before the verdict landed. Every other outcome clears it as before, so
         a transport failure still hands off to the failed bubble's retry rather
         than leaving the files staged in two places at once. */
      const tray = files
      const payload = tray.map(f => f.file)
      onDraftChange?.('')
      setSending(true)
      let refused = false
      const controller = new AbortController()
      abortRef.current = controller
      setProgress(0)
      // The receiver sees "sending a photo…" for as long as the upload runs.
      try {
        await withActivity(uploadActivityOf(payload), () => onSendFiles?.({
          files: payload, body,
          onProgress: setProgress, signal: controller.signal,
        }))
      }
      /* A cancel keeps the tray exactly like a refusal does — the user chose
         to stop, not to lose what they picked. */
      catch (e) { refused = isModerationError(e) || e?.name === 'AbortError' }
      finally { setSending(false); setProgress(null); abortRef.current = null; taRef.current?.focus() }
      if (!refused) {
        // Functional, because a file picked DURING the upload must survive.
        setFiles(prev => prev.filter(f => !tray.includes(f)))
        revokeTray(tray)
      }
      return
    }

    if (!body) return
    onDraftChange?.('')
    stopTyping()
    setSending(true)
    try {
      await onSendText?.({ body, silent })
      // Per-post, not a mode: the next message gets a notification unless the
      // author asks for silence again.
      setSilent(false)
      if (slowModeSeconds > 0) setCooldown(slowModeSeconds)
    } catch (e) {
      /* Over quota. The server's own `Retry-After` beats the local guess —
         another device may have sent in this window, so our countdown was
         never running. http.js has already surfaced the toast.
         A moderation refusal also lands here; it needs nothing from the
         composer beyond not being treated as a send that happened — the page
         puts the draft back and hands us `moderationError` to render. */
      if (e?.status === 429) setCooldown(e.retryAfterSeconds ?? slowModeSeconds ?? 5)
    } finally {
      setSending(false)
      /* A mouse-click send unmounts the send button (the slot flips back to
         the mic) and focus fell to <body> — the writing position evaporated
         for keyboard-and-mouse users. Enter-senders never notice (the
         textarea kept focus); this makes both paths land the same place. */
      taRef.current?.focus()
    }
  }, [sending, text, files, editing, onCommitEdit, onDraftChange, onSendFiles, onSendText,
      revokeTray, stopTyping, withActivity, slowModeSeconds, silent])

  /* One interval for the whole countdown, torn down when it reaches zero —
     not a fresh timeout per tick, which would drift. */
  React.useEffect(() => {
    if (cooldown <= 0) return undefined
    const t = setInterval(() => setCooldown(n => Math.max(0, n - 1)), 1000)
    return () => clearInterval(t)
  }, [cooldown > 0])   // eslint-disable-line react-hooks/exhaustive-deps

  const onKeyDown = (e) => {
    // `isComposing` (or keyCode 229) means an IME candidate window is open —
    // Enter is COMMITTING the composition, not sending. Without this guard,
    // Arabic/Kurdish/CJK input sends a half-typed word.
    if (e.nativeEvent?.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter' && !e.shiftKey && isFinePointer()) {
      e.preventDefault()
      submit()
      return
    }
    if (e.key === 'Escape') {
      /* Consume it when it cancels something: the info/search/prefs panels
         listen for Escape on the document, and one press used to cancel the
         reply AND slam the open panel shut. Unconsumed Escape still bubbles. */
      if (editing) { e.stopPropagation(); onCancelEdit?.() }
      else if (replyTo) { e.stopPropagation(); onCancelReply?.() }
    }
  }

  const onChange = (e) => {
    const v = e.target.value.slice(0, MAX_BODY)
    onDraftChange?.(v)
    // Editing the refused text IS the answer to the refusal — the notice has
    // done its job and standing there while the rewrite happens only nags.
    if (moderationError) onClearModeration?.()
    if (v.trim()) onTyping?.(true, ACTIVITY.TYPING)
  }

  /* ---------- voice notes ---------- */
  const cleanupRecorder = React.useCallback(() => {
    const r = recRef.current
    clearInterval(r.timer)
    r.timer = null
    r.stream?.getTracks?.().forEach(t => { try { t.stop() } catch { /* noop */ } })
    r.stream = null
    r.recorder = null
    r.chunks = []
    secsRef.current = 0
    setRecording(false)
    setRecSecs(0)
  }, [])

  /* Teardown must run ONLY on unmount. An earlier version listed
     [cleanupRecorder, stopTyping] as deps — but `stopTyping` closes over
     `onTyping`, which the parent passes as an inline arrow, so its identity
     changed on every ChatPage render (a typing tick, a presence tick, any
     incoming message). React then ran this effect's CLEANUP between renders,
     which cancelled and stopped the MediaRecorder: recording a voice note was
     killed by unrelated activity in the thread. The teardown reads its
     collaborators through a ref so the dep array can stay genuinely empty. */
  const teardownRef = React.useRef(null)
  React.useEffect(() => {
    // latest-ref: refreshed after every render, never read during one
    teardownRef.current = () => {
      recRef.current.cancelled = true
      try { recRef.current.recorder?.stop() } catch { /* noop */ }
      cleanupRecorder()
      stopTyping()
    }
  })
  React.useEffect(() => () => { teardownRef.current?.() }, [])

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showToast('Voice messages are not supported on this device')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      /* Each browser is pinned to its KNOWN-GOOD recording, in the order that
         picks it (isTypeSupported takes the first match):
           · ogg/opus — Firefox's pick: it will not record mp4, and its WebM
             output is UNDECODABLE IN CHROME ("demuxer seek failed"), which
             silently kills a Firefox user's notes for most recipients.
             Chrome and Firefox both play ogg/opus.
           · webm/opus — Chrome/Edge's pick, and the format the whole pipeline
             (upload classifier included) is proven against. Putting mp4 ahead
             of it once flipped Chrome onto fragmented AAC-mp4 and broke every
             new note — do not reorder these.
           · AAC-in-mp4 — Safari's only option; playable everywhere. The bare
             'audio/mp4' stays behind the pinned one because without the codec
             pin it can mean opus-in-mp4, which Safari cannot decode. */
      const mime = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/webm',
        'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/ogg']
        .find(t => MediaRecorder.isTypeSupported?.(t)) || ''
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      const r = recRef.current
      r.recorder = recorder
      r.stream = stream
      r.chunks = []
      r.cancelled = false

      recorder.ondataavailable = (e) => { if (e.data?.size) r.chunks.push(e.data) }
      recorder.onstop = async () => {
        const cancelled = r.cancelled
        const blob = new Blob(r.chunks, { type: recorder.mimeType || 'audio/webm' })
        const secs = secsRef.current            // state here is the start-of-recording snapshot
        cleanupRecorder()
        stopTyping()                            // retire "recording…" on every exit, cancel included
        if (cancelled || blob.size < 900) return
        const ext = (recorder.mimeType || '').includes('mp4') ? 'm4a'
          : (recorder.mimeType || '').includes('ogg') ? 'ogg' : 'webm'
        /* The part's Content-Type is the bare container — `blob.type` carries
           the ';codecs=…' parameter, and a strict server-side whitelist that
           matches whole strings reads the parameterised form as "not audio"
           and files the note as a plain FILE. */
        const file = new File([blob], `voice-${Date.now()}.${ext}`,
          { type: (blob.type || 'audio/webm').split(';')[0] })
        // The note's real shape and exact length, sampled before send: the
        // sender's bubble draws both immediately and they ride the upload
        // for every receiver.
        const { waveform, durationMs } = await waveformOf(blob)
        /* That decode is the first task boundary between "stopped" and the
           optimistic insert — a conversation switch landing inside it slips
           past the [conversationId] abort (recRef.recorder is already null).
           Same rule as that abort: a switch cancels the note. */
        if (convoIdRef.current !== conversationId) return
        /* A voice note carries no text, so the server opens no moderation case
           for it at all (an empty submission short-circuits to a passthrough)
           — but `onSendFiles` can now REJECT, and an unhandled rejection out of
           a MediaRecorder callback is not catchable by anything upstream. The
           thread store has already shown whatever there was to show. */
        try {
          await withActivity(ACTIVITY.SENDING_VOICE,
            () => onSendFiles?.({ files: [file], body: '', durationMs: durationMs ?? secs * 1000, waveform }))
        } catch { /* reported by the store / the page */ }
      }

      recorder.start()
      setRecording(true)
      setRecSecs(0)
      secsRef.current = 0
      onTypingRef.current?.(true, ACTIVITY.RECORDING_VOICE)   // the mic is live NOW
      r.timer = setInterval(() => {
        secsRef.current += 1
        setRecSecs(secsRef.current)
        // keep the receiver's "recording a voice message…" alive; the context
        // throttles this to one POST per ~3s
        onTypingRef.current?.(true, ACTIVITY.RECORDING_VOICE)
        // hard stop at 5 minutes so a forgotten recording can't grow unbounded
        if (secsRef.current >= 300) { try { recorder.stop() } catch { /* noop */ } }
      }, 1000)
    } catch {
      showToast('Microphone permission is required for voice messages')
      cleanupRecorder()
    }
  }

  const stopRecording = (cancel) => {
    const r = recRef.current
    r.cancelled = !!cancel
    try { r.recorder?.stop() } catch { cleanupRecorder(); stopTyping() }
  }

  /* ---------- locked (restricted / left / read-only) ---------- */
  if (disabled) {
    return (
      <div className="ch-locked">
        <Icon name="lock"/>
        <span>{lockedReason || 'You can’t send messages in this conversation.'}</span>
      </div>
    )
  }

  const canSend = (!!text.trim() || files.length > 0) && cooldown === 0
  const contextMsg = editing || replyTo

  return (
    <div
      className={'ch-composer' + (dragging ? ' dropping' : '')}
      /* Enter/leave fire per CHILD crossed, so a boolean stuck `dropping` on
         whenever the cursor exited over the tray or a button (the old
         currentTarget===target guard only matched the root). A depth counter
         is the classic fix: net zero = actually outside. */
      onDragEnter={(e) => { e.preventDefault(); dragDepthRef.current += 1; setDragging(true) }}
      onDragOver={(e) => { e.preventDefault() }}
      onDragLeave={() => {
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
        if (dragDepthRef.current === 0) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        dragDepthRef.current = 0
        setDragging(false)
        addFiles(e.dataTransfer?.files)
      }}
    >
      {/* Automated moderation refused the last send or edit. It belongs HERE,
          against the box that still holds the text, rather than in a toast that
          slides away while the author is re-reading what they wrote.

          No `onRetry` is passed, and that is the contract rather than an
          omission: a message block is `CONTENT_REJECTED`, which means this
          exact wording was scored and refused, and resubmitting it can only be
          refused identically. `CONTENT_UNDER_REVIEW` — the one moderation
          state where retrying IS honest — is never returned for a message; it
          exists only on the three metadata edits (channel, group, stream), so
          <ModerationAlert/> will never render a retry from this call site.

          The copy is the server's, verbatim: no category, no score, no echo of
          the offending phrase. The vagueness is anti-probing and re-adding the
          detail here would hand back exactly what the backend withheld. */}
      <ModerationAlert error={moderationError} onDismiss={onClearModeration}/>

      {/* Disappearing messages are enforced at WRITE time, so the warning
          belongs on the composer, not the thread: everything typed from here
          expires, while the history above it does not. */}
      {disappearingSeconds > 0 && (
        <div className="ch-ttlnote">
          <Icon name="hourglass" className="sm"/>
          <span>New messages disappear after <b>{ttlLabel(disappearingSeconds)}</b></span>
        </div>
      )}

      {/* Slow mode. Shown ONLY while the clock is running: a standing "slow
          mode is on" banner over an empty composer is nagging, whereas a
          countdown answers the only question the writer actually has. */}
      {cooldown > 0 && (
        <div className="ch-ttlnote ch-slownote" role="status">
          <Icon name="hourglass" className="sm"/>
          <span>Slow mode — you can send again in <b>{cooldown}s</b></span>
        </div>
      )}

      {contextMsg && (
        <div className={'ch-ctx' + (editing ? ' editing' : '')}>
          <Icon name={editing ? 'edit' : 'reply'} className="sm"/>
          <div className="ch-ctx-body">
            <div className="ch-ctx-label">
              {editing ? 'Editing message' : `Replying to ${replyTo.sender?.full || replyTo.sender?.handle || 'message'}`}
            </div>
            <div className="ch-ctx-text" dir="auto">
              {contextMsg.body
                || (contextMsg.media?.[0]
                  ? { IMAGE: 'Photo', VIDEO: 'Video', VOICE: 'Voice message', FILE: 'File' }[contextMsg.media[0].kind] || 'Attachment'
                  : 'Message')}
            </div>
          </div>
          <button
            type="button"
            className="ch-ctx-x"
            onClick={() => (editing ? onCancelEdit?.() : onCancelReply?.())}
            aria-label={editing ? 'Cancel editing' : 'Cancel reply'}
          >
            <Icon name="close" className="sm"/>
          </button>
        </div>
      )}

      {!!files.length && (
        <div className="ch-tray">
          {files.map((f, i) => (
            /* Visual media keep the thumbnail tile; everything else gets the
               shared FileChip (type badge + name + size) so the user knows
               exactly what they're about to send before the upload starts. */
            f.url ? (
              <div className="ch-tray-item" key={`${f.file.name}-${i}`}>
                {f.file.type.startsWith('image/') && <img src={f.url} alt=""/>}
                {f.file.type.startsWith('video/') && <video src={f.url} muted/>}
                {!f.file.type.startsWith('image/') && (
                  <span className="ch-tray-name">{f.file.name} · {fmtBytes(f.file.size)}</span>
                )}
                <button
                  type="button"
                  className="ch-tray-x"
                  onClick={() => removeFile(i)}
                  aria-label={`Remove ${f.file.name}`}
                >
                  <Icon name="close"/>
                </button>
              </div>
            ) : (
              <FileChip
                key={`${f.file.name}-${i}`}
                name={f.file.name}
                size={f.file.size}
                mime={f.file.type}
                onRemove={() => removeFile(i)}
              />
            )
          ))}
          {progress != null && (
            <div className="ch-tray-progress">
              <span className="fchip-prog" role="progressbar"
                    aria-valuemin={0} aria-valuemax={100}
                    aria-valuenow={Math.round(progress * 100)}>
                <span className="fchip-prog-fill" style={{ width: `${Math.round(progress * 100)}%` }}/>
              </span>
              <span className="ch-tray-pct">{Math.round(progress * 100)}%</span>
              <button
                type="button"
                className="ch-tray-x"
                onClick={() => abortRef.current?.abort()}
                aria-label="Cancel upload"
                title="Cancel upload"
              >
                <Icon name="close"/>
              </button>
            </div>
          )}
        </div>
      )}

      {recording ? (
        <div className="ch-inputrow">
          <div className="ch-rec">
            <span className="ch-rec-dot" aria-hidden="true"/>
            <span className="ch-rec-time">{mmss(recSecs)}</span>
            <span className="ch-rec-hint">Recording voice message…</span>
            <button type="button" className="ch-rec-x" onClick={() => stopRecording(true)}>Cancel</button>
          </div>
          <button
            type="button"
            className="ch-send"
            onClick={() => stopRecording(false)}
            aria-label="Send voice message"
            title="Send"
          >
            <Icon name="send"/>
          </button>
        </div>
      ) : (
        <div className="ch-inputrow">
          <div className="ch-emoji-wrap" ref={emojiWrapRef}>
            <button
              type="button"
              ref={emojiBtnRef}
              className={'ch-cbtn' + (emojiOpen ? ' on' : '')}
              onClick={() => setEmojiOpen(v => !v)}
              aria-label="Insert emoji"
              aria-expanded={emojiOpen}
              title="Emoji"
            >
              <Icon name="smile"/>
            </button>
            <Popover
              anchorRef={emojiBtnRef}
              open={emojiOpen}
              onClose={() => setEmojiOpen(false)}
              className="ch-emoji"
              role="dialog"
              ariaLabel="Emoji picker"
              align="start"
              prefer="top"
            >
              <div className="ch-emoji-label">Frequently used</div>
              <div className="ch-emoji-grid">
                  {EMOJI.map(e => (
                    <button
                      key={e}
                      type="button"
                      className="ch-emoji-b"
                      onClick={() => {
                        onDraftChange?.((text + e).slice(0, MAX_BODY))
                        taRef.current?.focus()
                      }}
                      aria-label={`Insert ${e}`}
                    >
                      {e}
                    </button>
                ))}
              </div>
            </Popover>
          </div>

          <button
            type="button"
            className="ch-cbtn"
            onClick={() => imageRef.current?.click()}
            aria-label="Attach photo or video"
            title="Photo or video"
          >
            <Icon name="image"/>
          </button>
          <button
            type="button"
            className="ch-cbtn"
            onClick={() => fileRef.current?.click()}
            aria-label="Attach a file"
            title="File"
          >
            <Icon name="paperclip"/>
          </button>

          <input
            ref={imageRef}
            type="file"
            accept="image/*,video/*"
            multiple
            hidden
            onChange={(e) => { addFiles(e.target.files); e.target.value = '' }}
          />
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            onChange={(e) => { addFiles(e.target.files); e.target.value = '' }}
          />

          <div className={'ch-inputwrap' + (grown ? ' grown' : '')}>
            {/* @-autocomplete rides the same MentionBox as posts/Q&A/research —
                the backend extracts mentions from the body and rings a
                dedicated MESSAGE_MENTION bell (through mute and presence), so
                the composer should help write them. Enter picks a mention
                while the popup is open and still sends when it is closed. */}
            <MentionBox
              as="textarea"
              ref={taRef}
              className="ch-input"
              rows={1}
              value={text}
              placeholder={editing ? 'Edit your message…' : placeholder}
              onChange={onChange}
              onKeyDown={onKeyDown}
              onPaste={onPaste}
              onBlur={stopTyping}
              dir="auto"
              aria-label="Message"
            />
          </div>

          {/* Silent posting — delivers normally, sends no push. Offered only
              where it means something: a channel post reaches every
              subscriber's lock screen, which is exactly the cost a correction
              or a footnote should not pay. It is a per-post choice, so it
              RESETS after each send rather than latching. */}
          {!editing && allowSilent && (
            <button
              type="button"
              className={'ch-cbtn' + (silent ? ' on' : '')}
              onClick={() => setSilent(v => !v)}
              aria-pressed={silent}
              aria-label={silent ? 'Silent post — no notification' : 'Post silently'}
              title={silent ? 'Silent — subscribers get no push' : 'Send without a notification'}
            >
              <Icon name={silent ? 'mute' : 'volume'}/>
            </button>
          )}

          {/* The types a textarea cannot express — poll, location, contact.
              Hidden while editing: an edit changes a message's BODY, and none
              of these are a body. */}
          {!editing && !!onExtras && (
            <button type="button" className="ch-cbtn" onClick={onExtras}
              aria-label="Send a poll, location or contact" title="Poll · location · contact">
              <Icon name="qna"/>
            </button>
          )}

          {/* Send-later. Offered only for plain text: the schedule endpoint
              takes pre-uploaded storage keys, and chat has no separate upload
              step, so a queued message can never carry a picked file. */}
          {!editing && !!onSchedule && (
            <>
              <button
                type="button"
                ref={schedBtnRef}
                className={'ch-cbtn ch-sched-btn' + (schedOpen ? ' on' : '')}
                onClick={() => {
                  if (!schedOpen) {
                    setSchedWindow({
                      rows: schedulePresets(),
                      min: localStamp(new Date(Date.now() + 60000)).slice(0, 16),
                    })
                  }
                  setSchedOpen(v => !v)
                }}
                aria-label={scheduledCount > 0 ? `Schedule — ${scheduledCount} queued` : 'Schedule this message'}
                aria-expanded={schedOpen}
                title="Send later"
              >
                <Icon name="clock"/>
                {scheduledCount > 0 && <span className="ch-sched-n" aria-hidden="true">{scheduledCount}</span>}
              </button>
              <Popover
                anchorRef={schedBtnRef}
                open={schedOpen}
                onClose={() => setSchedOpen(false)}
                className="ch-schedpop"
                role="dialog"
                ariaLabel="Send later"
                align="end"
                prefer="top"
              >
                <div className="ch-schedpop-head">
                  <Icon name="clock" className="sm"/>
                  <span>Send later</span>
                  {scheduledCount > 0 && !!onOpenScheduled && (
                    <button type="button" className="ch-schedpop-queue"
                      onClick={() => { setSchedOpen(false); onOpenScheduled() }}
                      title="Open the scheduled queue">
                      {scheduledCount} queued
                    </button>
                  )}
                </div>
                {!text.trim() && !files.length && (
                  <p className="ch-schedpop-hint">Write the message first, then pick a time.</p>
                )}
                <div className="ch-schedpop-list">
                  {schedWindow.rows.map(p => (
                    <button
                      key={p.key}
                      type="button"
                      className="ch-schedpop-row"
                      disabled={!text.trim()}
                      onClick={() => {
                        setSchedOpen(false)
                        onSchedule?.({ body: text, scheduledAt: localStamp(p.at) })
                      }}
                    >
                      <Icon name="clock" className="xs"/>
                      <span className="ch-schedpop-lbl">{p.label}</span>
                      <span className="ch-schedpop-at">{presetTime(p.at)}</span>
                    </button>
                  ))}
                </div>
                <div className="ch-schedpop-sep" aria-hidden="true"><span>or pick a time</span></div>
                <div className="ch-schedpop-custom">
                  <input
                    type="datetime-local"
                    className="field"
                    aria-label="Pick a date and time"
                    value={customWhen}
                    min={schedWindow.min}
                    onChange={(e) => setCustomWhen(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-primary ch-schedpop-go"
                    disabled={!customWhen || !text.trim()}
                    onClick={() => {
                      setSchedOpen(false)
                      // <input type="datetime-local"> gives "yyyy-MM-ddTHH:mm";
                      // the API wants seconds, and it must stay zone-less.
                      onSchedule?.({ body: text, scheduledAt: `${customWhen}:00`.slice(0, 19) })
                      setCustomWhen('')
                    }}
                  >
                    <Icon name="send" className="xs"/>Schedule
                  </button>
                </div>
              </Popover>
            </>
          )}

          {/* A slow-mode countdown with a TYPED draft keeps showing the
              (disabled) send — flipping to the mic mid-countdown invited a
              voice note that would only 429, and the visible morph send→mic
              read as the draft being lost. The mic returns when the slot is
              genuinely empty. */}
          {canSend || editing || sending || (text.trim() && cooldown > 0) ? (
            <button
              type="button"
              className="ch-send"
              onClick={submit}
              disabled={!canSend || sending}
              aria-label={editing ? 'Save changes' : 'Send message'}
              title={editing ? 'Save' : 'Send'}
            >
              <Icon name={editing ? 'check' : 'send'}/>
            </button>
          ) : (
            <button
              type="button"
              className="ch-send"
              onClick={startRecording}
              aria-label="Record a voice message"
              title="Voice message"
            >
              <Icon name="mic"/>
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default Composer
