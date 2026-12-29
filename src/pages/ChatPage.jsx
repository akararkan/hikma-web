/* =========================================================
   Chat page — /chat · /chat/requests · /chat/:id
   ---------------------------------------------------------
   The shell that orchestrates the two panes. It owns nothing
   about messages: `useThread` is instantiated ONCE here and the
   same object is handed to both the timeline and the composer,
   so an optimistic send appears in the thread without a second
   copy of the state.

   From 600px the list and the thread sit side by side (plus the
   info panel as a third pane from 1200px); below 600px exactly
   one pane shows (the thread when a :id is present) with a back
   button. The shell, list header and bars are Tailwind/shadcn;
   the timeline, composer and old panels are restyled in
   styles/nibras/chat.css.
   ========================================================= */
import React from 'react'
import { SelectBar } from '../components/chat/SelectBar.jsx'
import { notifMoment } from '../components/NotifAsk.jsx'
import { tq } from '../lib/nscStrings.js'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Pills, EmptyState } from '../components/nibras/kit.jsx'
import { Icon, MediaImage, showToast } from '../components/ui.jsx'
import { Loader, ErrorState } from '../components/states.jsx'
import { IconBtn, CountPill } from '../components/chat/chatUi.jsx'
import { useMedia } from '../components/chat/useMedia.js'
import { uiConfirm } from '../components/Dialog.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { useChat } from '../context/ChatContext.jsx'
import { useThread } from '../components/chat/useThread.js'
import { ConversationList } from '../components/chat/ConversationList.jsx'
import NewFollowers from '../components/chat/NewFollowers.jsx'
import { ConversationHeader } from '../components/chat/ConversationHeader.jsx'
import { MessageList } from '../components/chat/MessageList.jsx'
import { Composer } from '../components/chat/Composer.jsx'
import { ConversationInfo } from '../components/chat/ConversationInfo.jsx'
import { NewChatModal } from '../components/chat/NewChatModal.jsx'
import { ChatSearchPanel } from '../components/chat/ChatSearchPanel.jsx'
import { RequestsPanel } from '../components/chat/RequestsPanel.jsx'
import { StarredPanel } from '../components/chat/StarredPanel.jsx'
import { ScheduledPanel } from '../components/chat/ScheduledPanel.jsx'
import { ChatPrefsPanel } from '../components/chat/ChatPrefsPanel.jsx'
import { SeenBySheet } from '../components/chat/SeenBySheet.jsx'
import { useServerDraft } from '../components/chat/useServerDraft.js'
import { PostComposer } from '../components/chat/PostComposer.jsx'
import { LocationSheet } from '../components/chat/LocationSheet.jsx'
import { JumpBar } from '../components/chat/JumpBar.jsx'
import { EventsPanel } from '../components/chat/EventsPanel.jsx'
import { mergeDrafts, OPEN_EVENT } from '../lib/chatExtras.js'
import { PinDialog } from '../components/chat/PinDialog.jsx'
import { useGroupSettings } from '../components/chat/useGroupSettings.js'
import { attachAllowed } from '../lib/chatGroups.js'
import { VideoPlayer } from '../components/chat/VideoPlayer.jsx'
import { deleteIntentOf, leaveIntentOf, sendBlockReason, canSendIn } from '../components/chat/conversationActions.js'
import { typingSentence, dominantActivity } from '../components/chat/activity.js'
import { api } from '../api/index.js'
import { maxId } from '../api/ids.js'
import { chatError } from '../components/chat/chatErrors.js'
import { isModerationError } from '../lib/moderation.js'


/* The chat shell can host exactly ONE end-edge panel at a time: on desktop
   they all occupy the same third column, and on mobile they are all
   full-bleed sheets. Modelling that as one state instead of six booleans is
   what makes the exclusivity structural rather than something every toggle
   has to remember to enforce.

   SEARCH and SEARCH_ALL render the SAME component from two entry points —
   the thread header ("this chat") and the messages-list header ("all
   chats"). They are two values rather than one value plus a scope flag so
   that `togglePanel` keeps working verbatim for both: each button reports
   its own `aria-pressed`, re-clicking the one you opened closes the panel,
   and clicking the *other* one switches scope instead of dismissing. */
const PANELS = {
  INFO: 'info', SEARCH: 'search', SEARCH_ALL: 'search-all',
  STARRED: 'starred', SCHEDULED: 'scheduled', PREFS: 'prefs',
  /* Every pending send-later message across chats (GET /chat/scheduled), opened from the list header. */
  SCHEDULED_ALL: 'scheduled-all',
}

