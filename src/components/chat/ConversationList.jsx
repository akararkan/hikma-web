/* =========================================================
   ConversationList — the inbox rail.
   ---------------------------------------------------------
   One row per conversation: identity, the live preview line,
   the relative time, the unread badge and a hover menu of the
   per-conversation toggles (pin · mute · archive · delete).

   Details that matter:
   - The preview line is a THREE-way priority: someone typing >
     the last message > "No messages yet". Typing wins because it
     is the only one that is happening right now.
   - Pinned conversations are hoisted into their own labelled
     group. The backend already sorts pinned-first, but the rail
     re-groups so the boundary is visible rather than implied.
   - Presence is requested in one batch for every DM peer on
     screen (ChatContext coalesces the ids into a single GET).
   - Rows are <div role="button"> rather than <button> because a
     button cannot legally contain the row's own menu button.
   ========================================================= */
import React from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { EmptyState } from '../nibras/kit.jsx'
import { Icon, Verify } from '../ui.jsx'
import { uiConfirm } from '../Dialog.jsx'
import { useChat } from '../../context/ChatContext.jsx'
import { ChatAvatar, CountPill } from './chatUi.jsx'
import { clearIntentOf, deleteIntentOf } from './conversationActions.js'
import { typingSentence, dominantActivity, activityIcon } from './activity.js'
import { mentionBadge, withSavedFirst } from '../../lib/chatExtras.js'

/* The text ChatContext writes on the row when the newest message is deleted: the latest message is ALWAYS shown,
   so a deleted one keeps its line, drawn as a quiet italic note. */
const DELETED_PREVIEW = 'Message deleted'

/** ISO → "14:07" today, "Yesterday", "Mon", or "12 Mar". */
function stampOf(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  }
  const y = new Date(now)
  y.setDate(y.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return 'Yesterday'
  if (now - d < 7 * 86400000) return d.toLocaleDateString(undefined, { weekday: 'short' })
  const sameYear = d.getFullYear() === now.getFullYear()
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: '2-digit' }) })
}

const LIST_CLS = 'chat-list nb-chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3'
const GROUP_LABEL_CLS = 'px-3 pb-1 pt-3 text-xs font-semibold text-muted-foreground'
const ROW_CLS = 'cv-row flex min-h-[4.5rem] w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-start outline-none transition-colors hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset'

function SkeletonRows() {
  return (
    /* role=status + the sr-only line: without them the loading rail was a
       silent empty region to a screen reader — six bare divs say nothing. */
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading conversations…</span>
      {[0, 1, 2, 3, 4, 5].map(i => (
        <div className="flex h-[4.5rem] items-center gap-3 px-3" key={i}>
          <Skeleton className="size-12 flex-none rounded-full"/>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-3.5 w-2/5"/>
            <Skeleton className="h-3 w-4/5"/>
          </div>
        </div>
      ))}
    </div>
  )
}

