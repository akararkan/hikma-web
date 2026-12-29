/* =========================================================
   MessageBubble — one message in the thread.
   ---------------------------------------------------------
   Renders every message shape the backend can send: TEXT,
   IMAGE/VIDEO albums, VOICE notes with a scrubable waveform,
   FILE attachments, and centred SYSTEM notices. On top of the
   payload it layers the reply quote, the forwarded marker,
   reactions, the receipt/edited/time meta, and the hover tool
   rail (react · reply · more).

   Non-obvious decisions:
   - `mine` bubbles are navy and sit on the end side; the tail is
     a squared corner via LOGICAL radius props, so RTL flips for
     free with no mirrored assets.
   - The meta line (time + ticks) is a `float:inline-end` inside
     the text flow. That is deliberate: it lets short messages sit
     on ONE line with the timestamp, and long ones wrap the text
     around it — the classic messenger shape — without measuring
     anything in JS.
   - Receipts are derived from two high-water marks passed down
     (`peerDelivered` / `peerRead`) rather than per-message state,
     because the wire only ever tells us "read UP TO id".
   - Touch has no hover, so a long-press opens the same menu the
     hover rail exposes (the rail itself is hidden under 720px).
   ========================================================= */
import React from 'react'
import { Icon, Avatar, Verify, TagLink, MentionLink, showToast } from '../ui.jsx'
import { chatSegments } from '../../lib/searchText.js'
import { openReport } from '../ReportDialog.jsx'
import { useChat } from '../../context/ChatContext.jsx'
import { Popover, useMenuRoving } from './Popover.jsx'
import { systemNoticeOf } from './systemEvents.js'
import { VoiceNote } from './VoiceNote.jsx'
import { durationOf } from './mediaPrefs.js'
import { gteId } from '../../api/ids.js'
import { PollCard, ContactCard, VideoNote } from './PostExtras.jsx'
import { LocationCard } from './LocationCards.jsx'
import { AttachmentFile, FreshImage } from './AttachmentFile.jsx'
import { GoneMedia, ViewOnceMedia } from './ViewOnce.jsx'
import { isGoneMedia } from '../../lib/chatExtras.js'
import { LinkPreviewCard } from './LinkPreview.jsx'
import { ReelLinkCard } from '../reels/ReelLinkCard.jsx'
import { reelIdFromText } from '../../lib/reelView.js'
import { storyMarkerFromText, stripStoryMarker } from '../../lib/storyMarker.js'
import { StoryLinkCard } from '../story/StoryLinkCard.jsx'
import { useChatPrefs, shouldAutoDownload } from './useChatPrefs.js'
import { useFollowing } from './useFollowing.js'
import { useSystemCatalog } from './useSystemCatalog.js'
import { renderSystemMessage } from '../../lib/chatGroups.js'
import { EVENT_SYSTEM_KEYS } from '../../lib/chatEventsModel.js'
import { OPEN_EVENT } from '../../lib/chatExtras.js'
import { fmtBytes } from '../../lib/fileMeta.js'
import { currentVideoLang } from '../../lib/videoLimit.js'
import FileChip from '../FileChip.jsx'
import { SharedCard } from './SharedCard.jsx'
import { useNscText } from '../../lib/nscStrings.js'
import { emojiOnlyCount } from '../../lib/chat/status.js'
import { exactTime } from '../../lib/chat/dates.js'
import { ChatLimited, ChatSenderNote } from '../textmod/ChatLimited.jsx'
import { textmodText } from '../../lib/textmodStrings.js'