/** "last seen 3h ago" from a presence record, or null while online/unknown. */
function lastSeenLabel(p) {
  if (!p || p.status === 'online') return null
  const ms = p.lastSeenEpochMs
  if (!ms) return 'offline'
  const mins = Math.floor((Date.now() - ms) / 60000)
  if (mins < 1) return 'last seen just now'
  if (mins < 60) return `last seen ${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `last seen ${hrs}h ago`
  return `last seen ${Math.floor(hrs / 24)}d ago`
}

/* Full-screen viewer for a message's images/videos. Local to the page because
   the thread is the only place chat media is opened from, and it must sit
   above every pane (info panel, search slide-over) rather than inside one. */
function MediaLightbox({ items, index, onClose }) {
  const [i, setI] = React.useState(index || 0)
  const many = items.length > 1
  const boxRef = React.useRef(null)
  const touch = React.useRef(null)   // swipe origin — arrows/keys already exist; this is the touch path

  React.useEffect(() => {
    // Remember what had focus so it can be restored on close — otherwise
    // dismissing the viewer drops the caret back to <body> and a keyboard
    // user loses their place in the thread.
    const opener = document.activeElement
    const onKey = (e) => {
      if (e.key === 'Escape') { onClose(); return }
      /* This listener is on `window` with capture, so it runs BEFORE the
         focused element's own handler and `stopPropagation` down there cannot
         reach it. The video player owns the arrow keys (seek, volume) while
         the focus is inside it, so the slide navigation stands down —
         otherwise nudging the playhead skips to the next photo. */
      const inPlayer = e.target instanceof Element && e.target.closest('.vp')
      if (many && !inPlayer && e.key === 'ArrowRight') setI(v => (v + 1) % items.length)
      if (many && !inPlayer && e.key === 'ArrowLeft') setI(v => (v - 1 + items.length) % items.length)
      if (e.key !== 'Tab') return
      // Trap Tab inside the viewer.
      const nodes = boxRef.current?.querySelectorAll('button,[href]')
      if (!nodes?.length) return
      const list = [...nodes].filter(n => !n.disabled && n.offsetParent !== null)
      if (!list.length) return
      const first = list[0]
      const last = list[list.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey, true)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    boxRef.current?.querySelector('button')?.focus()
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = prev
      if (opener instanceof HTMLElement) opener.focus()
    }
  }, [items.length, many, onClose])

  const m = items[i]
  if (!m) return null

  return (
    <div className="ch-lightbox" role="dialog" aria-modal="true" aria-label="Media viewer"
      ref={boxRef}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}
      /* Horizontal swipe = previous/next, mirroring the arrow keys. Mostly-
         horizontal only (1.5× dominance) so scrubbing/scrolling gestures
         aren't hijacked, and the video player keeps its own gestures. */
      onTouchStart={(e) => { if (e.touches.length === 1) touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
      onTouchEnd={(e) => {
        const t0 = touch.current
        touch.current = null
        if (!t0 || !many) return
        if (e.target instanceof Element && e.target.closest('.vp')) return
        const dx = e.changedTouches[0].clientX - t0.x
        const dy = e.changedTouches[0].clientY - t0.y
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          setI(v => (v + (dx < 0 ? 1 : -1) + items.length) % items.length)
        }
      }}>
      <a className="ch-lightbox-dl" href={m.url || undefined} target="_blank" rel="noopener noreferrer"
        download={m.fileName || undefined} onClick={(e) => e.stopPropagation()}>
        <Icon name="download" className="sm"/>Download
      </a>
      <button className="ch-lightbox-x" onClick={onClose} aria-label="Close viewer" title="Close">
        <Icon name="close"/>
      </button>
      {m.kind === 'VIDEO'
        /* The project's own player, not `controls`: the native bar cannot be
           themed, swallows Space and the arrow keys this dialog needs for
           Escape/next/previous, and on iOS it throws playback out to the
           system player — out of the viewer and out of the conversation.
           Keyed on the item so switching slides resets transport state
           instead of carrying the previous clip's position into the next. */
        ? <VideoPlayer key={m.storageKey || m.url || i} className="vp-lightbox"
            src={m.url || undefined} poster={m.thumbnailUrl || undefined}
            fileName={m.fileName || m.altText || ''} autoPlay/>
        : <MediaImage src={m.url || m.thumbnailUrl || undefined} alt={m.altText || ''}/>}
      {many && (
        <>
          <button className="ch-lightbox-nav prev" aria-label="Previous"
            onClick={(e) => { e.stopPropagation(); setI(v => (v - 1 + items.length) % items.length) }}>
            <Icon name="chevleft"/>
          </button>
          <button className="ch-lightbox-nav next" aria-label="Next"
            onClick={(e) => { e.stopPropagation(); setI(v => (v + 1) % items.length) }}>
            <Icon name="chevright"/>
          </button>
          <div className="ch-lightbox-n">{i + 1} / {items.length}</div>
        </>
      )}
    </div>
  )
}

/* Forward target picker — a small sheet listing the conversations you can post
   into. Kept local to the page because it is the only place a forward starts. */
function ForwardPicker({ msg, onClose, onPick }) {
  const { conversations } = useChat()
  const [q, setQ] = React.useState('')
  const [chosen, setChosen] = React.useState([])
  const MAX_TARGETS = 5          // the server forwards to at most five chats per action

  const needle = q.trim().toLowerCase()
  /* Forward re-evaluates FULL send permission against the target, so filtering
     on "am I a member?" alone offered admins-only groups
     that bounce with 403 after the user has already picked one. Same predicate
     as the composer, from one place. */
  const rows = conversations.filter(c => (
    canSendIn(c)
    && (!needle || (c.displayTitle || '').toLowerCase().includes(needle))
  ))
  const toggle = (cid) => setChosen(prev => (prev.includes(cid) ? prev.filter(x => x !== cid)
    : prev.length >= MAX_TARGETS ? (showToast(`You can forward to ${MAX_TARGETS} chats at a time`), prev) : [...prev, cid]))
  /* A live location cannot be forwarded (the server answers 400 LIVE_LOCATION_NOT_FORWARDABLE). */
  const liveLocation = !!msg?.location?.live && !!msg?.location?.sessionId

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="nb flex max-h-[min(40rem,calc(100dvh-2rem))] flex-col gap-3 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Forward to…</DialogTitle>
          <DialogDescription className="sr-only">Choose the conversations to forward this message to.</DialogDescription>
        </DialogHeader>
        {msg?.body && <p className="line-clamp-2 rounded-card bg-muted px-3 py-2 text-sm text-muted-foreground" dir="auto">{msg.body.slice(0, 140)}</p>}
        {liveLocation && <p className="rounded-card bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">A live location can&apos;t be forwarded.</p>}
        <Input className="h-10 rounded-pill bg-muted px-4" value={q} autoFocus
          onChange={e => setQ(e.target.value)} placeholder="Search conversations…" aria-label="Search conversations"/>
        <div className="-mx-2 min-h-24 flex-1 overflow-y-auto px-2">
          {rows.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No conversations to forward to.</p>}
          {rows.map(c => {
            const on = chosen.includes(c.id)
            return (
              <button key={c.id} type="button" role="checkbox" aria-checked={on} onClick={() => toggle(c.id)}
                className={cn('flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-start outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring', on && 'bg-accent')}>
                <span aria-hidden="true"
                  className={cn('grid size-5 flex-none place-items-center rounded-full border border-input [&_.ico]:size-3.5', on && 'border-primary bg-primary text-primary-foreground')}>
                  {on && <Icon name="check"/>}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground" dir="auto">{c.displayTitle}</span>
                {c.isGroup && <span className="flex-none rounded-pill bg-muted px-2 py-0.5 text-xs text-muted-foreground">Group</span>}
              </button>
            )
          })}
        </div>
        <DialogFooter className="flex-row items-center justify-between sm:justify-between">
          <span className="text-sm text-muted-foreground">{chosen.length ? `${chosen.length} selected` : `Pick up to ${MAX_TARGETS}`}</span>
          <Button type="button" disabled={!chosen.length || liveLocation} onClick={() => onPick(chosen)}>Forward</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function ChatPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { id } = useParams()
  const { user } = useAuth()
  const myId = user?.id || null
  const {
    getConvo, setActiveConversation, typingIn, presenceOf, watchPresence, upsertConvo, patchConvo, subscribe,
    sendTyping, conversations, archived, loading, requestCount, loadArchived,
    removeConvo, deleteConvo, userOf, watchUsers, chatSettings, connected,
    inboxHasMore, archivedHasMore, inboxLoadingMore, loadMoreInbox, loadMoreArchived,
  } = useChat()
  const [query, setQuery] = React.useState('')

  const isRequests = location.pathname.endsWith('/requests')
  const [listView, setListView] = React.useState('inbox')          // 'inbox' | 'archived'
  const view = isRequests ? 'requests' : listView

  const [replyTo, setReplyTo] = React.useState(null)
  const [editing, setEditing] = React.useState(null)
  const [panel, setPanel] = React.useState(null)             // one of PANELS, or null
  const [newChatOpen, setNewChatOpen] = React.useState(false)
  const [pendingJump, setPendingJump] = React.useState(null)
  const [forwarding, setForwarding] = React.useState(null)   // message awaiting a target ({ …msg, ids } when several are selected)
  const [selection, setSelection] = React.useState(null)      // select mode (brief §18.5): null = off, otherwise a Set of message ids
  const [seenFor, setSeenFor] = React.useState(null)         // message whose readers we're showing
  const [viewer, setViewer] = React.useState(null)           // { items, index } for the lightbox
  const [addingPeople, setAddingPeople] = React.useState(false)
  const [pinBarOpen, setPinBarOpen] = React.useState(true)
  /* The poll / location / contact composer is NOT part of `panel`: it may sit
     over an already open panel without evicting it. */
  const [extrasOpen, setExtrasOpen] = React.useState(false)   // poll / contact composer
  const [extrasKind, setExtrasKind] = React.useState('POLL')
  const [locOpen, setLocOpen] = React.useState(false)           // send location / share live location
  const [pinning, setPinning] = React.useState(null)           // message awaiting a pin duration (groups)
  /* Group events dialog: null (closed) | { eventId?: string, create?: boolean }. */
  const [eventsFor, setEventsFor] = React.useState(null)
  /* Cross-chat send-later queue for the list-header panel. */
  const [allScheduled, setAllScheduled] = React.useState([])
  /* Every server draft (GET /chat/drafts) — "Draft: …" on inbox rows, restored on any device. */
  const [serverDrafts, setServerDrafts] = React.useState([])

  const infoOpen = panel === PANELS.INFO

  // Deep links land before the inbox has loaded, so fall back to a direct fetch.
  const known = getConvo(id)
  const [fetched, setFetched] = React.useState(null)
  const [loadErr, setLoadErr] = React.useState(null)
  const convo = known || (fetched && fetched.id === id ? fetched : null)

  /* Read inside the resolve handler, so a row that arrived (or a receipt that
     landed) while the request was in flight is what we merge against. */
  const knownRef = React.useRef(false)
  const convoRef = React.useRef(null)
  React.useEffect(() => { knownRef.current = !!known; convoRef.current = convo })

  /* ONE authoritative GET per opened conversation, for two reasons:
     (1) a deep link lands before the inbox has loaded, so the row may not
         exist here at all;
     (2) even when it does, the conversation LIST response omits
         `peerLastReadMessageId` / `peerLastDeliveredMessageId` — only
         GET /conversations/{id} carries them. Without this the receipt
         ladder opened with no seed and every one of my bubbles showed a lone
         "Sent" tick until the peer happened to emit a fresh receipt.
     A known row is PATCHED with just those two marks (through maxId, so a
     slower response can't regress a live receipt) and never replaced: the
     DTO's `unreadCount` would resurrect a badge the read marker has already
     cleared. `hydratedRef` keeps it to one fetch per conversation. */
  const hydratedRef = React.useRef(null)
  React.useEffect(() => {
    if (!id) { setLoadErr(null); return undefined }
    if (hydratedRef.current === id) return undefined
    hydratedRef.current = id
    let alive = true
    setLoadErr(null)
    api.chat.conversations.get(id)
      .then(c => {
        if (!alive || !c) return
        setFetched(c)
        if (!knownRef.current) { upsertConvo(c); return }
        const cur = convoRef.current
        patchConvo(id, {
          peerLastReadMessageId: maxId(cur?.peerLastReadMessageId, c.peerLastReadMessageId),
          peerLastDeliveredMessageId: maxId(cur?.peerLastDeliveredMessageId, c.peerLastDeliveredMessageId),
        })
      })
      // A failure with the row already in hand is not fatal — we can render it.
      .catch(e => { if (alive && !knownRef.current) { hydratedRef.current = null; setLoadErr(e) } })
    return () => { alive = false }
  }, [id, upsertConvo, patchConvo])

  /* The rail row menu can delete the OPEN conversation without this page's own
     handlers running. `known` then misses, but `fetched` still holds the
     open-time DTO — so the transcript kept rendering, live-looking but dead:
     header actions silently no-oped (patchConvo maps over the lists, and the
     row is in neither). The rail reports the delete through this callback so
     the page can walk back to the rail; deletes from OTHER tabs arrive over
     SSE and are handled (with a toast) by the `gone` subscriber below. */
  const onRowDeleted = React.useCallback((convId) => {
    if (String(convId) === String(id)) navigate('/chat', { replace: true })
  }, [id, navigate])

  // Tell the badge model which thread is open so it never self-counts.
  React.useEffect(() => {
    setActiveConversation(id || null)
    return () => setActiveConversation(null)
  }, [id, setActiveConversation])

  // Reply/edit drafts belong to one conversation — drop them when it changes.
  React.useEffect(() => {
    setReplyTo(null); setEditing(null); setPanel(null)
    setViewer(null); setAddingPeople(false); setPinBarOpen(true); setSeenFor(null)
  }, [id])

  // One thread store, shared by the timeline and the composer.
  const thread = useThread(id || null)

  const peerId = convo?.peer?.id || null
  React.useEffect(() => { if (peerId) watchPresence([peerId]) }, [peerId, watchPresence])

  /* Live typers: [{ userId, activity }] — activity distinguishes typing from
     recording a voice note or sending files, exactly like Telegram/WhatsApp.
     Group typers get their real first name (and avatar, for the in-thread
     indicator) from the user directory. Deliberately NOT memoised: `userOf`
     is a sync ref read that resolves a beat after `watchUsers`, and a memo
     keyed on stable inputs would keep serving "Someone" after the name lands. */
  const typers = typingIn(id || '')
  const isGroupConvo = !!convo?.isGroup
  React.useEffect(() => {
    if (isGroupConvo && typers.length) watchUsers(typers.map(t => t.userId))
  }, [isGroupConvo, typers, watchUsers])
  const typerViews = typers.map(t => {
    const card = userOf(t.userId)
    return {
      ...t,
      name: isGroupConvo
        ? (card?.full?.split(' ')[0] || card?.handle || null)
        : (convo?.peer?.full?.split(' ')[0] || null),
      avatar: card?.profileImage || null,
      initials: card?.initials || null,
      avc: card?.avc || null,
    }
  })
  const typingLabel = typingSentence(typerViews, {
    isGroup: isGroupConvo, names: typerViews.map(t => t.name),
  })
  const typingActivity = typers.length ? dominantActivity(typers) : null

  const presenceLabel = React.useMemo(() => {
    if (!convo || convo.isGroup) return convo?.isGroup ? `${convo.memberCount || 0} members` : null
    const p = presenceOf(peerId)
    return p?.status === 'online' ? 'online' : lastSeenLabel(p)
  }, [convo, peerId, presenceOf])

  /* Receipt high-water marks for the OTHER party, so my own bubbles can show a
     delivered / read tick. Events carry no counts — we just keep the max id. */
  const [peerDelivered, setPeerDelivered] = React.useState(null)
  const [peerRead, setPeerRead] = React.useState(null)
  React.useEffect(() => { setPeerDelivered(null); setPeerRead(null) }, [id])

  /* SEED from the conversation DTO. Without this the marks start at 0 and
     re-opening a thread showed a single "Sent" tick on your whole history
     until the peer happened to emit a fresh receipt — the ladder had the
     right shape and no starting point. `peerLastRead/DeliveredMessageId` are
     DIRECT-only and come back `null` when either side has read receipts off,
     which stays `null` here — "nothing known", exactly the honest answer.
     Still a MAX, never assignment: a slow DTO must not regress a live receipt
     that already landed. `maxId`, not `Math.max`: these are Snowflake strings
     (api/ids.js), and Math.max would coerce them to lossy doubles. */
  const peerReadSeed = convo?.peerLastReadMessageId || null
  const peerDeliveredSeed = convo?.peerLastDeliveredMessageId || null
  React.useEffect(() => {
    if (peerReadSeed) setPeerRead(v => maxId(v, peerReadSeed))
    if (peerDeliveredSeed) setPeerDelivered(v => maxId(v, peerDeliveredSeed))
  }, [peerReadSeed, peerDeliveredSeed])

  React.useEffect(() => subscribe((evt) => {
    if (!id || evt.conversationId !== id) return
    if (String(evt.userId) === String(myId)) return          // my own receipts prove nothing
    if (evt.type === 'receipt.delivered') setPeerDelivered(v => maxId(v, evt.messageId || null))
    if (evt.type === 'receipt.read') setPeerRead(v => maxId(v, evt.lastReadMessageId || null))
  }), [subscribe, id, myId])

  /* My own switch is knowable; the peer's is not (their "off" is
     indistinguishable from "no messages yet" on the wire), so the tick copy
     only softens on the half we can state truthfully. */
  const receiptsOff = chatSettings?.readReceiptsEnabled === false

  /* "Drop the conversation from the inbox AND tear down its view" — the
     context does the first half; this is the second. Without it, losing access
     to the thread you are reading (the owner deleted the group, or you were
     removed) leaves you staring at a live-looking transcript you can no longer
     post to. Worse, the context's `removeConvo` makes `getConvo(id)` miss, so
     ChatPage's deep-link effect immediately re-fetches — and only the 404
     stops it, via an error pane that says nothing about what happened. */
  React.useEffect(() => subscribe((evt) => {
    if (!id || String(evt.conversationId) !== String(id)) return
    const gone = (evt.type === 'conversation.updated' && evt.memberChange === 'DELETED')
      || (evt.type === 'member.changed'
          && String(evt.userId) === String(myId)
          && (evt.memberChange === 'REMOVED'
           || evt.memberChange === 'LEFT'))
    if (!gone) return
    showToast(evt.type === 'conversation.updated'
      ? 'This conversation was deleted'
      : 'You are no longer a member of this conversation')
    navigate('/chat', { replace: true })
  }), [subscribe, id, myId, navigate])

  // The unread rule is pinned to the marker as it was when the thread opened —
  // a live-moving rule would slide down the screen as receipts land.
  const [unreadFrom, setUnreadFrom] = React.useState(null)
  const unreadPinnedFor = React.useRef(null)
  React.useEffect(() => {
    if (!convo || unreadPinnedFor.current === convo.id) return
    unreadPinnedFor.current = convo.id
    /* '0' — a STRING sentinel — for "unread and never read anything here", so
       the rule still renders above the very first message. The old numeric 0
       was falsy, and MessageList's `unreadFrom &&` guard silently dropped the
       rule in exactly that case. */
    setUnreadFrom(convo.unreadCount > 0 ? (convo.lastReadMessageId || '0') : null)
  }, [convo])

  // Composer draft lives here so it survives the info/search panels toggling.
  const [draft, setDraft] = React.useState('')
  React.useEffect(() => { setDraft('') }, [id])
  React.useEffect(() => { if (editing) setDraft(editing.body || '') }, [editing])

  /* The last automated-moderation refusal, alongside the draft because they are
     one situation: nothing was persisted, so the text is still the user's and
     this is the only record of why it did not go. Cleared when the thread
     changes — a refusal is about one message in one conversation. */
  const [refused, setRefused] = React.useState(null)
  React.useEffect(() => { setRefused(null) }, [id])

  /* Hand a refused write back to the composer intact.
     Order matters: the composer clears its own box the instant it submits (so
     the next message can be typed while the first is in flight), and this runs
     after the verdict, so it must not clobber whatever was typed in between —
     hence the `d ||` guard. `reply` comes back too: a refusal did not persist
     the message, so it did not persist what the message was answering either.
     Returns whether it handled the error, so callers can fall through. */
  /* `files` only arrives from the RETRY path: a first send keeps its own tray
     (Composer holds it whenever the failure was a refusal), but a retry is
     replaying an outbox entry that dropPending is about to delete, so the File
     objects have to be handed forward or they are gone. */
  const [restage, setRestage] = React.useState(null)
  const [dropVeil, setDropVeil] = React.useState(false)   // pane dropzone highlight
  const dropDepthRef = React.useRef(0)
  const takeRefusal = React.useCallback((e, { body, reply, files } = {}) => {
    if (!isModerationError(e)) return false
    setRefused(e)
    if (body) setDraft(d => d || body)
    if (reply) setReplyTo(r => r || reply)
    if (files?.length) setRestage(files)
    return true
  }, [])

  /* …and it is mirrored to the server, so a half-written message follows the
     account across devices. Disabled while EDITING: the box then holds an
     existing message's text, and saving that as a draft would resurrect it
     as a new message the next time this thread is opened. */
  const draftSent = useServerDraft(convo?.id, {
    value: draft,
    enabled: !editing,
    onRestore: setDraft,
  })

  /* Why you can't post, in the backend's own precedence order. `null` = you can. */
  /* Why you can't post, in the backend's own precedence order. `null` = you
     can. Shared with the forward picker so the two can never disagree. */
  const lockedReason = React.useMemo(() => sendBlockReason(convo), [convo])
  /* Group v2 permissions for ME (media / polls greyed in the attach menu). A DM resolves to "everything allowed". */
  const group = useGroupSettings(convo?.id, !!convo?.isGroup)

  const isStaff = convo?.myRole === 'OWNER' || convo?.myRole === 'ADMIN'
  const canModerate = !!convo?.isGroup && isStaff
  const canPin = !convo?.isGroup || isStaff || convo?.settings?.whoCanPin === 'ALL_MEMBERS'
  const pinnedIds = React.useMemo(
    () => new Set((thread.pinned || []).map(m => m.id)),
    [thread.pinned],
  )

  React.useEffect(() => {
    if (!convo) return
    const prev = document.title
    document.title = `${convo.displayTitle || 'Chat'} · Nibras`
    return () => { document.title = prev }
  }, [convo])

  const onSelect = React.useCallback((cid) => navigate(`/chat/${cid}`), [navigate])
  const onBack = React.useCallback(() => navigate('/chat'), [navigate])

  /* A tapped new-follower row opens the DM directly — createDirect is
     get-or-create on the backend, so an existing thread is reused. */
  const openDmWithFollower = React.useCallback(async (user) => {
    if (!user?.id) return
    try {
      const convo = await api.chat.conversations.createDirect(user.id)
      if (convo?.id) navigate(`/chat/${convo.id}`)
    } catch {
      showToast('Could not open a chat with @' + (user.handle || 'them'))
    }
  }, [navigate])

  /* Pop the messenger out into its own tab/window. Sized rather than a bare
     tab so it lands as a usable side-by-side pane; a blocked popup falls back
     to a normal tab rather than doing nothing. */
  const openInNewTab = React.useCallback(() => {
    const url = `${window.location.origin}/chat${id ? `/${id}` : ''}`
    const win = window.open(url, 'ika-messages', 'noopener,noreferrer,width=1100,height=820')
    if (!win) window.open(url, '_blank', 'noopener,noreferrer')
  }, [id])

  const onViewChange = React.useCallback((v) => {
    if (v === 'requests') { navigate('/chat/requests'); return }
    setListView(v)
    if (v === 'archived') loadArchived()
    if (isRequests) navigate('/chat')
  }, [navigate, isRequests, loadArchived])

  /* Jumping to a message that is older than the loaded window has to PAGE
     HISTORY IN first — setting a flash id alone would highlight a row that
     isn't mounted. `thread.jumpTo` walks the cursor back until the id lands
     (bounded), then the flash effect scrolls to it. A jump into a different
     conversation routes first and defers the id to the freshly-mounted
     thread via `deferredJump`, because this page's `thread` still points at
     the old conversation for one more render. */
  const [deferredJump, setDeferredJump] = React.useState(null)

  const onJump = React.useCallback((messageId, conversationId) => {
    // Any panel that can produce a jump (search, starred, pinned) has done its
    // job the moment one is taken — close whatever is open so the reader lands
    // on the message, not behind a slide-over.
    setPanel(null)
    if (!messageId) return
    if (conversationId && conversationId !== id) {
      setDeferredJump({ conversationId, messageId })
      navigate(`/chat/${conversationId}`)
      return
    }
    setPendingJump(null)                       // re-jumping to the same id must re-flash
    thread.jumpTo(messageId)
      .then(found => {
        if (found !== false) { setPendingJump(messageId); return }
        // The read path now floors every read at the caller's clear point AND
        // the hidden-history join point, so a VISIBLE message can legitimately
        // quote a target the server will never serve us. jumpTo walks back to
        // the start of history and comes back empty — say so instead of
        // leaving a dead click.
        showToast('That message isn’t available to you.')
      })
      .catch(() => setPendingJump(messageId))
  }, [id, navigate, thread])

  /* Deep link INTO a message: `/chat/{conversationId}?m={messageId}`.
     Anything that can produce a link to a message (a share, a notification)
     gets it for free.

     It routes through `deferredJump` rather than calling `thread.jumpTo`
     directly, because the thread for this conversation has usually not
     finished loading on the render where the URL first carries the param —
     that consume effect below already waits for exactly that.

     The param is stripped immediately (replace, so Back still leaves the
     chat): it has been consumed, and leaving it in the URL would re-fire the
     jump on every later re-render and fight the reader's own scrolling. */
  const jumpParam = React.useMemo(() => new URLSearchParams(location.search).get('m'), [location.search])
  React.useEffect(() => {
    if (!jumpParam || !id) return
    setDeferredJump({ conversationId: id, messageId: jumpParam })
    navigate(`/chat/${id}`, { replace: true })
  }, [jumpParam, id, navigate])

  /* Which conversation the thread store has actually FINISHED loading.
     `thread.loading` alone is not enough: on the first render after
     navigate() it still holds the previous conversation's settled `false`,
     so the consume effect below fired against the old store — jumpTo saw a
     reset cursor, returned false, and the jump was dropped with no retry.
     This ref only turns to the new id once its load has really completed. */
  const loadedForRef = React.useRef(null)
  React.useEffect(() => {
    if (!thread.loading) loadedForRef.current = id
  }, [thread.loading, id])

  // The routed-to conversation has mounted AND loaded its own thread — consume.
  React.useEffect(() => {
    if (!deferredJump || deferredJump.conversationId !== id) return
    if (thread.loading || loadedForRef.current !== id) return
    const { messageId } = deferredJump
    thread.jumpTo(messageId)
      .then(found => {
        if (found !== false) setPendingJump(messageId)
        else showToast('That message isn’t available to you.')
      })
      .catch(() => setPendingJump(messageId))
      // Cleared only AFTER the attempt, so a jump can never be swallowed by a
      // render that happened to run before the thread was ready.
      .finally(() => setDeferredJump(null))
  }, [deferredJump, id, thread])

  const onCreated = React.useCallback((c) => {
    setNewChatOpen(false)
    if (c?.id) navigate(`/chat/${c.id}`)
  }, [navigate])

  /* Leave a room / delete a DM from the info panel. The header owns its own
     copy of this for its overflow menu; both confirm before acting because
     neither is reversible from the client.

     Who gets which verb is NOT decided here — `leaveIntentOf.allowed` decides,
     because the rule has several arms (a group owner may only leave when
     alone) and two surfaces used to answer it separately. Everyone it says no
     to falls to DELETE, whose meaning depends on the role in turn — see
     conversationActions. */
  /* Guarded like the header's menu (`guard`/busy there): DialogHost STACKS
     dialogs, so an unguarded double-click queued a second confirm whose
     acceptance replayed the leave against a conversation already left — a 4xx
     error toast right after the success toast. */
  const leaveBusyRef = React.useRef(false)
  const onLeaveOrDelete = React.useCallback(async () => {
    if (!convo || leaveBusyRef.current) return
    leaveBusyRef.current = true
    try {
      const leave = leaveIntentOf(convo)
      const intent = deleteIntentOf(convo)
      const act = leave.allowed ? leave : intent
      const ok = await uiConfirm({
        title: act.title,
        message: act.message,
        danger: true,
        confirmLabel: act.confirmLabel,
      })
      if (!ok) return
      try {
        if (leave.allowed) {
          await api.chat.members.leave(convo.id)
          removeConvo(convo.id)            // the member.changed frame may lag — drop it now
        } else if (!await deleteConvo(convo.id)) {
          return                           // context rolled back + toasted — no success theatre
        }
        showToast(act.toast)
        setPanel(null)
        navigate('/chat')
      } catch (e) {
        showToast(chatError(e, leave.allowed ? 'Could not leave the group' : 'Could not delete'))
      }
    } finally {
      leaveBusyRef.current = false
    }
  }, [convo, removeConvo, deleteConvo, navigate])

  /* Every slide-over overlays the END edge of the shell — exactly where the
     info column sits on desktop — so they are mutually exclusive by
     construction: one `panel` value, toggled. Re-clicking the open one
     closes it. */
  const togglePanel = React.useCallback((next) => {
    setPanel(p => (p === next ? null : next))
  }, [])
  const toggleInfo = React.useCallback(() => togglePanel(PANELS.INFO), [togglePanel])
  const toggleSearch = React.useCallback(() => togglePanel(PANELS.SEARCH), [togglePanel])
  /* The list surface's own entry: message search that does NOT require a
     conversation to be open. Same machinery, different opening scope. */
  const toggleSearchAll = React.useCallback(() => togglePanel(PANELS.SEARCH_ALL), [togglePanel])
  const toggleStarred = React.useCallback(() => togglePanel(PANELS.STARRED), [togglePanel])
  const toggleScheduled = React.useCallback(() => togglePanel(PANELS.SCHEDULED), [togglePanel])
  const togglePrefs = React.useCallback(() => togglePanel(PANELS.PREFS), [togglePanel])

  /* ---- BF1 additions: cross-chat scheduled, server drafts, saved messages, group events ---- */
  const loadAllScheduled = React.useCallback(() => {
    api.chat.scheduled.all().then(setAllScheduled).catch(() => setAllScheduled([]))
  }, [])
  const toggleScheduledAll = React.useCallback(() => {
    setPanel(p => {
      const next = p === PANELS.SCHEDULED_ALL ? null : PANELS.SCHEDULED_ALL
      if (next) loadAllScheduled()
      return next
    })
  }, [loadAllScheduled])
  const cancelAnyScheduled = React.useCallback(async (sid) => {
    try { await api.chat.scheduled.cancel(sid); setAllScheduled(rows => rows.filter(r => r.id !== sid)) }
    catch (e) { showToast(chatError(e, "Couldn't cancel it"), 'err') }
  }, [])
  const editAnyScheduled = React.useCallback(async (row, change) => {
    try {
      const next = await api.chat.scheduled.reschedule(row, change)
      setAllScheduled(rows => rows.map(r => (r.id === row.id ? next : r)))
      showToast('Rescheduled')
      return true
    } catch (e) {
      showToast(chatError(e, "Couldn't reschedule it"), 'err')
      loadAllScheduled()
      return false
    }
  }, [loadAllScheduled])

  /* Server drafts are re-read when the open conversation changes (a send clears that row server-side). */
  React.useEffect(() => {
    let alive = true
    api.chat.drafts.all().then(rows => { if (alive) setServerDrafts(rows) }).catch(() => {})
    return () => { alive = false }
  }, [id])
  /* The open thread's box is this device's newest truth — it always wins over the server copy. */
  const openConvoId = convo?.id || null
  const draftsByConvo = React.useMemo(() => mergeDrafts(
    openConvoId && draft ? new Map([[openConvoId, { body: draft, updatedAt: Number.MAX_SAFE_INTEGER }]]) : new Map(),
    serverDrafts,
  ), [serverDrafts, openConvoId, draft])

  /* "Saved messages" is created on first open, never just by visiting the inbox. */
  const openSaved = React.useCallback(async () => {
    try {
      const saved = await api.chat.saved()
      if (saved?.id) { upsertConvo(saved); navigate(`/chat/${saved.id}`) }
    } catch (e) { showToast(chatError(e, "Couldn't open Saved messages"), 'err') }
  }, [navigate, upsertConvo])

  /* A timeline "View event" link (MessageBubble) asks for an event of the open group. */
  React.useEffect(() => {
    const onOpen = (e) => {
      const d = e.detail || {}
      if (!convo?.isGroup || (d.conversationId && String(d.conversationId) !== String(convo.id))) return
      setEventsFor({ eventId: d.eventId || null })
    }
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_EVENT, onOpen)
  }, [convo?.id, convo?.isGroup])
  React.useEffect(() => { setEventsFor(null) }, [id])

  /* "Delete for everyone" is irreversible for the whole room, so it confirms;
     "delete for me" only hides a row on this account and is undone by nothing
     more dramatic than scrolling, so it does not. Same verb on the wire, two
     very different blast radii — see conversationActions for the conversation
     -level twin of this distinction. */
  const onDeleteMessage = React.useCallback(async (m, scope = 'everyone') => {
    const mid = m?.id ?? m
    if (scope === 'me') { thread.deleteMessage(mid, 'me'); return }
    const ok = await uiConfirm({
      title: 'Delete for everyone?',
      message: 'This removes the message for every member of the conversation. A “message deleted” note stays in its place.',
      danger: true,
      confirmLabel: 'Delete for everyone',
    })
    if (ok) thread.deleteMessage(mid, 'everyone')
  }, [thread])

  /* ---- select mode (brief §18.5) ---- */
  const selectedMsgs = React.useMemo(() => (selection ? thread.messages.filter(m => selection.has(String(m.id))) : []), [selection, thread.messages])
  const toggleSelect = React.useCallback((m) => setSelection(prev => {
    if (!prev) return prev
    const next = new Set(prev); const k = String(m.id)
    if (next.has(k)) next.delete(k); else next.add(k)
    return next
  }), [])
  const exitSelect = React.useCallback(() => setSelection(null), [])
  React.useEffect(() => { setSelection(null) }, [convo?.id])           // never carry a selection into another chat
  React.useEffect(() => {                                              // Esc leaves select mode from anywhere (the focused row may have left the DOM)
    if (selection === null) return undefined
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); setSelection(null) } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selection])
  const forwardable = (m) => !m.deleted && !m.pending && !m.failed && !m.isSystem && !(m.media || []).some(x => x.viewOnce) && !m.location?.live
  const selectForward = () => {
    const ok = selectedMsgs.filter(forwardable)
    if (!ok.length) { showToast(tq('ch.sel.not_forwardable'), 'err'); return }
    if (ok.length < selectedMsgs.length) showToast(tq('ch.sel.not_forwardable'))
    setForwarding({ ...ok[0], ids: ok.map(m => m.id) })
  }
  const selectCopy = async () => {
    const text = selectedMsgs.filter(m => !m.deleted && (m.body || '').trim()).map(m => m.body).join('\n')
    try { await navigator.clipboard.writeText(text); showToast(tq('ch.sel.copied')); exitSelect() } catch { showToast('Could not copy', 'err') }
  }
  const selectDelete = async () => {
    const mine = selectedMsgs.every(m => String(m.senderId) === String(myId) || canModerate)
    if (mine) {
      const ok = await uiConfirm({ title: 'Delete for everyone?', message: 'This removes the selected messages for every member of the conversation.', danger: true, confirmLabel: 'Delete for everyone' })
      if (!ok) return
      for (const m of selectedMsgs) thread.deleteMessage(m.id, 'everyone')
    } else {
      for (const m of selectedMsgs) thread.deleteMessage(m.id, 'me')     // someone else's words can only be hidden on this account
    }
    exitSelect()
  }

  /* Queue a send-later message. The composer keeps its draft until the row is
     accepted, so a rejected schedule (a past time, a lost connection) never
     eats what you typed. */
  const onSchedule = React.useCallback(async ({ body, scheduledAt }) => {
    if (!body?.trim() || !scheduledAt) return
    try {
      await thread.scheduleMessage({ body, scheduledAt, replyToId: replyTo?.id ?? null })
      setReplyTo(null); setDraft('')
      showToast('Message scheduled')
    } catch { /* the thread store toasts the reason */ }
  }, [thread, replyTo])

  /* ----- live connection state -----
     The thread looks identical whether the socket is alive or dead: messages
     you send while offline queue as optimistic bubbles and receipts simply
     stop arriving, which reads as "nobody is answering me" rather than "you
     are not connected". Three states, and each one is a different sentence:

       offline      the device has no network at all (navigator.onLine)
       reconnecting the socket dropped and ChatContext is healing it
       restored     it came back — shown briefly, then it gets out of the way

     The banner is deliberately delayed: `connected` flickers false for a beat
     on the initial dial and during a token refresh, and a bar that strobes on
     every routine reconnect trains people to ignore it. */
  const [online, setOnline] = React.useState(() => navigator.onLine !== false)
  React.useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])

  const [netState, setNetState] = React.useState(null)   // null | 'offline' | 'reconnecting' | 'restored'
  const wasDownRef = React.useRef(false)
  React.useEffect(() => {
    if (!online) { wasDownRef.current = true; setNetState('offline'); return undefined }
    if (!connected) {
      const t = setTimeout(() => { wasDownRef.current = true; setNetState('reconnecting') }, 1200)
      return () => clearTimeout(t)
    }
    if (!wasDownRef.current) { setNetState(null); return undefined }
    // Back up: say so once, then disappear.
    wasDownRef.current = false
    setNetState('restored')
    const t = setTimeout(() => setNetState(null), 2400)
    return () => clearTimeout(t)
  }, [online, connected])

  const netBanner = netState && {
    offline: { icon: 'wifioff', text: 'You are offline — messages will send when you reconnect.', cls: 'off' },
    reconnecting: { icon: 'refresh', text: 'Reconnecting…', cls: 'wait' },
    restored: { icon: 'check', text: 'Back online', cls: 'ok' },
  }[netState]

  const threadOpen = !!id && !isRequests

  /* The bottom nav is fixed OUTSIDE <main>, so no selector rooted at this
     page can reach it. The stylesheet uses `body:has(.ch-thread-open)`, and
     this body class is the fallback for engines without :has() — without one
     of the two the nav sits on top of the composer. */
  React.useEffect(() => {
    document.body.classList.toggle('chat-thread-open', threadOpen)
    return () => document.body.classList.remove('chat-thread-open')
  }, [threadOpen])
  /* The info panel is a real third pane from 1200px and a side sheet below that. */
  const wide = useMedia('(min-width: 75rem)')
  const listTabs = [
    { value: 'inbox', label: 'Inbox' },
    { value: 'requests', label: 'Requests', count: requestCount },
    { value: 'archived', label: 'Archived', count: archived.length },
  ]

  return (
    /* `.nb` (the reset new markup needs) sits on each ported part, not on the root: the timeline, the composer and the
       old panels below are restyled, not rewritten, and keep the browser defaults their markup was written for.
       Exactly as tall as the window (minus the phone top bar and bottom tabs below 600px): the page never scrolls,
       only the conversation list and the thread do. One pane on phones, two from 600px, three with the info panel. */
    <div className={cn(
      'nb-chat relative grid w-full grid-cols-1 overflow-hidden bg-background text-foreground',
      'h-[calc(100dvh-7.25rem-env(safe-area-inset-bottom))] sm:h-dvh',
      'sm:grid-cols-[clamp(15rem,38%,22rem)_minmax(0,1fr)] md:grid-cols-[clamp(20.5rem,36%,22rem)_minmax(0,1fr)]',
      infoOpen && convo && 'lg:grid-cols-[clamp(16rem,28%,22rem)_minmax(0,1fr)_clamp(18rem,26%,22rem)]')}>
      <aside className={cn('nb min-h-0 min-w-0 flex-col border-border bg-background sm:flex sm:border-e', threadOpen ? 'hidden' : 'flex')} aria-label="Conversations">
        <header className="flex-none px-4 pt-3">
          <div className="flex min-h-12 items-center gap-1">
            <h1 className="min-w-0 flex-1 truncate text-2xl font-bold leading-tight text-foreground">Messages</h1>
            {/* The secondary tools live in one menu so the title never gets squeezed on a narrow list. */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconBtn icon="more" label="More"/>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem onSelect={toggleStarred}><Icon name="star" className="size-4"/>Starred messages</DropdownMenuItem>
                <DropdownMenuItem onSelect={toggleScheduledAll}><Icon name="clock" className="size-4"/>Scheduled messages</DropdownMenuItem>
                <DropdownMenuItem onSelect={toggleSearchAll}><Icon name="search" className="size-4"/>Search all messages</DropdownMenuItem>
                <DropdownMenuItem onSelect={togglePrefs}><Icon name="lock" className="size-4"/>Chat privacy</DropdownMenuItem>
                {/* Messages as a standalone window (`noopener` is set in openInNewTab). */}
                <DropdownMenuItem onSelect={openInNewTab} className="max-sm:hidden"><Icon name="external" className="size-4"/>Open in a new tab</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <IconBtn icon="compose" label="New message" tone="primary" onClick={() => setNewChatOpen(true)}/>
          </div>
          {/* This field filters conversation TITLES on the client and nothing else. Message text is searched from
              the trailing button (and from the menu above): the only door to cross-conversation message search. */}
          <div className="relative mt-2">
            <span className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-muted-foreground [&_.ico]:size-4"><Icon name="search"/></span>
            <Input className="h-10 rounded-pill border-transparent bg-muted pe-20 ps-10 text-sm shadow-none placeholder:text-placeholder"
              value={query} onChange={e => setQuery(e.target.value)}
              placeholder="Search conversations…" aria-label="Search conversations"
              /* Escape clears before it bubbles. */
              onKeyDown={e => { if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery('') } }}/>
            <span className="absolute end-1 top-1/2 flex -translate-y-1/2 items-center">
              {query && <IconBtn icon="close" label="Clear search" onClick={() => setQuery('')} className="size-8 sm:size-8 [&_.ico]:size-4"/>}
              <IconBtn icon="message" label="Search all messages" onClick={toggleSearchAll}
                aria-pressed={panel === PANELS.SEARCH_ALL} className="size-8 text-muted-foreground sm:size-8 [&_.ico]:size-4"/>
            </span>
          </div>
          <Pills className="mt-3 px-0" label="Conversation folders" items={listTabs} value={view} onChange={onViewChange}/>
        </header>

        {/* New followers ride above the inbox only — a follow is an invitation
            to talk, so the rail answers it with a one-tap DM. */}
        {view === 'inbox' && <NewFollowers onMessage={openDmWithFollower}/>}

        {view === 'requests' ? (
          <RequestsPanel onOpen={(c) => {
            const cid = typeof c === 'string' ? c : c?.id ?? c?.conversationId
            if (cid) navigate(`/chat/${cid}`)
          }}/>
        ) : (
          <ConversationList
            conversations={view === 'archived' ? archived : conversations}
            loading={loading}
            activeId={id || null}
            query={query}
            onOpen={onSelect}
            onDeleted={onRowDeleted}
            hasMore={view === 'archived' ? archivedHasMore : inboxHasMore}
            loadingMore={inboxLoadingMore}
            onLoadMore={view === 'archived' ? loadMoreArchived : loadMoreInbox}
            savedEntry={view === 'inbox' ? { onOpen: openSaved } : null}
            drafts={view === 'inbox' ? draftsByConvo : null}
            emptyHint={view === 'archived'
              ? 'Nothing archived yet.'
              : 'Start a conversation and it will live here.'}
            emptyAction={view === 'inbox'
              ? { label: 'New message', icon: 'compose', onClick: () => setNewChatOpen(true) }
              : null}
          />
        )}
      </aside>

      <section
        className={cn('nb-chat-thread relative min-h-0 min-w-0 flex-col bg-chat-wallpaper sm:flex', threadOpen ? 'flex' : 'hidden')}
        aria-label="Conversation"
        /* Pane-wide dropzone. The transcript is the biggest thing on screen,
           and a file dropped on it used to NAVIGATE THE BROWSER AWAY (only
           the composer strip had handlers). Dropped files ride the same
           `restage` door moderation refusals use, so the composer stages
           them with its own validation/caps and no new API. Depth counter,
           not a boolean: enter/leave fire per child crossed. */
        onDragEnter={(e) => {
          /* No composer (restricted member) = no drop. */
          if (!threadOpen || lockedReason || !e.dataTransfer?.types?.includes?.('Files')) return
          e.preventDefault()
          dropDepthRef.current += 1
          setDropVeil(true)
        }}
        onDragOver={(e) => { if (threadOpen && !lockedReason) e.preventDefault() }}
        onDragLeave={() => {
          dropDepthRef.current = Math.max(0, dropDepthRef.current - 1)
          if (dropDepthRef.current === 0) setDropVeil(false)
        }}
        onDrop={(e) => {
          if (!threadOpen || lockedReason) return
          e.preventDefault()
          dropDepthRef.current = 0
          setDropVeil(false)
          const dropped = Array.from(e.dataTransfer?.files || [])
          if (dropped.length) setRestage(dropped)
        }}
      >
        {dropVeil && threadOpen && (
          <div className="nb pointer-events-none absolute inset-3 z-30 grid place-items-center rounded-card border-2 border-dashed border-primary bg-background/85 text-lg font-semibold text-primary backdrop-blur-sm dark:border-accent-foreground dark:text-accent-foreground" aria-hidden="true">
            <span className="flex items-center gap-2 [&_.ico]:size-6"><Icon name="paperclip"/> Drop to attach</span>
          </div>
        )}
        {!threadOpen ? (
          <EmptyState className="nb m-auto" icon="chat" title="Your conversations"
            text="Pick a conversation to read it, or start a new one."
            action={<Button onClick={() => setNewChatOpen(true)}><Icon name="compose" className="size-4"/>New message</Button>}/>
        ) : loadErr ? (
          <ErrorState
            message={loadErr?.code === 'NOT_A_MEMBER'
              ? 'You are not a member of this conversation.'
              : 'This conversation could not be opened.'}
            onRetry={onBack}
          />
        ) : !convo ? (
          <Loader label="Opening conversation…"/>
        ) : (
          <>
            <ConversationHeader
              convo={convo}
              onBack={onBack}
              onToggleInfo={toggleInfo}
              onToggleSearch={toggleSearch}
              onToggleStarred={toggleStarred}
              onToggleScheduled={toggleScheduled}
              onTogglePrefs={togglePrefs}
              typingLabel={typingLabel}
              typingActivity={typingActivity}
              presenceLabel={presenceLabel}
              infoOpen={infoOpen}
            />
            {/* Connection state, between the identity bar and the transcript —
                the one place a reader is already looking when a thread stops
                behaving. `role="status"` so it is announced once, not on
                every re-render. */}
            {netBanner && (
              <div role="status"
                className={cn('nb flex flex-none items-center justify-center gap-2 px-4 py-1.5 text-footnote font-medium [&_.ico]:size-4',
                  netBanner.cls === 'ok' ? 'bg-success-soft text-success' : netBanner.cls === 'off' ? 'bg-danger-soft text-danger' : 'bg-info-soft text-info')}>
                <Icon name={netBanner.icon}/>
                <span>{netBanner.text}</span>
              </div>
            )}
            {/* Two SIBLING buttons, not a button nested in a div[role=button]:
                the ARIA button role has presentational children, so a nested
                control is pruned from the accessibility tree entirely. */}
            {!!thread.pinned?.length && pinBarOpen && (
              <div className="nb flex flex-none items-center gap-1 border-b border-border bg-background/90 ps-2 pe-1 backdrop-blur sm:ps-4 sm:pe-2">
                <button
                  type="button"
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg py-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => onJump(thread.pinned[0].id, convo.id)}
                >
                  <span className="flex-none border-s-2 border-primary ps-2 text-primary dark:border-accent-foreground dark:text-accent-foreground [&_.ico]:size-4"><Icon name="pin"/></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold text-primary dark:text-accent-foreground">Pinned</span>
                    <span className="block truncate text-sm text-muted-foreground" dir="auto">
                      {thread.pinned[0].body
                        || { IMAGE:'Photo', VIDEO:'Video', VOICE:'Voice message', FILE:'File' }[thread.pinned[0].media?.[0]?.kind]
                        || 'Message'}
                    </span>
                  </span>
                  {thread.pinned.length > 1 && <CountPill n={`+${thread.pinned.length - 1}`} muted/>}
                </button>
                <IconBtn icon="close" label="Hide the pinned bar" onClick={() => setPinBarOpen(false)} className="[&_.ico]:size-4"/>
              </div>
            )}
            {selection !== null && (
              <SelectBar count={selection.size} onClose={exitSelect} onForward={selectForward} onCopy={selectCopy} onDelete={selectDelete}
                canCopy={selectedMsgs.some(m => !m.deleted && (m.body || '').trim())}/>
            )}
            <MessageList
              conversationId={convo.id}
              messages={thread.messages}
              loading={thread.loading}
              loadingOlder={thread.loadingOlder}
              hasMore={thread.hasMore}
              error={thread.error}
              onLoadOlder={thread.loadOlder}
              onReload={thread.reload}
              myId={myId}
              isGroup={!!convo.isGroup}
              canMentionEveryone={!!group.perms.mentionEveryone}
              memberCount={convo.memberCount || 0}
              canModerate={canModerate}
              canPin={canPin}
              pinnedIds={pinnedIds}
              peerDelivered={peerDelivered}
              peerRead={peerRead}
              receiptsOff={receiptsOff}
              unreadFrom={unreadFrom}
              typers={typerViews}
              flashId={pendingJump}
              onReply={(m) => { setEditing(null); setReplyTo(m) }}
              onEdit={(m) => { setReplyTo(null); setEditing(m) }}
              onDelete={onDeleteMessage}
              onForward={(m) => setForwarding(m)}
              selecting={selection !== null}
              selectedIds={selection || undefined}
              onToggleSelect={toggleSelect}
              onSelect={(m) => setSelection(new Set([String(m.id)]))}
              onExitSelect={exitSelect}
              onPin={(m) => (convo.isGroup ? setPinning(m) : thread.pinMessage(m.id ?? m))}
              onUnpin={(m) => thread.unpinMessage(m.id ?? m)}
              onReact={(m, emoji) => thread.toggleReaction(m.id ?? m, emoji)}
              onStar={(m) => thread.toggleStar(m.id ?? m)}
              onSeenBy={(m) => setSeenFor(m)}
              onHydrateReactions={thread.refreshReactions}
              /* "Tap to retry" on a bubble that failed on the wire. If the
                 replay is what finally reaches the moderation gate, the store
                 withdraws the bubble (nothing was ever persisted and a third
                 attempt would refuse the same way) — so the text has to land
                 somewhere, and the composer is the only place left that can
                 hold it while it is rewritten. */
              onRetry={(m) => {
                thread.retry(m).catch(e => takeRefusal(e, { body: m?.body, files: e?.restoreFiles }))
              }}
              onJumpTo={(mid) => onJump(mid, id)}
              onOpenProfile={(uid) => uid && navigate(`/u/${uid}`)}
              onOpenMedia={(items, index) => setViewer({ items, index })}
              onPoll={thread.applyPoll}
            />
            <JumpBar conversationId={convo.id} convo={convo} onJump={(mid) => onJump(mid, id)}/>
            <Composer
              conversationId={convo.id}
              disabled={!!lockedReason}
              lockedReason={lockedReason}
              replyTo={replyTo}
              editing={editing}
              draft={draft}
              onDraftChange={setDraft}
              moderationError={refused}
              onClearModeration={() => setRefused(null)}
              restageFiles={restage}
              onRestaged={() => setRestage(null)}
              /* The promise is RETURNED, not fired and forgotten: the composer
                 awaits it to arm the slow-mode countdown, and a throttle
                 rejection has to reach it to be reconciled with the server's
                 Retry-After. */
              onSendText={({ body }) => {
                const reply = replyTo
                const p = thread.sendText({ body, replyToId: reply?.id ?? null })
                // Sending clears the server-side draft; tell the mirror so it
                // does not write the text back in behind the send.
                draftSent()
                setReplyTo(null); setDraft('')
                return p.then(
                  (v) => { setRefused(null); notifMoment('message'); return v },
                  (e) => { takeRefusal(e, { body, reply }); throw e },
                )
              }}
              onSendFiles={({ files, body, durationMs, waveform, voice, onProgress, signal, viewOnce }) => {
                /* Returned now, so the composer can hold its attachment tray
                   until the server has actually taken the upload — a refused
                   multipart send is rolled back in R2 and the files must go up
                   again from here. */
                const reply = replyTo
                const p = thread.sendFiles({ files, body, durationMs, waveform, voice, onProgress, signal, viewOnce, replyToId: reply?.id ?? null })
                draftSent()
                setReplyTo(null); setDraft('')
                return p.then(
                  (v) => { setRefused(null); return v },
                  (e) => { takeRefusal(e, { body, reply }); throw e },
                )
              }}
              onCommitEdit={async (body) => {
                const target = editing
                if (!target) return
                try {
                  await thread.editMessage(target.id, body)
                  setEditing(null); setDraft(''); setRefused(null)
                } catch (e) {
                  /* The edit box STAYS OPEN on a failure, holding the text that
                     was typed. This used to close unconditionally on the line
                     after an un-awaited call, which was survivable for a
                     network error (the old body is still there to try again
                     from) and not survivable for a moderation block: the server
                     keeps the previous wording and the rejected rewrite exists
                     nowhere but in that box. */
                  takeRefusal(e, { body })
                  throw e            // …and the composer must not empty it either
                }
              }}
              onCancelReply={() => setReplyTo(null)}
              onCancelEdit={() => { setEditing(null); setDraft(''); setRefused(null) }}
              /* Pass the ACTIVITY through — the wrapper used to drop the second
                 argument, so "recording a voice note" / "sending a photo"
                 always degraded to a plain "typing…" for the other side. */
              onTyping={(isTyping, activity) => sendTyping(convo.id, isTyping, activity)}
              onSchedule={onSchedule}
              onOpenScheduled={toggleScheduled}
              onExtras={(kind) => {
                if (kind === 'EVENT') { setEventsFor({ create: true }); return }
                setExtrasKind(kind || 'POLL'); setExtrasOpen(true)
              }}
              allowViewOnce={!convo.isSaved && (convo.myStatus || 'ACTIVE') === 'ACTIVE' && !lockedReason}
              onLocation={() => setLocOpen(true)}
              allowed={attachAllowed(convo.isGroup ? group.perms : null)}
              isGroup={!!convo.isGroup}
              scheduledCount={(thread.scheduled || []).length}
              disappearingSeconds={convo.disappearingSeconds || 0}
              /* Slow mode throttles NON-admins only; the owner and admins are
                 exempt server-side, so an exempt caller is given 0 and never
                 sees a countdown they are not subject to. */
              slowModeSeconds={isStaff ? 0 : (convo.slowModeSeconds || 0)}
            />
          </>
        )}
      </section>

      {infoOpen && convo && (() => {
        const info = (
          <ConversationInfo
            convo={convo}
            myId={myId}
            pinned={thread.pinned}
            onClose={() => setPanel(null)}
            onJumpTo={(mid) => { setPanel(null); onJump(mid, convo.id) }}
            onAddMembers={() => setAddingPeople(true)}
            onOpenEvents={convo.isGroup ? () => setEventsFor({}) : undefined}
            onOpenMedia={(items, index) => setViewer({ items, index })}
            onLeave={onLeaveOrDelete}
          />
        )
        /* Third pane from 1200px; below that the same panel rides in a side sheet over the thread. */
        return wide ? info : (
          <Sheet open onOpenChange={(o) => { if (!o) setPanel(null) }}>
            <SheetContent side="right" showCloseButton={false} className="nb-chat w-full gap-0 p-0 sm:max-w-sm">
              <SheetTitle className="sr-only">Conversation details</SheetTitle>
              <SheetDescription className="sr-only">Members, media and settings of this conversation.</SheetDescription>
              {info}
            </SheetContent>
          </Sheet>
        )
      })()}

      {(panel === PANELS.SEARCH || panel === PANELS.SEARCH_ALL) && (
        <ChatSearchPanel
          /* The entry point IS the opening scope, and the panel only SEEDS
             its scope from the prop. Both branches render the same component
             in the same slot, so without a key React would keep the mounted
             element and the seed would be ignored — walking from the header
             button to the rail button would leave you on "This chat". */
          key={panel}
          /* Still passed for SEARCH_ALL: with a thread open behind the panel
             the "This chat" tab stays meaningful, and with none open the
             panel's own `canScopeLocal` branch drops the tabs entirely. */
          convo={convo}
          initialScope={panel === PANELS.SEARCH_ALL ? 'global' : 'local'}
          /* Hand over whatever is in the rail filter. That field matches
             titles only, so the moment it comes up short is exactly when the
             same words want running against message bodies. */
          initialQuery={panel === PANELS.SEARCH_ALL ? query : ''}
          onClose={() => setPanel(null)}
          onJump={onJump}
        />
      )}

      {panel === PANELS.STARRED && (
        <StarredPanel
          onClose={() => setPanel(null)}
          onJump={(mid, cid) => { setPanel(null); onJump(mid, cid) }}
        />
      )}

      {panel === PANELS.SCHEDULED && (
        <ScheduledPanel
          rows={thread.scheduled || []}
          onClose={() => setPanel(null)}
          onCancel={(sid) => thread.cancelScheduled(sid)}
        />
      )}

      {panel === PANELS.SCHEDULED_ALL && (
        <ScheduledPanel
          title="Scheduled — all chats"
          rows={allScheduled}
          convoTitle={(row) => getConvo(row.conversationId)?.displayTitle || ''}
          onOpenConversation={(cid) => { setPanel(null); navigate(`/chat/${cid}`) }}
          onClose={() => setPanel(null)}
          onCancel={cancelAnyScheduled}
          onEdit={editAnyScheduled}
        />
      )}

      {eventsFor && convo?.isGroup && (
        <EventsPanel
          conversationId={convo.id}
          focusEventId={eventsFor.eventId || null}
          startCreating={!!eventsFor.create}
          onClose={() => setEventsFor(null)}
        />
      )}

      {panel === PANELS.PREFS && <ChatPrefsPanel onClose={() => setPanel(null)}/>}

      {extrasOpen && convo && (
        <PostComposer
          conversationId={convo.id}
          replyToId={replyTo?.id ?? null}
          initialKind={extrasKind}
          onClose={() => setExtrasOpen(false)}
          /* The send already happened inside the modal, so the thread is
             brought level by the same `message.new` echo every other send
             uses — there is no optimistic bubble to reconcile. */
          onSent={() => { setReplyTo(null); setExtrasOpen(false) }}
        />
      )}

      {locOpen && convo && (
        <LocationSheet
          conversation={convo}
          replyToId={replyTo?.id ?? null}
          onClose={() => setLocOpen(false)}
          onSent={() => setReplyTo(null)}
        />
      )}

      {pinning && (
        <PinDialog
          onClose={() => setPinning(null)}
          onPick={(hours) => { const m = pinning; setPinning(null); thread.pinMessage(m.id ?? m, hours) }}
        />
      )}

      {seenFor && (
        <SeenBySheet
          msg={seenFor}
          onClose={() => setSeenFor(null)}
          onOpenProfile={(uid) => { setSeenFor(null); if (uid) navigate(`/u/${uid}`) }}
        />
      )}

      {newChatOpen && (
        <NewChatModal onClose={() => setNewChatOpen(false)} onCreated={onCreated}/>
      )}

      {addingPeople && convo?.isGroup && (
        <NewChatModal
          mode="add"
          conversation={convo}
          onClose={() => setAddingPeople(false)}
          onCreated={() => setAddingPeople(false)}
        />
      )}

      {viewer && (
        <MediaLightbox
          items={viewer.items}
          index={viewer.index}
          onClose={() => setViewer(null)}
        />
      )}

      {forwarding && (
        <ForwardPicker
          msg={forwarding}
          onClose={() => setForwarding(null)}
          onPick={async (targetIds) => {
            const ids = forwarding.ids || [forwarding.id]            // select mode may forward several messages, oldest first
            setForwarding(null)
            try {
              for (const id of ids) {
                if (targetIds.length === 1) await thread.forwardMessage(id, targetIds[0])
                else {
                  /* One refusal never stops the others — report each failure by chat name. */
                  const rows = await api.chatGroups.forwardMany(id, targetIds, api.chat.newNonce())
                  const bad = rows.filter(r => !r.ok)
                  if (!bad.length) showToast(`Forwarded to ${rows.length} chats`)
                  else showToast(`Forwarded to ${rows.length - bad.length} of ${rows.length} chats — ${bad.length} could not be sent`, 'err')
                }
              }
              if (forwarding.ids) setSelection(null)
            }
            catch (e) {
              /* The store rethrows moderation refusals precisely so the surface
                 can say them (useThread drops pending + throws). There is no
                 composer here to pin an inline alert to — the picker is already
                 gone — so the toast carries the server's own sentence
                 (chatError defers to moderationText first). */
              showToast(chatError(e, 'Could not forward'), 'err')
            }
          }}
        />
      )}
    </div>
  )
}

export default ChatPage
