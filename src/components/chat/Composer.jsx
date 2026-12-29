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
import { useVideoLimit } from '../useVideoLimit.js'
import { ModerationAlert } from '../Moderation.jsx'
import { isModerationError } from '../../lib/moderation.js'
import { Popover } from './Popover.jsx'
import { ACTIVITY, uploadActivityOf } from './activity.js'
import { fmtBytes } from '../../lib/fileMeta.js'
import FileChip from '../FileChip.jsx'
import { checkSelection, isDuplicateSelection, selectionErrorText } from '../../lib/chatMedia.js'
import { currentVideoLang } from '../../lib/videoLimit.js'
import { useVoiceRecorder } from './useVoiceRecorder.js'
import { MicButton, VoiceRecorderBar } from './VoiceRecorderBar.jsx'
import { AttachMenu } from './AttachMenu.jsx'
import { mentionsEveryone, activeMentionQuery } from '../../lib/chatGroups.js'
import { VIEW_ONCE_LABEL } from '../../lib/chatExtras.js'
import { useBusy } from '../../lib/update/useBusy.js'
import { useAuth } from '../../context/AuthContext.jsx'
import { textmodText } from '../../lib/textmodStrings.js'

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

/* Selected attachments are kept PER CONVERSATION while the page lives: switching chats and coming back finds the tray
   exactly as it was left (spec: drafts keep text, voice and selected attachments). Only the File objects are stored —
   preview URLs are re-created on restore, so none of them outlives the component that made it. */
const trays = new Map()