/* A member's name colour in a group: one of 8 accessible tokens (no yellow), chosen by id so it is stable everywhere (spec §15.3). */
function memberSlot(id) {
  let h = 0
  for (const ch of String(id || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return (h % 8) + 1
}

/* Reaction strip offered on hover — mirrors the platform's reaction set. */
const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🤲']

/* ---------------------------------------------------------
   Receipt ticks — sent ✓ · delivered ✓✓ · seen ✓✓ (lit).
   A dedicated SVG rather than the icon font: the two checks
   need WhatsApp's overlapping geometry, the second check
   draws itself in when the delivery receipt lands, and the
   pair pops to the "seen" colour on the read receipt — all
   of which keys off classes on paths the font can't expose.
   --------------------------------------------------------- */
function Ticks({ state }) {
  const double = state === 'delivered' || state === 'read'
  return (
    <svg
      className={'ch-tick' + (state === 'read' ? ' seen' : '')}
      viewBox="0 0 20 12"
      aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="1.9"
      strokeLinecap="round" strokeLinejoin="round"
    >
      {/* single tick sits centred; in a pair it shifts to the start */}
      <path className="ch-tick-1" d={double ? 'M1.6 6.9l3.3 3.3 6.8-7.6' : 'M4.6 6.9l3.3 3.3 6.8-7.6'}/>
      {double && <path className="ch-tick-2" d="M8.5 8.7l1.7 1.5 6.9-7.6"/>}
    </svg>
  )
}

/** ISO → "14:07" in the viewer's locale. */
function clockOf(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

/* URLs first, then the platform's #tag/@mention grammar on what's left (lib/searchText.js → chatSegments) —
   chat links Arabic, Sorani and Kurmanji tags exactly like posts, and a pasted link stays clickable. */
function renderText(text) {
  if (!text) return null
  return chatSegments(text).map((seg, i) => {
    if (seg.kind === 'url') {
      return (
        <a key={i} href={seg.text} target="_blank" rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}>{seg.text}</a>
      )
    }
    if (seg.kind === 'tag') return <TagLink key={i} tag={seg.text}/>
    if (seg.kind === 'mention') return <MentionLink key={i} handle={seg.text}/>
    return <React.Fragment key={i}>{seg.text}</React.Fragment>
  })
}

/* ---------------------------------------------------------
   Media block — images/videos as an album, files as rows
   --------------------------------------------------------- */

/* A video tile that previews itself under the cursor.
   Muted, loop-free, first seconds only: it is the cheapest way to answer "what
   is this clip?" without opening the viewer, and it is what every modern
   messenger now does. Deliberately gated:
     · fine pointers only — there is no hover on touch, and a tap must open the
       viewer rather than start a silent preview under the finger;
     · `prefers-reduced-motion` — an autoplaying tile is exactly the motion that
       setting exists to stop;
     · Save-Data — a preview is a second download of a file the reader never
       asked for.
   The element is REWOUND on leave, so the poster comes back and the next hover
   starts from the top instead of resuming mid-shot. */
function VideoTile({ m, onOpen, label }) {
  const vidRef = React.useRef(null)
  const canPreview = React.useRef(null)
  if (canPreview.current === null) {
    canPreview.current = (window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches ?? false)
      && !(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false)
      && !navigator.connection?.saveData
  }

  const preview = (on) => {
    const v = vidRef.current
    if (!v || !canPreview.current) return
    if (on) { v.play?.().catch(() => {}) }
    else { v.pause?.(); try { v.currentTime = 0 } catch { /* not seekable yet */ } }
  }

  return (
    <button
      type="button"
      className="ch-asset ch-asset-video"
      onClick={(e) => { e.stopPropagation(); onOpen() }}
      onPointerEnter={() => preview(true)}
      onPointerLeave={() => preview(false)}
      /* keyboard parity for the pointer preview — same gates apply */
      onFocus={() => preview(true)}
      onBlur={() => preview(false)}
      aria-label={label}
    >
      <video
        ref={vidRef}
        src={m.url || undefined}
        poster={m.thumbnailUrl || undefined}
        preload="metadata"
        width={m.width || undefined}
        height={m.height || undefined}
        muted
        playsInline
      />
      <span className="ch-asset-play"><Icon name="play"/></span>
      {!!m.durationMs && <span className="ch-asset-dur">{durationOf(m.durationMs)}</span>}
    </button>
  )
}

/** A tile standing in for media that is NOT shown until the reader asks: hidden because it comes from someone they don't
 *  follow (the "blur" preference), or not downloaded automatically on this connection (auto-download preference). */
function HeldMedia({ reason, count, bytes, onShow }) {
  return (
    <button type="button" className={'ch-held ' + reason} onClick={(e) => { e.stopPropagation(); onShow() }}>
      <Icon name={reason === 'blur' ? 'eyeoff' : 'download'}/>
      <span>
        {reason === 'blur'
          ? `Hidden — from someone you don't follow. Tap to view${count > 1 ? ` (${count})` : ''}`
          : `${count > 1 ? `${count} items` : 'Photo or video'}${bytes ? ` · ${fmtBytes(bytes)}` : ''} — tap to download`}
      </span>
    </button>
  )
}

function MediaBlock({ media: allMedia, messageId, mine, senderName, senderId, conversationId, onOpenMedia }) {
  const { myId } = useChat()
  /* BF1: refs whose bytes are gone (deleted / expired / taken down / blocked) and view-once refs (no url ever) are
     pulled out first — neither may reach the grid, the voice player or a download chip. */
  const gone = allMedia.filter(isGoneMedia)
  const once = allMedia.filter(m => !isGoneMedia(m) && m.viewOnce)
  const media = allMedia.filter(m => !isGoneMedia(m) && !m.viewOnce)
  const { prefs } = useChatPrefs()
  const following = useFollowing(myId)
  const [revealed, setRevealed] = React.useState(false)
  const visualsAll = media.filter(m => m.kind === 'IMAGE' || m.kind === 'VIDEO')
  const unknownSender = !mine && !!following && !!senderId && !following.has(String(senderId))
  const holdReason = revealed || !visualsAll.length ? null
    : (prefs.blurUnknownMedia && unknownSender) ? 'blur'
    : (!mine && !shouldAutoDownload(prefs, visualsAll.some(m => m.kind === 'VIDEO') ? 'video' : 'photos')) ? 'download'
    : null
  const heldBytes = visualsAll.reduce((a, m) => a + (m.bytes || 0), 0)
  /* VIDEO_NOTE is a video on the wire but never in the album grid — it is the
     round one, and dropping it into the grid would square it off. It is pulled
     out FIRST so the three filters below stay mutually exclusive. */
  const notes = media.filter(m => m.kind === 'VIDEO_NOTE')
  const rest = media.filter(m => m.kind !== 'VIDEO_NOTE')
  const visuals = rest.filter(m => m.kind === 'IMAGE' || m.kind === 'VIDEO')
  const voices = rest.filter(m => m.kind === 'VOICE')
  const files = rest.filter(m => m.kind !== 'IMAGE' && m.kind !== 'VIDEO' && m.kind !== 'VOICE')

  // At most 4 tiles; the 4th carries a "+n" veil rather than growing the grid.
  const shown = visuals.slice(0, 4)
  const overflow = visuals.length - shown.length

  return (
    <>
      {gone.map((m, i) => <GoneMedia key={m.attachmentId || `g${i}`} media={m}/>)}
      {once.map((m, i) => <ViewOnceMedia key={m.attachmentId || `o${i}`} media={m} mine={mine}/>)}
      {notes.map((m, i) => <VideoNote key={m.storageKey || i} media={m}/>)}

      {!!shown.length && holdReason && (
        <HeldMedia reason={holdReason} count={visuals.length} bytes={heldBytes} onShow={() => setRevealed(true)}/>
      )}
      {!!shown.length && !holdReason && (
        <div className={`ch-media n-${shown.length}`}>
          {shown.map((m, i) => (
            m.kind === 'VIDEO' ? (
              <VideoTile
                key={m.storageKey || m.url || i}
                m={m}
                label={m.altText || 'Open video'}
                onOpen={() => onOpenMedia?.(visuals, i)}
              />
            ) : (
              <button
                key={m.storageKey || m.url || i}
                type="button"
                className="ch-asset"
                onClick={(e) => { e.stopPropagation(); onOpenMedia?.(visuals, i) }}
                aria-label={m.altText || 'Open image'}
              >
                {/* `width`/`height` come back on every IMAGE and VIDEO and were
                    being dropped. Without them the tile has no intrinsic size,
                    so the row grows the moment the bytes land. That is not just
                    a flicker here: MessageList anchors "load earlier" by
                    measuring `scrollHeight` in a layout effect, and a row that
                    resizes after the measurement restores the scroll to the
                    wrong place — the exact failure the content-visibility ban
                    exists to prevent. */}
                {/* A rejected review-band image is deleted server-side while the
                    message row survives — the tile must go placeholder, never
                    broken-glyph (the intrinsic size is kept so scroll anchoring
                    still measures right). */}
                <FreshImage src={m.thumbnailUrl || m.url || undefined} media={m} conversationId={conversationId}
                  alt={m.altText || ''} loading="lazy" width={m.width || undefined} height={m.height || undefined}/>
                {i === shown.length - 1 && overflow > 0 && (
                  <span className="ch-asset-more">+{overflow}</span>
                )}
              </button>
            )
          ))}
        </div>
      )}

      {voices.map((m, i) => (
        <VoiceNote key={m.storageKey || i} media={m} messageId={messageId} mine={mine} senderName={senderName}/>
      ))}

      {/* Shared renderer: type badge/icon + name + size; PDFs preview in a
          tab, everything else downloads. Same chip as post cards + trays. */}
      {files.map((m, i) => (
        m.storageKey && conversationId
          ? <AttachmentFile key={m.storageKey || i} media={m} conversationId={conversationId}/>
          : <FileChip
              key={m.storageKey || i}
              name={m.fileName}
              size={m.bytes}
              mime={m.mime}
              href={m.url || undefined}
            />
      ))}
    </>
  )
}

/* ---------------------------------------------------------
   The bubble
   --------------------------------------------------------- */

export function MessageBubble({
  msg,
  mine,
  isGroup,
  showAvatar,
  showSender,
  runStart,
  runEnd,
  position,            // 'single' | 'first' | 'middle' | 'last' — from lib/chat/layoutMessages (spec §16.1)
  showTime = true,     // the time + receipt live on the LAST message of a stack; a tap reveals any other
  selecting = false,   // select mode (spec §18.5): a check mark + tint, never colour alone
  selected = false,
  onToggleSelect,
  onSelect,            // 'Select' in the actions menu
  canModerate,
  canPin,
  isPinned,
  peerDelivered = 0,
  peerRead = 0,
  receiptsOff = false,
  flash,
  onReply,
  onEdit,
  onDelete,
  onForward,
  onPin,
  onUnpin,
  onReact,
  onStar,
  onSeenBy,
  onHydrateReactions,
  onRetry,
  onJumpTo,
  onOpenMedia,
  onOpenProfile,
  onPoll,
}) {
  const { enrichAuthor, watchUsers, myId } = useChat()
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [reactOpen, setReactOpen] = React.useState(false)
  const [sheetOpen, setSheetOpen] = React.useState(false)   // touch: long-press action sheet
  const { t: nt, lang: nlang, digits } = useNscText()
  const [limitShown, setLimitShown] = React.useState(false)   // text moderation v2: Show on a limited message (local: leaving the chat forgets it)
  const [reveal, setReveal] = React.useState(false)        // tap reveals the exact time + status of a message inside a stack
  const wrapRef = React.useRef(null)
  const pressRef = React.useRef(null)
  const reactBtnRef = React.useRef(null)
  const menuBtnRef = React.useRef(null)
  /* Roving focus for the two Popover menus — the shared half of the ARIA
     menu pattern (see useMenuRoving). Both advertise aria-haspopup/role and
     until now delivered no keyboard entry: the Popover portals to the end of
     <body>, so a keyboard user had to Tab through the whole page. Called
     HERE, above the system-message early return, per the rules of hooks. */
  const qrRove = useMenuRoving(reactOpen)
  const menuRove = useMenuRoving(menuOpen)
  /* SYSTEM messages carry { k, p }: rendered from the reader-language catalog with names isolated. Called HERE, above the
     system-message early return, per the rules of hooks; a no-op for every other message. */
  const sysCatalog = useSystemCatalog(!!msg.isSystem && !!msg.systemParams)

  // The wire has no avatar for a sender — ask the directory for the rest of
  // the card. Only the bubble that actually renders an avatar needs to.
  React.useEffect(() => {
    if (showAvatar && msg.senderId && !msg.isSystem) watchUsers([msg.senderId])
  }, [showAvatar, msg.senderId, msg.isSystem, watchUsers])

  /* A moderator who deleted someone else's message is usually NOT in this
     thread's visible cast, so their card has to be fetched like any other
     stranger's. Same batching as the sender lookup above. */
  React.useEffect(() => {
    if (msg.deletedBy && String(msg.deletedBy) !== String(msg.senderId)) watchUsers([msg.deletedBy])
  }, [msg.deletedBy, msg.senderId, watchUsers])

  const sender = enrichAuthor(msg.sender, msg.senderId)
  const senderName = sender?.full || sender?.handle || 'Unknown'

  /* The reply strip signs its QUOTED author. The wire gives replyTo only a
     senderId, so the name comes from the directory — fetched with the same
     batcher as every other stranger's card, and the generic "In reply to"
     caption holds the line until it resolves. */
  const quotedId = !msg.deleted && msg.replyTo && !msg.replyTo.deleted
    ? msg.replyTo.senderId
    : null
  React.useEffect(() => {
    if (quotedId) watchUsers([quotedId])
  }, [quotedId, watchUsers])
  const quotedWho = quotedId ? enrichAuthor(null, quotedId) : null
  const quotedName = quotedId && String(quotedId) === String(myId)
    ? 'You'
    : quotedWho?.full || null

  const quick = QUICK

  const closeAll = React.useCallback(() => { setMenuOpen(false); setReactOpen(false) }, [])

  /* The timeline hard-codes `reactedByMe: false` on every row (the counts come
     from Redis, the per-viewer flag only from Cassandra), so after a reload
     your own reaction is unhighlighted and un-toggling it costs two taps.
     Pull the exact buckets the moment the reader shows intent — hovering or
     focusing the chips, or opening the quick-react strip — which is free on
     load and always lands before the click. `useThread` caches the answer, so
     repeated hovers cost one request. */
  const hydrate = React.useCallback(() => { onHydrateReactions?.(msg.id) }, [onHydrateReactions, msg.id])

  /* NB: there is deliberately no outside-click handler here. Both menus now
     render through <Popover>, which portals to <body> — an ancestor-based
     `wrapRef.contains(e.target)` test would treat every click INSIDE the menu
     as an outside click and dismiss it before the item fired. Popover owns
     its own outside-pointer and Escape handling. */

  // Long-press (touch) opens a bottom sheet rather than the hover rail — the
  // rail is display:none under 720px, so reusing it here would open nothing.
  const startPress = () => {
    clearTimeout(pressRef.current)
    pressRef.current = setTimeout(() => {
      hydrate()                                   // the sheet carries the react strip
      setSheetOpen(true)
      if (navigator.vibrate) { try { navigator.vibrate(8) } catch { /* unsupported */ } }
    }, 460)
  }
  const endPress = () => clearTimeout(pressRef.current)
  React.useEffect(() => () => clearTimeout(pressRef.current), [])

  const sheetRef = React.useRef(null)
  React.useEffect(() => {
    if (!sheetOpen) return undefined
    const opener = document.activeElement
    const onKey = (e) => {
      if (e.key === 'Escape') { setSheetOpen(false); return }
      if (e.key !== 'Tab') return
      const nodes = sheetRef.current?.querySelectorAll('button')
      if (!nodes?.length) return
      const list = [...nodes].filter(n => !n.disabled)
      const first = list[0]
      const last = list[list.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    // The sheet is modal — lock the page and take focus, restoring both after.
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    sheetRef.current?.querySelector('button')?.focus()
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = prevOverflow
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [sheetOpen])

  /* ----- SYSTEM messages are centred notices, not bubbles -----
     The server's composed text wins (it is the only thing that knows the
     names); `systemEvent` supplies both the icon and a specific fallback when
     the body is empty, instead of flattening an ownership transfer and a title
     tweak into the same "Conversation updated". */
  if (msg.isSystem) {
    const fallback = systemNoticeOf(msg)
    const localized = renderSystemMessage(msg.systemParams, sysCatalog, currentVideoLang())
    const notice = localized ? { ...fallback, text: localized } : fallback
    return (
      <div className="ch-system">
        {/* The pill is `.ch-system span` (chat.css §5) — the glyph belongs
            INSIDE it, or the flex parent lays it out as a separate centred
            item floating next to the pill. */}
        <span dir="auto">
          <Icon name={notice.icon} className="ch-system-ico" aria-hidden="true"/>
          {notice.text}
        </span>
        {/* Group events / meeting points (backend CHAT_GROUPS §11): the line carries the event id — the card is read
            fresh (the timeline never stores RSVPs). Decoupled through a window event so the list stays prop-free. */}
        {EVENT_SYSTEM_KEYS.has(msg.systemParams?.k) && msg.systemParams?.p?.eventId && (
          <button type="button" className="ch-system-link"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_EVENT, {
              detail: { eventId: msg.systemParams.p.eventId, conversationId: msg.conversationId },
            }))}>
            View event
          </button>
        )}
      </div>
    )
  }

  const media = msg.media || []
  const hasText = !!(msg.body || '').trim()
  const onlyMedia = !hasText && media.length > 0 && !msg.deleted
  const isVisualOnly = onlyMedia && media.every(m => m.kind === 'IMAGE' || m.kind === 'VIDEO')
  /* 1–3 emoji and nothing else: no bubble, shown large (spec §15.2 / §17). */
  /* Text moderation v2: a LIMITED message is a placeholder with Show for its recipient (never for its sender), and its words reach
     neither the accessible name nor the link preview while it is hidden. */
  const limitedHide = !!msg.limited && !mine && !msg.deleted && !limitShown && hasText
  const emojiOnly = !msg.deleted && !msg.replyTo && !limitedHide && !msg.forwardedFrom && !media.length && !msg.poll && !msg.location && !msg.contact && !msg.share
    ? emojiOnlyCount(msg.body) : 0
  /* ONE accessible name per message (spec §24.1): who, when, what, reactions, status. */
  const what = msg.deleted ? nt('ch.deleted')
    : limitedHide ? textmodText('ui.limitedMessage')
    : (msg.body || '').trim() ? (msg.body.length > 160 ? `${msg.body.slice(0, 160)}…` : msg.body)
    : msg.share ? nt('ch.a11y.shared')
    : msg.location ? nt('ch.a11y.location')
    : ({ IMAGE: 'ch.a11y.photo', VIDEO: 'ch.a11y.video', VOICE: 'ch.a11y.voice', FILE: 'ch.a11y.file' }[media[0]?.kind] ? nt({ IMAGE: 'ch.a11y.photo', VIDEO: 'ch.a11y.video', VOICE: 'ch.a11y.voice', FILE: 'ch.a11y.file' }[media[0].kind]) : '')
  const reactionTotal = (msg.reactions || []).reduce((a, r) => a + (r.count || 0), 0)
  const ariaStatus = msg.failed ? nt('ch.st.failed') : (mine && msg.pending ? nt('ch.st.sending') : '')
  const rowLabel = [
    nt('ch.a11y.message', { who: mine ? nt('ch.a11y.me') : senderName, time: exactTime(Date.parse(msg.createdAt), { lang: nlang, digits }), what }),
    reactionTotal ? nt('ch.a11y.reactions', { count: reactionTotal }) : '',
    ariaStatus,
  ].filter(Boolean).join(', ')
  const showMeta = showTime || reveal || msg.pending || msg.failed || selecting

  /* ----- who removed it -----
     A tombstone that says only "This message was deleted" leaves the room
     guessing whether the author changed their mind or a moderator stepped in —
     a real difference in a group. `deletedBy` is stamped from the actor on the
     `message.deleted` frame (and locally on my own delete); when it is absent
     — history loaded from the REST page carries no actor — the copy stays
     deliberately impersonal rather than guessing that the sender did it. */
  const deleterId = msg.deletedBy || null
  // `enrichAuthor(null, id)` is a synchronous directory read that returns null
  // until the profile lands, so the name arrives a beat after the tombstone.
  // The interim copy is the impersonal one — never the sender's name, which
  // would be a guess in exactly the case this exists to disambiguate.
  const deleterCard = deleterId ? enrichAuthor(null, deleterId) : null
  const deleterName = String(deleterId) === String(msg.senderId)
    ? senderName
    : (deleterCard?.full || deleterCard?.handle || null)
  const deletedNote = !msg.deleted ? null
    : msg.systemEvent === 'REMOVED_BY_ADMIN' ? 'Removed by an admin'
    : !deleterId ? nt('ch.deleted')
      : String(deleterId) === String(myId) ? 'You deleted this message'
        : deleterName ? `${deleterName} deleted this message`
          : nt('ch.deleted')

  /* Receipt ladder: pending → sent → delivered → read. Only for my own
     messages, and only once the server has assigned a real id. */
  /* The tick is an <svg> with no accessible name, so each state carries an
     sr-only word alongside it — otherwise "sent" vs "read" is invisible to a
     screen-reader user, which is the entire point of a receipt. */
  let receipt = null
  if (mine && !msg.deleted && !msg.failed) {
    /* With read receipts off (mine or the peer's — the gate is symmetric) the
       server sends no `receipt.*` frames and nulls the peer markers, so the
       ladder can never advance past "sent". Showing a permanently-single tick
       reads as "undelivered"; show the plain sent mark with honest wording
       instead of a promise the privacy setting has already broken. */
    const state = msg.pending ? 'pending'
      : receiptsOff ? 'sent'
      : gteId(peerRead, msg.id) ? 'read'
      : gteId(peerDelivered, msg.id) ? 'delivered'
      : 'sent'
    const label = state === 'sent' && receiptsOff
      ? 'Sent · read receipts are off'
      : { pending: 'Sending', sent: 'Sent', delivered: 'Delivered', read: 'Seen' }[state]
    receipt = (
      <span className="ch-receipt" title={label}>
        {state === 'pending'
          ? <Icon name="clock" className="sm" aria-hidden="true"/>
          : <Ticks state={state}/>}
        <span className="sr-only">{label}</span>
      </span>
    )
  }

  const menuItems = []
  if (!msg.deleted && !msg.pending) {
    menuItems.push({ key: 'reply', label: nt('ch.menu.reply'), icon: 'reply', run: () => onReply?.(msg) })
    if (hasText && !limitedHide) {
      menuItems.push({
        key: 'copy',
        label: nt('ch.menu.copy'),
        icon: 'copy',
        run: async () => {
          try { await navigator.clipboard.writeText(msg.body); showToast('Copied') }
          catch { showToast('Could not copy') }
        },
      })
    }
    /* A view-once message can't be forwarded (server: VIEW_ONCE_NOT_FORWARDABLE) — don't offer it. */
    if (!(msg.media || []).some(m => m.viewOnce)) {
      menuItems.push({ key: 'forward', label: nt('ch.menu.forward'), icon: 'forward', run: () => onForward?.(msg) })
    }
    if (onSelect) menuItems.push({ key: 'select', label: nt('ch.menu.select'), icon: 'checks', run: () => onSelect(msg) })
    /* VoiceNote surfaces no anchor, and since every audio row renders as the
       player (mediaFrom normalises AUDIO→VOICE) this menu is the only place a
       received recording — a lecture, a nasheed — can be SAVED. */
    const audio = (msg.media || []).filter(m => m.kind === 'VOICE' && m.url && !m.viewOnce && !m.gone)
    if (audio.length) {
      menuItems.push({
        key: 'saveaudio',
        label: audio.length === 1 ? 'Save audio' : `Save audio (${audio.length})`,
        icon: 'download',
        run: () => {
          for (const m of audio) {
            const a = document.createElement('a')
            a.href = m.url
            a.download = m.fileName || 'audio'
            document.body.appendChild(a)
            a.click()
            a.remove()
          }
        },
      })
    }
    // A star is PRIVATE — nobody else can see it, so it is offered on every
    // readable message, mine or not.
    menuItems.push(msg.starred
      ? { key: 'unstar', label: 'Remove star', icon: 'staroff', run: () => onStar?.(msg) }
      : { key: 'star', label: 'Star message', icon: 'star', run: () => onStar?.(msg) })
    if (canPin) {
      menuItems.push(isPinned
        ? { key: 'unpin', label: 'Unpin', icon: 'pinoff', run: () => onUnpin?.(msg) }
        : { key: 'pin', label: 'Pin', icon: 'pin', run: () => onPin?.(msg) })
    }
    // "Seen by" is a group affordance for your OWN messages; in a DM the tick
    // ladder already says it, and the endpoint excludes the sender anyway.
    if (isGroup && mine) {
      menuItems.push({ key: 'seen', label: 'Seen by', icon: 'checks', run: () => onSeenBy?.(msg) })
    }
    /* Reporting your own message tells the moderators nothing, so the row is
       offered on received messages only. The report names the MESSAGE itself —
       moderators resolve the thread from it, which is why no conversation id
       is sent. */
    if (!mine && msg.id) {
      menuItems.push({
        key: 'report', label: 'Report message', icon: 'flag',
        /* `subject` is the dialog's excerpt plate: in a run of near-identical
           bubbles "this message" alone does not say WHICH one, and a report
           filed against the wrong message is worse than none. It is shown
           locally, never sent. */
        run: () => openReport({
          targetType: 'MESSAGE', targetId: msg.id, targetLabel: 'this message',
          subject: hasText ? msg.body : '',
        }),
      })
    }
    if (mine && hasText) menuItems.push({ key: 'edit', label: 'Edit', icon: 'edit', run: () => onEdit?.(msg) })
    /* Two genuinely different deletes, so they are two rows rather than one
       ambiguous "Delete". "for me" is available on ANY readable message and
       hides it only from this account; "for everyone" tombstones it for the
       whole room and is the sender's / an admin's call. */
    menuItems.push({ key: 'delete-me', label: 'Delete for me', icon: 'eyeoff', run: () => onDelete?.(msg, 'me') })
    if (mine || canModerate) {
      menuItems.push({
        key: 'delete', label: 'Delete for everyone', icon: 'trash', danger: true,
        run: () => onDelete?.(msg, 'everyone'),
      })
    }
  }

  return (
    <div
      ref={wrapRef}
      className={
        'ch-row' +
        (mine ? ' mine' : '') +
        (runStart ? ' run-start' : '') +
        (runEnd ? ' run-end' : '') +
        (position ? ` pos-${position}` : '') +
        (isGroup ? ' in-group' : '') +
        (emojiOnly ? ' emoji-only' : '') +
        (showMeta ? ' show-meta' : '') +
        (selecting ? ' selecting' : '') +
        (selected ? ' selected' : '')
      }
      data-mid={msg.id}
      role={selecting ? 'checkbox' : 'group'}
      aria-checked={selecting ? selected : undefined}
      aria-label={rowLabel}
      tabIndex={-1}
      onClick={selecting ? (e) => { e.preventDefault(); onToggleSelect?.(msg) } : undefined}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (selecting) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onToggleSelect?.(msg) } return }
        if (e.key === 'Enter' && !msg.deleted && !msg.pending) { e.preventDefault(); hydrate(); setMenuOpen(true) }     // Enter opens the actions (spec §24.1)
      }}
    >
      {selecting && (
        <span className="ch-selbox" aria-hidden="true">{selected && <Icon name="check" className="xs"/>}</span>
      )}
      {/* avatar column — always occupies space so bubbles in a run stay
          aligned. The spacer class is `ghost`, NOT `hidden`: styles.css ships
          a global `.hidden{display:none!important}` utility that collapses
          the column entirely, which made every non-tail bubble slide left
          into the gutter and jump right again on the avatar row. */}
      {!mine && (
        <div className={'ch-row-av' + (showAvatar ? '' : ' ghost')}>
          {showAvatar && (
            <button
              type="button"
              className="ch-av-btn"
              onClick={() => onOpenProfile?.(msg.senderId)}
              aria-label={`View ${senderName}'s profile`}
            >
              <Avatar
                size={30}
                src={sender?.profileImage || null}
                initials={sender?.initials || '·'}
                color={sender?.avc}
              />
            </button>
          )}
        </div>
      )}

      <div className="ch-stack">
        {showSender && isGroup && !mine && (
          <div className="ch-sender" dir="auto" style={{ color: `var(--chat-m${memberSlot(msg.senderId)})` }}>
            {senderName}
            {sender?.verified && <Verify/>}
          </div>
        )}

        <div
          className={
            'ch-bubble' +
            (msg.pending ? ' pending' : '') +
            (msg.failed ? ' failed' : '') +
            (msg.deleted ? ' deleted' : '') +
            (isVisualOnly ? ' media-only' : '') +
            (emojiOnly ? ` emoji-only n${emojiOnly}` : '') +
            (flash ? ' flash' : '')
          }
          onClick={(e) => { if (selecting || e.defaultPrevented) return; if (e.target.closest('a,button,input,textarea,video,audio,img,[role=button]')) return; setReveal(v => !v) }}
          onTouchStart={startPress}
          onTouchEnd={endPress}
          onTouchMove={endPress}
          onContextMenu={(e) => {
            /* Two escapes from the custom menu: (1) a non-collapsed selection
               inside the bubble means the user right-clicked to COPY those
               words — hand them the native menu, ours only offers whole-body
               copy; (2) Android synthesizes contextmenu at ~500ms of press,
               right after our 460ms long-press sheet — without the guard one
               press opened BOTH surfaces. */
            const sel = typeof window !== 'undefined' ? window.getSelection() : null
            if (sel && !sel.isCollapsed && e.currentTarget.contains(sel.anchorNode)) return
            e.preventDefault()
            if (sheetOpen) return
            setMenuOpen(true)
          }}
        >
          {msg.deleted ? (
            <span className="ch-text ch-deleted-note">
              <Icon name="eyeoff" className="ch-deleted-ico" aria-hidden="true"/>
              <span dir="auto">{deletedNote}</span>
            </span>
          ) : (
            <>
              {msg.forwardedFrom && (
                <div className="ch-fwdmark"><Icon name="forward"/>{nt('ch.forwarded')}</div>
              )}

              {msg.replyTo && (
                <button
                  type="button"
                  className="ch-quote"
                  /* A tombstoned target is knowable here, so don't send the
                     reader on a jump that walks the whole history and fails.
                     A target hidden by the server's floor is NOT knowable —
                     that case is handled by the toast in ChatPage.onJump. */
                  disabled={msg.replyTo.deleted}
                  onClick={(e) => { e.stopPropagation(); onJumpTo?.(msg.replyTo.messageId) }}
                  aria-label={msg.replyTo.deleted
                    ? 'The replied message was deleted'
                    : `Go to the replied message${quotedName ? ` from ${quotedName === 'You' ? 'you' : quotedName}` : ''}`}
                >
                  {/* The caption IS the attribution — the quoted author's
                      name once the directory resolves it, the old generic
                      labels until then. */}
                  <span className="ch-quote-who" dir="auto">
                    {quotedName
                      || (msg.replyTo.senderId === msg.senderId ? 'Reply' : 'In reply to')}
                  </span>
                  <span className={'ch-quote-txt' + (msg.replyTo.deleted ? ' gone' : '')} dir="auto">
                    {msg.replyTo.deleted
                      ? 'Original message deleted'
                      : (msg.replyTo.limited === true && String(msg.replyTo.senderId) !== String(myId)
                        ? textmodText('ui.limitedMessage')                        // a limited message's words never leak through a quote
                        : msg.replyTo.snippet || {
                          IMAGE: 'Photo', VIDEO: 'Video', VOICE: 'Voice message', FILE: 'File',
                        }[msg.replyTo.type] || 'Message')}
                  </span>
                </button>
              )}

              {!!media.length && (
                <MediaBlock media={media} messageId={msg.id} mine={mine}
                  senderName={senderName} senderId={msg.senderId} conversationId={msg.conversationId}
                  onOpenMedia={onOpenMedia}/>
              )}

              {/* Typed payloads. Each is keyed on its OWN field rather than on
                  `msg.type`, so a row whose type and payload disagree renders
                  what it actually has instead of an empty card. */}
              {msg.poll && (
                <PollCard msg={msg} poll={msg.poll} canClose={canModerate || mine} onPoll={onPoll}/>
              )}
              {msg.location && <LocationCard location={msg.location} mine={mine}/>}
              {msg.contact && <ContactCard contact={msg.contact} onOpenProfile={onOpenProfile}/>}
              {msg.share && <SharedCard share={msg.share}/>}

              {hasText && limitedHide && <ChatLimited onShow={() => setLimitShown(true)}/>}
              {hasText && !limitedHide && (
                <span className="ch-text" dir="auto">{renderText(storyMarkerFromText(msg.body) ? stripStoryMarker(msg.body) : msg.body)}</span>
              )}
              {hasText && !limitedHide && !msg.pending && !msg.failed && (storyMarkerFromText(msg.body)
                ? <StoryLinkCard {...storyMarkerFromText(msg.body)}/>      // a story reply / reaction renders as a story card (STORY_PLAYBACK §6)
                : reelIdFromText(msg.body)
                  ? <ReelLinkCard reelId={reelIdFromText(msg.body)}/>      // a shared reel renders as a reel card (REELS_VIEWER §2)
                  : <LinkPreviewCard conversationId={msg.conversationId} body={msg.body}/>)}
            </>
          )}

          <span className="ch-meta">
            {msg.starred && !msg.deleted && (
              <span className="ch-meta-star" title="Starred">
                <Icon name="star" aria-hidden="true"/>
                <span className="sr-only">Starred</span>
              </span>
            )}
            {msg.editedAt && !msg.deleted && (
              // The WHEN of the edit exists in the data; a hover away, not hidden.
              <span className="ch-meta-edited" title={`Edited ${new Date(msg.editedAt).toLocaleString()}`}>
                {nt('ch.edited')}
              </span>
            )}
            {msg.failed
              ? <span className="ch-meta-failed">{nt('ch.st.failed')}</span>
              : <span title={exactTime(Date.parse(msg.createdAt), { lang: nlang, digits })}>{clockOf(msg.createdAt)}</span>}
            {receipt}
          </span>
        </div>

        {mine && msg.limited && !msg.deleted && <ChatSenderNote kind="limited"/>}
        {mine && !msg.limited && msg.hint === 'mod.nudgeSent' && !msg.deleted && <ChatSenderNote kind="nudge"/>}

        {msg.failed && (
          <button type="button" className="ch-retry" onClick={() => onRetry?.(msg)}>
            <Icon name="repost" className="sm"/> {nt('ch.retry')}
          </button>
        )}

        {!!(msg.reactions || []).length && !msg.deleted && (
          <div
            className="ch-reacts"
            onPointerEnter={hydrate}
            onTouchStart={hydrate}
            onFocusCapture={hydrate}
          >
            {msg.reactions.map(r => (
              <button
                key={r.emoji}
                type="button"
                className={'ch-react' + (r.reactedByMe ? ' mine' : '')}
                onClick={() => onReact?.(msg.id, r.emoji)}
                aria-pressed={!!r.reactedByMe}
                aria-label={`${r.emoji} ${r.count}`}
              >
                <span aria-hidden="true">{r.emoji}</span>
                {r.count > 1 && <span className="ch-react-n">{r.count}</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* hover rail — hidden on touch by CSS, replaced by long-press */}
      {!msg.deleted && !msg.pending && !selecting && (
        <div className={'ch-tools' + (menuOpen || reactOpen ? ' open' : '')}>
          <div className="ch-tool-wrap">
            <button
              type="button"
              ref={reactBtnRef}
              className="ch-tool"
              onClick={() => { setMenuOpen(false); hydrate(); setReactOpen(v => !v) }}
              aria-label="React to message"
              aria-expanded={reactOpen}
              title="React"
            >
              <Icon name="smile"/>
            </button>
            <Popover
              anchorRef={reactBtnRef}
              open={reactOpen}
              onClose={() => { setReactOpen(false); reactBtnRef.current?.focus() }}
              className="ch-quickreact"
              ariaLabel="Quick reactions"
              align={mine ? 'end' : 'start'}
              prefer="top"
            >
              <div role="none" className="ch-menu-rove" onKeyDown={qrRove.onKeyDown}>
              {quick.map((e, i) => (
                <button
                  key={e}
                  type="button"
                  className="ch-qr"
                  role="menuitem"
                  tabIndex={qrRove.idx === i ? 0 : -1}
                  ref={(el) => { qrRove.refs.current[i] = el }}
                  onMouseEnter={() => qrRove.setIdx(i)}
                  onClick={() => { setReactOpen(false); reactBtnRef.current?.focus(); onReact?.(msg.id, e) }}
                  aria-label={`React ${e}`}
                >
                  {e}
                </button>
              ))}
              </div>
            </Popover>
          </div>

          <button
            type="button"
            className="ch-tool"
            onClick={() => onReply?.(msg)}
            aria-label="Reply to message"
            title="Reply"
          >
            <Icon name="reply"/>
          </button>

          <div className="ch-tool-wrap">
            <button
              type="button"
              ref={menuBtnRef}
              className="ch-tool"
              onClick={() => { setReactOpen(false); setMenuOpen(v => !v) }}
              aria-label="Message actions"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="More"
            >
              <Icon name="more"/>
            </button>
            <Popover
              anchorRef={menuBtnRef}
              open={menuOpen}
              onClose={() => { setMenuOpen(false); menuBtnRef.current?.focus() }}
              className="ch-tool-menu"
              ariaLabel="Message actions"
              align={mine ? 'end' : 'start'}
              prefer="bottom"
            >
              <div role="none" className="ch-menu-rove" onKeyDown={menuRove.onKeyDown}>
              {menuItems.map((it, i) => (
                <button
                  key={it.key}
                  type="button"
                  role="menuitem"
                  tabIndex={menuRove.idx === i ? 0 : -1}
                  ref={(el) => { menuRove.refs.current[i] = el }}
                  onMouseEnter={() => menuRove.setIdx(i)}
                  className={'ch-menu-item' + (it.danger ? ' danger' : '')}
                  onClick={() => { closeAll(); menuBtnRef.current?.focus(); it.run() }}
                >
                  <Icon name={it.icon} className="sm"/>
                  <span>{it.label}</span>
                </button>
              ))}
              </div>
            </Popover>
          </div>
        </div>
      )}

      {/* touch: long-press action sheet (the hover rail is hidden under 720px) */}
      {sheetOpen && (
        <div
          className="ch-sheet-scrim"
          role="presentation"
          onClick={() => setSheetOpen(false)}
        >
          <div
            className="ch-sheet"
            role="menu"
            aria-label="Message actions"
            ref={sheetRef}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ch-sheet-reacts">
              {quick.map(e => (
                <button
                  key={e}
                  type="button"
                  className="ch-qr"
                  role="menuitem"
                  onClick={() => { setSheetOpen(false); onReact?.(msg.id, e) }}
                  aria-label={`React ${e}`}
                >
                  {e}
                </button>
              ))}
            </div>
            {menuItems.map(it => (
              <button
                key={it.key}
                type="button"
                role="menuitem"
                className={'ch-menu-item' + (it.danger ? ' danger' : '')}
                onClick={() => { setSheetOpen(false); it.run() }}
              >
                <Icon name={it.icon} className="sm"/>
                <span>{it.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default MessageBubble