function ConversationRow({ convo, active, typers, onOpen, onDeleted, draft = null }) {
  const {
    presenceOf, setPinned, setMuted, setArchived, deleteConvo, clearConvo, markUnread,
    enrichAuthor, userOf, watchUsers,
  } = useChat()
  // `peer` from the wire has no avatar — merge the directory card over it.
  const peer = (convo.isGroup || convo.isSaved) ? null : enrichAuthor(convo.peer, convo.peer?.id)
  const online = !convo.isGroup && !convo.isSaved && peer?.id && presenceOf(peer.id)?.status === 'online'
  // Server-backed unread mention count (survives reloads; a "mentions only" mute still shows it).
  const mentions = convo.unreadMentionCount || 0
  const unread = convo.unreadCount || 0
  const showBadge = unread > 0
  const showDot = !showBadge && convo.hasUnread

  /* Live preview: someone typing/recording/sending beats the last message —
     it is the only thing happening right now. Group typers are named through
     the user directory (resolves a beat later; 'Someone' until then). */
  const isTyping = !!(typers || []).length
  React.useEffect(() => {
    if (convo.isGroup && typers?.length) watchUsers(typers.map(t => t.userId))
  }, [convo.isGroup, typers, watchUsers])
  const typingLabel = isTyping
    ? typingSentence(typers, {
        isGroup: convo.isGroup,
        names: convo.isGroup ? typers.map(t => userOf(t.userId)?.full?.split(' ')[0] || null) : [],
      })
    : null
  const typingIcon = isTyping ? activityIcon(dominantActivity(typers)) : null

  /* A draft (this device's or another's — GET /chat/drafts) beats the last message on rows you are NOT reading. */
  const draftText = !active && !typingLabel && draft?.body?.trim() ? draft.body.trim() : null
  const preview = typingLabel
    || (draftText ? `Draft: ${draftText}` : null)
    || convo.lastMessagePreview
    || (convo.lastMessageId ? 'Message' : 'No messages yet')

  const deleteIntent = deleteIntentOf(convo)
  const clearIntent = clearIntentOf(convo)
  const items = [
    /* "Mark as unread" is deliberately hidden while there ARE unread messages:
       the flag only exists to raise a dot on a thread you have already read,
       and the server clears it on your next read anyway. Offering it on an
       already-unread row would look like a no-op. */
    ...(unread === 0 && !convo.markedUnread && convo.lastMessageId
      ? [{ key: 'unread', label: 'Mark as unread', icon: 'dot', run: () => markUnread(convo.id) }]
      : []),
    convo.pinned
      ? { key: 'unpin', label: 'Unpin', icon: 'pinoff', run: () => setPinned(convo.id, false) }
      : { key: 'pin', label: 'Pin', icon: 'pin', run: () => setPinned(convo.id, true) },
    convo.muted
      ? { key: 'unmute', label: 'Unmute', icon: 'bell', run: () => setMuted(convo.id, null) }
      : {
          key: 'mute',
          label: 'Mute',
          icon: 'bell_off',
          run: () => setMuted(convo.id, new Date(Date.now() + 365 * 86400000).toISOString()),
        },
    convo.archived
      ? { key: 'unarchive', label: 'Unarchive', icon: 'unarchive', run: () => setArchived(convo.id, false) }
      : { key: 'archive', label: 'Archive', icon: 'archive', run: () => setArchived(convo.id, true) },
    /* Clear before delete — the less destructive verb first. The context wipes
       the rail row, the badge and any open thread (synthetic CLEARED frame),
       and rolls all of it back itself if the write fails. */
    ...(clearIntent.allowed
      ? [{
          key: 'clear',
          label: clearIntent.label,
          icon: 'eraser',
          danger: true,
          run: async () => {
            const ok = await uiConfirm({
              title: clearIntent.title,
              message: clearIntent.message,
              danger: true,
              confirmLabel: clearIntent.confirmLabel,
            })
            if (ok) clearConvo(convo.id)
          },
        }]
      : []),
    /* NOT "Hide group": for a group OWNER this endpoint deletes the group for
       every member. The label and the confirmation both come from the shared
       intent so no surface can quietly under-sell it. */
    {
      key: 'delete',
      label: deleteIntent.label,
      icon: 'trash',
      danger: true,
      run: async () => {
        const ok = await uiConfirm({
          title: deleteIntent.title,
          message: deleteIntent.message,
          danger: true,
          confirmLabel: deleteIntent.confirmLabel,
        })
        if (!ok) return
        deleteConvo(convo.id)     // optimistic; the context rolls back + toasts on failure
        /* Deleting the row someone is READING leaves ChatPage rendering a dead
           transcript from its stale hydration DTO — tell the page so it can
           walk back to the rail. Fired optimistically, with the remove. */
        onDeleted?.(convo.id)
      },
    },
  ]

  const deleted = !typingLabel && !draftText && convo.lastMessagePreview === DELETED_PREVIEW
  const isUnread = showBadge || showDot

  return (
    <div className="group/row relative">
      <div
        role="button"
        tabIndex={0}
        data-nb-row=""
        className={cn(ROW_CLS, 'pe-12', active && 'bg-accent hover:bg-accent')}
        onClick={() => onOpen(convo.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(convo.id) }
          /* Arrow roving between rows. Every row AND its ⋯ button are tab
             stops, so a 50-conversation rail was ~100 Tab presses end to end.
             Arrows walk rows directly; Tab still reaches the per-row menu. */
          else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
            const list = e.currentTarget.closest('.chat-list')
            if (!list) return
            e.preventDefault()
            const rows = [...list.querySelectorAll('.cv-row')]
            const i = rows.indexOf(e.currentTarget)
            const next = e.key === 'ArrowDown' ? Math.min(i + 1, rows.length - 1)
              : e.key === 'ArrowUp' ? Math.max(i - 1, 0)
              : e.key === 'Home' ? 0 : rows.length - 1
            rows[next]?.focus()
          }
        }}
        aria-current={active ? 'true' : undefined}
      >
        {/* Presence renders only WHEN online; the sr-only twin inside ChatAvatar gives the signal to screen readers. */}
        <ChatAvatar convo={convo} peer={peer} size={48} online={!convo.isGroup && !!online}/>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className={cn('min-w-0 truncate text-base text-foreground', isUnread ? 'font-bold' : 'font-semibold')} dir="auto">{convo.displayTitle}</span>
            {/* This is where assistive tech learns what kind of room the row opens. */}
            {convo.isGroup && <span className="sr-only">(group)</span>}
            {!convo.isGroup && peer?.verified && <Verify/>}
            {/* <Icon> takes only {name,className,style} — the sr-only text is the accessible name of these flags. */}
            {convo.muted && <><span className="flex-none text-muted-foreground [&_.ico]:size-3.5"><Icon name="bell_off"/></span><span className="sr-only">Muted</span></>}
            {convo.pinned && <><span className="flex-none text-muted-foreground [&_.ico]:size-3.5"><Icon name="pin"/></span><span className="sr-only">Pinned</span></>}
            <span className={cn('ms-auto flex-none ps-2 text-xs tabular-nums', isUnread && !convo.muted ? 'font-semibold text-primary dark:text-accent-foreground' : 'text-muted-foreground')}>{stampOf(convo.lastMessageAt)}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-2">
            <span dir="auto"
              className={cn('flex min-w-0 flex-1 items-center gap-1 text-sm',
                isTyping || draftText ? 'text-primary dark:text-accent-foreground' : isUnread ? 'font-medium text-foreground' : 'text-muted-foreground',
                (isTyping || deleted) && 'italic')}>
              {typingIcon && <span className="flex-none [&_.ico]:size-3.5"><Icon name={typingIcon}/></span>}
              {deleted && <span className="flex-none [&_.ico]:size-3.5"><Icon name="block"/></span>}
              <span className="min-w-0 truncate">{preview}</span>
              {isTyping && <span className="ch-ell" aria-hidden="true"/>}
            </span>
            {mentions > 0 && (
              <span className="grid h-5 min-w-5 flex-none place-items-center rounded-full bg-primary px-1 text-micro font-bold leading-none text-primary-foreground">
                <span aria-hidden="true">{mentionBadge(mentions)}</span>
                <span className="sr-only">{mentions} unread mention{mentions === 1 ? '' : 's'}</span>
              </span>
            )}
            {showBadge && (
              /* keyed on the count: a changed number REMOUNTS the pill, so it visibly "beats" as new messages land */
              <CountPill key={unread} muted={!!convo.muted} className="animate-in zoom-in-75 duration-200"
                n={<><span aria-hidden="true">{unread > 99 ? '99+' : unread}</span><span className="sr-only">{unread} unread message{unread === 1 ? '' : 's'}</span></>}/>
            )}
            {/* Large groups skip the exact counter server-side and send only `hasUnread`, so this case gets a plain dot. */}
            {showDot && <span className={cn('size-2.5 flex-none rounded-full', convo.muted ? 'bg-muted-foreground' : 'bg-primary')} aria-hidden="true"/>}
            {showDot && <span className="sr-only">Unread messages</span>}
          </div>
        </div>
      </div>

      {/* The row menu: every action the old popover had, as a shadcn menu (focus returns to the trigger on close). */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`Actions for ${convo.displayTitle}`}
            className="absolute end-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-background text-foreground opacity-0 shadow-sm outline-none transition-opacity hover:bg-accent focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring group-hover/row:opacity-100 aria-expanded:opacity-100 pointer-coarse:bg-transparent pointer-coarse:opacity-100 pointer-coarse:shadow-none [&_.ico]:size-5">
            <Icon name="more"/>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56" aria-label="Conversation actions">
          {items.map(it => (
            <DropdownMenuItem key={it.key} variant={it.danger ? 'destructive' : 'default'} onSelect={() => it.run()}>
              <Icon name={it.icon} className="size-4"/>
              <span>{it.label}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export function ConversationList({
  conversations, loading, activeId, query, onOpen, onDeleted, emptyHint, emptyAction,
  hasMore, loadingMore, onLoadMore,
  /* "Saved messages" (backend §15.4): pinned first when it exists; until it does, a static entry whose `onOpen`
     creates it (GET /chat/saved creates on first call — so nothing is created just by visiting the inbox). */
  savedEntry = null,
  /* Map convId → { body } from lib/chatExtras.mergeDrafts. */
  drafts = null,
}) {
  const { typingIn, watchPresence, watchUsers } = useChat()
  const sentinelRef = React.useRef(null)
  const scrollRef = React.useRef(null)

  /* Relative stamps go stale in a rail left open: "14:07" should read
     "Yesterday" after midnight, and "Yesterday" quietly becomes a lie a day
     later. stampOf runs at render only, so tick once a minute — cheap
     against a list this size, honest forever. */
  const [, bumpClock] = React.useReducer(x => x + 1, 0)
  React.useEffect(() => {
    const iv = setInterval(bumpClock, 60000)
    return () => clearInterval(iv)
  }, [])

  /* Page the rail as it scrolls. Without this the inbox was permanently
     capped at the first page and older conversations were unreachable.
     Suspended while a filter is active — filtering is client-side over what
     is already loaded, so paging under it would fight the user's query. */
  React.useEffect(() => {
    const el = sentinelRef.current
    const root = scrollRef.current
    if (!el || !root || !hasMore || query) return undefined
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && !loadingMore) onLoadMore?.()
    }, { root, rootMargin: '260px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, loadingMore, onLoadMore, query, conversations.length])

  // One batched presence request AND one batched avatar resolve for every DM
  // peer currently listed — both coalesce inside the context.
  const peerIds = React.useMemo(
    () => conversations.filter(c => !c.isGroup && c.peer?.id).map(c => c.peer.id),
    [conversations],
  )
  React.useEffect(() => { if (peerIds.length) watchPresence(peerIds) }, [peerIds, watchPresence])
  React.useEffect(() => { if (peerIds.length) watchUsers(peerIds) }, [peerIds, watchUsers])

  const filtered = React.useMemo(() => {
    const q = (query || '').trim().toLowerCase()
    if (!q) return conversations
    return conversations.filter(c =>
      (c.displayTitle || '').toLowerCase().includes(q)
      || (c.peer?.handle || '').toLowerCase().includes(q)
      || (c.lastMessagePreview || '').toLowerCase().includes(q))
  }, [conversations, query])

  const savedConvo = filtered.find(c => c.isSaved) || null
  const pinned = withSavedFirst(filtered.filter(c => c.pinned && !c.isSaved), savedConvo)
  const rest = filtered.filter(c => !c.pinned && !c.isSaved)
  const showSavedEntry = !!savedEntry && !savedConvo && !conversations.some(c => c.isSaved)
    && (!query || 'saved messages'.includes(query.trim().toLowerCase()))

  if (loading && !conversations.length) return <div className={LIST_CLS}><SkeletonRows/></div>

  if (!filtered.length) {
    return (
      <div className={LIST_CLS}>
        <EmptyState
          icon="chat"
          title={query ? 'No matches' : 'No conversations yet'}
          text={query ? 'Try a different name or word.' : (emptyHint || 'Start a chat to see it here.')}
          action={!query && emptyAction ? (
            <Button onClick={emptyAction.onClick}><Icon name={emptyAction.icon} className="size-4"/>{emptyAction.label}</Button>
          ) : null}
        />
      </div>
    )
  }

  const renderRow = (c) => (
    <ConversationRow
      key={c.id}
      convo={c}
      active={c.id === activeId}
      typers={typingIn(c.id)}
      onOpen={onOpen}
      onDeleted={onDeleted}
      draft={drafts?.get(String(c.id)) || null}
    />
  )

  const savedRow = showSavedEntry && (
    <button type="button" className={ROW_CLS} onClick={savedEntry.onOpen}>
      <ChatAvatar convo={{ isSaved: true }} size={48}/>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-base font-semibold text-foreground">Saved messages</span>
        <span className="mt-0.5 block truncate text-sm text-muted-foreground">Notes and files only you can see</span>
      </span>
    </button>
  )

  return (
    <div className={LIST_CLS} ref={scrollRef}>
      {savedRow}
      {!!pinned.length && (
        <>
          <div className={GROUP_LABEL_CLS}>Pinned</div>
          {pinned.map(renderRow)}
          {!!rest.length && <div className={GROUP_LABEL_CLS}>All conversations</div>}
        </>
      )}
      {rest.map(renderRow)}

      {hasMore && !query && (
        <div ref={sentinelRef} className="flex justify-center py-3">
          {loadingMore
            ? <span className="text-sm text-muted-foreground">Loading more…</span>
            : <Button variant="secondary" size="sm" onClick={() => onLoadMore?.()}>Load more conversations</Button>}
        </div>
      )}
    </div>
  )
}

export default ConversationList