const isFinePointer = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(hover: hover) and (pointer: fine)').matches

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
  /* Attach menu extras (chat v2): `onLocation` opens the location sheet; `allowed` greys entries a group's permissions
     forbid ({ media, polls }); `onExtras(kind)` opens the poll / contact composer. */
  onLocation,
  /* Group mentions: `canMentionEveryone` (admins) offers @everyone; anyone else typing it is told the server will refuse. */
  canMentionEveryone = false,
  memberCount = 0,
  allowed = { media: true, polls: true },
  isGroup = false,
  disappearingSeconds = 0,
  /* Slow mode: one message per window for NON-admins (the owner and admins
     are exempt server-side). `0` means off, and it is off for an exempt
     caller too — ChatPage resolves that before it reaches here, so this
     component never has to know who is an admin. */
  slowModeSeconds = 0,
  placeholder = 'Write a message…',
  /* View once (backend §15.2): offered for exactly one photo in the tray, or a recorded voice message — never in
     message requests or Saved messages (the page decides). */
  allowViewOnce = false,
  /* Send-later horizon (server default 365 days; SCHEDULED_TOO_FAR beyond it). */
  scheduleMaxDays = 365,
}) {
  const { user } = useAuth()
  const [files, setFiles] = React.useState([])
  const [viewOnce, setViewOnce] = React.useState(false)
  const voiceOnceRef = React.useRef(false)
  const [voiceOnce, setVoiceOnce] = React.useState(false)
  const setVoiceOnceBoth = (v) => { voiceOnceRef.current = v; setVoiceOnce(v) }
  const [emojiOpen, setEmojiOpen] = React.useState(false)
  const [schedOpen, setSchedOpen] = React.useState(false)
  const [customWhen, setCustomWhen] = React.useState('')
  /* The presets and the "no earlier than" floor are stamped ONCE, when the
     picker opens — reading the clock while rendering is impure and would also
     let "Tonight" quietly disappear out from under an open menu at 20:00. */
  const [schedWindow, setSchedWindow] = React.useState({ rows: [], min: '', max: '' })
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

  const taRef = React.useRef(null)
  const dragDepthRef = React.useRef(0)   // dragenter/leave pair counter — see the root div
  const fileRef = React.useRef(null)
  const imageRef = React.useRef(null)
  const audioRef = React.useRef(null)
  const emojiWrapRef = React.useRef(null)
  const emojiBtnRef = React.useRef(null)
  const schedBtnRef = React.useRef(null)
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

  /* ---------- focus + reset when the conversation or context changes ---------- */
  const filesRef = React.useRef([])
  React.useEffect(() => { filesRef.current = files })
  const trayOwner = React.useRef(conversationId)
  React.useEffect(() => {
    // Park the conversation we are leaving, then restore the one we arrive in.
    if (trayOwner.current && trayOwner.current !== conversationId) trays.set(trayOwner.current, filesRef.current.map(t => t.file))
    trayOwner.current = conversationId
    const parked = trays.get(conversationId) || []
    trays.delete(conversationId)
    setFiles(parked.map(f => ({ file: f, url: f.type.startsWith('image/') || f.type.startsWith('video/') ? previewFor(f) : null })))
    setEmojiOpen(false)
    setSchedOpen(false)
    setCustomWhen('')
    /* A recording in progress is NOT aborted here any more: useVoiceRecorder stops it and keeps it as the draft of the
       conversation it was made in, so switching chats never loses (or misdelivers) a voice message. */
  }, [conversationId, previewFor])

  /* ---------- emoji popover dismissal ---------- */
  /* Dismissal is Popover's — the picker portals to <body>, so a
     contains() test against this wrapper would read every emoji click as an
     outside click and close before the character was inserted. */

  useVideoLimit('chat')   // the 30 MiB video rule, read from the server once so the pre-check matches it
  /* ---------- attachments ---------- */
  const addFiles = React.useCallback((incoming) => {
    const picked = Array.from(incoming || []).filter(Boolean)
    if (!picked.length) return
    /* Fail fast on doomed files (empty, blocked type, over the per-kind cap, over the attachment/photo count) BEFORE the
       tray: waiting through a 100MB upload the server is guaranteed to refuse is the worst version of this error. The
       server re-checks everything (413 + a localized code). Sentences are in the reader's language. */
    const lang = currentVideoLang()
    setFiles(prev => {
      const { ok: list, errors } = checkSelection(picked, { already: prev.map(t => t.file) })
      errors.forEach(p => showToast(selectionErrorText(p, lang)))
      const dup = list.filter(f => isDuplicateSelection(f, prev.map(t => t.file)))
      if (dup.length) showToast(`${dup[0].name} was already selected.`)
      if (!list.length) return prev
      const added = list.map(f => ({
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
  /* Reorder the selection (an album is sent in this order). dir = -1 earlier, +1 later. */
  const moveFile = (idx, dir) => setFiles(prev => {
    const to = idx + dir
    if (to < 0 || to >= prev.length) return prev
    const next = prev.slice()
    ;[next[idx], next[to]] = [next[to], next[idx]]
    return next
  })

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
        const once = viewOnce && allowViewOnce && payload.length === 1 && (payload[0]?.type || '').startsWith('image/')
        await withActivity(uploadActivityOf(payload), () => onSendFiles?.({
          files: payload, body,
          onProgress: setProgress, signal: controller.signal,
          viewOnce: once || undefined,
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
        setViewOnce(false)
      }
      return
    }

    if (!body) return
    onDraftChange?.('')
    stopTyping()
    setSending(true)
    try {
      await onSendText?.({ body })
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
      revokeTray, stopTyping, withActivity, slowModeSeconds, viewOnce, allowViewOnce])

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

  /* ---------- voice messages ----------
     The whole recorder (permission states, hold/slide gestures, pause, preview, countdown, drafts, no-sound warning)
     lives in useVoiceRecorder + VoiceRecorderBar. A finished recording lands here as a File with its sampled waveform
     and exact duration, and rides the normal attachment send with `voice: true`. */
  const rec = useVoiceRecorder({
    conversationId,
    onActivity: (on) => { if (on) onTypingRef.current?.(true, ACTIVITY.RECORDING_VOICE); else stopTyping() },
    onReady: ({ file, durationMs, waveform }) => {
      const once = voiceOnceRef.current && allowViewOnce
      setVoiceOnceBoth(false)
      return withActivity(ACTIVITY.SENDING_VOICE,
        () => onSendFiles?.({ files: [file], body: '', durationMs, waveform, voice: true, viewOnce: once || undefined }))
    },
  })

  /* A recording (or a voice message not sent yet) is busy: no update prompt over it (docs/update/WEB.md). */
  useBusy('recording', ['asking', 'recording', 'paused', 'preview'].includes(rec.phase))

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
  const disabledByCooldown = cooldown > 0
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
          exists only on the metadata edits (group), so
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

      {isGroup && !editing && mentionsEveryone(text) && (
        <div className="ch-ttlnote" role="status">
          <Icon name="at" className="sm"/>
          <span>{canMentionEveryone
            ? <>This notifies <b>everyone</b>{memberCount ? ` (${memberCount} people)` : ''}, even if they muted the group.</>
            : 'Only admins can mention everyone.'}</span>
        </div>
      )}
      {isGroup && canMentionEveryone && !editing && (() => {
        const mq = activeMentionQuery(text, text.length)
        return mq && 'everyone'.startsWith(mq.query.toLowerCase()) && mq.query.toLowerCase() !== 'everyone' ? (
          <button type="button" className="mn-everyone"
            onClick={() => { onDraftChange?.(text.slice(0, mq.start) + '@everyone '); taRef.current?.focus() }}>
            <Icon name="at" className="xs"/>everyone — notify all members
          </button>
        ) : null
      })()}

      {contextMsg && (
        <div className={'ch-ctx' + (editing ? ' editing' : '')}>
          <Icon name={editing ? 'edit' : 'reply'} className="sm"/>
          <div className="ch-ctx-body">
            <div className="ch-ctx-label">
              {editing ? 'Editing message' : `Replying to ${replyTo.sender?.full || replyTo.sender?.handle || 'message'}`}
            </div>
            <div className="ch-ctx-text" dir="auto">
              {!editing && replyTo.limited === true && String(replyTo.senderId) !== String(user?.id)
                ? textmodText('ui.limitedMessage')                                 // replying to a limited message must not print its words
                : contextMsg.body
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
            <div className="ch-tray-cell" key={`${f.file.name}-${i}`}>
              {f.url ? (
                <div className="ch-tray-item">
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
                  name={f.file.name}
                  size={f.file.size}
                  mime={f.file.type}
                  onRemove={() => removeFile(i)}
                />
              )}
              {files.length > 1 && !sending && (
                <span className="ch-tray-move" role="group" aria-label={`Reorder ${f.file.name}`}>
                  <button type="button" disabled={i === 0} onClick={() => moveFile(i, -1)} aria-label="Move earlier" title="Move earlier"><Icon name="chevleft" className="xs"/></button>
                  <button type="button" disabled={i === files.length - 1} onClick={() => moveFile(i, 1)} aria-label="Move later" title="Move later"><Icon name="chevright" className="xs"/></button>
                </span>
              )}
            </div>
          ))}
          {allowViewOnce && files.length === 1 && files[0].file.type.startsWith('image/') && !sending && (
            <label className="ch-tray-vo">
              <input type="checkbox" checked={viewOnce} onChange={(e) => setViewOnce(e.target.checked)}/>
              View once <small>{VIEW_ONCE_LABEL}</small>
            </label>
          )}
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

      {rec.phase !== 'idle' ? (
        <div className="ch-inputrow">
          {allowViewOnce && rec.phase === 'preview' && (
            <label className="ch-tray-vo" title={VIEW_ONCE_LABEL}>
              <input type="checkbox" checked={voiceOnce} onChange={(e) => setVoiceOnceBoth(e.target.checked)}/>
              View once
            </label>
          )}
          <VoiceRecorderBar rec={rec} disabledSend={disabledByCooldown}/>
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

          {/* Attach: photo/video, document, audio file, location, poll (groups), contact. Greyed entries are what the
              group's permissions forbid; the server still enforces them. Drag-drop and paste work as before. */}
          {!editing && (
            <AttachMenu
              allowed={allowed}
              isGroup={isGroup}
              onPickMedia={() => imageRef.current?.click()}
              onPickFile={() => fileRef.current?.click()}
              onPickAudio={() => audioRef.current?.click()}
              onLocation={onLocation}
              onPoll={onExtras ? () => onExtras('POLL') : undefined}
              onContact={onExtras ? () => onExtras('CONTACT') : undefined}
              onEvent={onExtras ? () => onExtras('EVENT') : undefined}
            />
          )}
          {editing && (
            <button type="button" className="ch-cbtn" disabled aria-label="Attachments are unavailable while editing" title="Attachments"><Icon name="paperclip"/></button>
          )}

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
          <input
            ref={audioRef}
            type="file"
            accept="audio/*"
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

          {/* The types a textarea cannot express — poll, location, contact.
              Hidden while editing: an edit changes a message's BODY, and none
              of these are a body. */}
          {!editing && !!onExtras && (
            <button type="button" className="ch-cbtn" onClick={() => onExtras()}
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
                      // The server refuses anything past its horizon (SCHEDULED_TOO_FAR).
                      max: localStamp(new Date(Date.now() + scheduleMaxDays * 86400000)).slice(0, 16),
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
                    max={schedWindow.max || undefined}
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
            <MicButton rec={rec}/>
          )}
        </div>
      )}
    </div>
  )
}

export default Composer
