/* =========================================================
   MessageList — the scrolling thread.
   ---------------------------------------------------------
   Owns four bits of choreography that a plain list can't do:

   1. STICK TO BOTTOM. New messages scroll into view only when
      the reader is already at the bottom (or sent it themselves).
      Otherwise they stack silently and the jump pill counts them,
      so reading history is never yanked away mid-sentence.
   2. ANCHOR ON PREPEND. Loading older messages inserts content
      ABOVE the viewport, which would shove everything down. We
      capture scrollHeight before the paint and restore the delta
      in useLayoutEffect — the view stays visually frozen.
   3. RUN GROUPING. Consecutive messages from one sender within
      5 minutes render as a run: one avatar, one name, and the
      tail only on the last bubble.
   4. DAY + UNREAD RULES. Date separators are derived from the
      message stream; the unread rule is pinned to the marker the
      thread had when it was OPENED (a live-moving rule would
      jump around as receipts land).
   ========================================================= */
import React from 'react'
import { Icon, Avatar } from '../ui.jsx'
import { MessageBubble } from './MessageBubble.jsx'
import { typingSentence, dominantActivity, activityIcon } from './activity.js'

import { gtId } from '../../api/ids.js'
import { layoutMessages, localDayKey, GROUP_GAP_MS } from '../../lib/chat/layoutMessages.js'
import { dayPillLabel } from '../../lib/chat/dates.js'
import { useNscText } from '../../lib/nscStrings.js'

/** How close to the bottom still counts as "reading the newest". */
const BOTTOM_SLACK = 90

export function MessageList({
  conversationId,
  messages,
  loading,
  loadingOlder,
  hasMore,
  error,
  onLoadOlder,
  onReload,            // whole-thread reload for the load-error state (NOT the failed-message onRetry)
  myId,
  isGroup,
  canModerate,
  canPin,
  pinnedIds,
  peerDelivered,
  peerRead,
  receiptsOff,         // read receipts are off on one side — the ladder can't advance
  unreadFrom,          // first unread message id when the thread was opened
  typers,              // [{ userId, activity, name, avatar, initials, avc }]
  flashId,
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
  onReachedBottom,
  onPoll,
  selecting = false,    // select mode (spec §18.5)
  selectedIds,          // Set of message ids
  onToggleSelect,
  onSelect,             // 'Select' in a message's actions: enter select mode with that message
  onExitSelect,
}) {
  const { t: nt, lang: nlang, digits } = useNscText()
  const scrollRef = React.useRef(null)
  const topRef = React.useRef(null)
  const bottomRef = React.useRef(null)

  const atBottomRef = React.useRef(true)
  const prevHeightRef = React.useRef(0)
  const prevCountRef = React.useRef(0)
  const prevLastIdRef = React.useRef(null)
  const prependingRef = React.useRef(false)
  const flashedRef = React.useRef(null)      // which flashId has already been scrolled to

  const [showJump, setShowJump] = React.useState(false)
  const [newCount, setNewCount] = React.useState(0)
  const [floatDay, setFloatDay] = React.useState('')          // the floating date pill while scrolling (spec §16.2)
  const floatTimer = React.useRef(0)
  const rafRef = React.useRef(0)
  const byId = React.useMemo(() => new Map(messages.map(m => [String(m.id), m])), [messages])
  // Suppresses the per-bubble rise animation while a whole page lands at once
  // (initial paint, or a "load earlier" prepend) — 50 bubbles cascading in is
  // the exact jank the animation exists to avoid.
  const [bulk, setBulk] = React.useState(true)
  const bulkTimerRef = React.useRef(null)
  const quietBulk = React.useCallback(() => {
    setBulk(true)
    clearTimeout(bulkTimerRef.current)
    bulkTimerRef.current = setTimeout(() => setBulk(false), 260)
  }, [])
  React.useEffect(() => () => clearTimeout(bulkTimerRef.current), [])

  /* The jump pill is per-conversation state. Nothing else clears it on a
     switch, so a "New 3" pill from the previous chat could persist over a
     short new thread that has no scrollback at all. */
  React.useEffect(() => {
    setShowJump(false)
    setNewCount(0)
    atBottomRef.current = true
    flashedRef.current = null
  }, [conversationId])

  /* The CSS reduced-motion blankets only reach CSS scroll-behavior — a JS
     `behavior:'smooth'` sails right past them. Every programmatic scroll asks
     this instead of hardcoding 'smooth'. */
  const smoothBehavior = React.useCallback(() => (
    typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'auto' : 'smooth'
  ), [])

  const scrollToBottom = React.useCallback((smooth) => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? smoothBehavior() : 'auto' })
    atBottomRef.current = true
    setShowJump(false)
    setNewCount(0)
  }, [smoothBehavior])

  /* ----- track how far from the bottom we are ----- */
  const onScroll = React.useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    cancelAnimationFrame(rafRef.current)
    rafRef.current = requestAnimationFrame(() => {
      const top = el.getBoundingClientRect().top + 4
      for (const row of el.querySelectorAll('[data-mid]')) {
        if (row.getBoundingClientRect().bottom >= top) {
          const m = byId.get(row.getAttribute('data-mid'))
          const label = m ? dayPillLabel(Date.parse(m.createdAt), { lang: nlang, digits }) : ''
          if (label) { setFloatDay(label); clearTimeout(floatTimer.current); floatTimer.current = setTimeout(() => setFloatDay(''), 1300) }
          break
        }
      }
    })
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    const wasBottom = atBottomRef.current
    atBottomRef.current = distance <= BOTTOM_SLACK
    if (atBottomRef.current) {
      setShowJump(false)
      setNewCount(0)
      if (!wasBottom) onReachedBottom?.()
    } else if (distance > BOTTOM_SLACK * 3) {
      setShowJump(true)
    }
  }, [onReachedBottom, byId, nlang, digits])
  React.useEffect(() => () => { clearTimeout(floatTimer.current); cancelAnimationFrame(rafRef.current) }, [])

  /* ----- prepend anchoring: freeze the view while older pages land ----- */
  React.useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const count = messages.length
    const lastId = count ? messages[count - 1].id : null
    const grewAtTop = prependingRef.current

    if (grewAtTop) {
      // restore the exact visual position (content was inserted above)
      el.scrollTop += el.scrollHeight - prevHeightRef.current
      prependingRef.current = false
    } else if (lastId !== prevLastIdRef.current && count > prevCountRef.current) {
      const added = messages[count - 1]
      const mine = String(added?.senderId) === String(myId)
      if (atBottomRef.current || mine) {
        el.scrollTo({ top: el.scrollHeight, behavior: prevCountRef.current ? smoothBehavior() : 'auto' })
        atBottomRef.current = true
      } else {
        setNewCount(n => n + (count - prevCountRef.current))
        setShowJump(true)
      }
    }

    prevHeightRef.current = el.scrollHeight
    prevCountRef.current = count
    prevLastIdRef.current = lastId
  }, [messages, myId, smoothBehavior])

  /* ----- first paint of a conversation lands at the bottom ----- */
  React.useEffect(() => {
    if (loading) return
    const el = scrollRef.current
    if (!el) return
    // rAF so images/media that just mounted have laid out
    const id = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight
      prevHeightRef.current = el.scrollHeight
      atBottomRef.current = true
      quietBulk()                       // first page lands silently, then live bubbles animate
    })
    return () => cancelAnimationFrame(id)
  }, [loading, quietBulk])

  /* ----- infinite scroll upward ----- */
  React.useEffect(() => {
    const sentinel = topRef.current
    const root = scrollRef.current
    if (!sentinel || !root || !hasMore) return undefined
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && !loadingOlder) {
        const el = scrollRef.current
        if (el) prevHeightRef.current = el.scrollHeight
        prependingRef.current = true
        quietBulk()
        onLoadOlder?.()
      }
    }, { root, rootMargin: '160px 0px 0px 0px', threshold: 0 })
    io.observe(sentinel)
    return () => io.disconnect()
  }, [hasMore, loadingOlder, onLoadOlder, quietBulk])

  /* ----- scroll a flashed (jumped-to) message into view -----
     Keyed on the flash id ALONE, not on `messages`. Depending on the message
     array re-ran this on every arriving message and yanked the viewport back
     to the flashed bubble — a scroll hijack that made the thread unusable
     while someone was typing to you. The ref makes each id scroll exactly
     once; `attempts` covers the case where the row hasn't rendered yet
     because jumpTo is still paging history in. */
  React.useEffect(() => {
    // Clearing the marker when the id goes null is what lets the SAME message
    // be jumped to twice (ChatPage sets pendingJump null, then back to the id).
    // Without it the second jump short-circuits here and never scrolls.
    if (!flashId) { flashedRef.current = null; return undefined }
    if (flashedRef.current === flashId) return undefined
    let attempts = 0
    let raf = 0
    const tryScroll = () => {
      const el = scrollRef.current?.querySelector(`[data-mid="${flashId}"]`)
      if (el) {
        flashedRef.current = flashId
        el.scrollIntoView({ block: 'center', behavior: smoothBehavior() })
        return
      }
      if (++attempts < 40) raf = requestAnimationFrame(tryScroll)   // ~⅔s of retries
    }
    raf = requestAnimationFrame(tryScroll)
    return () => cancelAnimationFrame(raf)
  }, [flashId, smoothBehavior])

  /* ----- the typing indicator mounts BELOW the last message -----
     If the reader is at the bottom, grow the scroll with it; otherwise it
     would sit half-clipped under the fold and the "…is typing" moment — the
     most alive thing in the thread — would be invisible. Keyed on a VALUE
     signature: the parent rebuilds the `typers` array every render, and a
     reference dep would re-fire this on unrelated renders. */
  const typersKey = (typers || []).map(t => `${t.userId}:${t.activity}`).join(',')
  React.useEffect(() => {
    if (!typersKey) return
    const el = scrollRef.current
    if (el && atBottomRef.current) el.scrollTop = el.scrollHeight
  }, [typersKey])

  /* ----- build the render plan (separators + grouping) — the grouping is the PURE shared function (spec §16.1), the same
     logic the mobile app runs; this block only adds the unread rule, which is pinned to the marker the thread had when it
     was OPENED (a live-moving rule would jump around as receipts land). ----- */
  const rows = React.useMemo(() => {
    const input = messages.map(m => ({
      id: String(m.id), senderId: String(m.senderId), createdAt: m.createdAt ? Date.parse(m.createdAt) || 0 : 0, kind: m.isSystem ? 'system' : 'user',
    }))
    const laid = layoutMessages(input, { meId: String(myId), isGroup: !!isGroup, groupGapMs: GROUP_GAP_MS, dayKey: localDayKey })
    const firstUnread = unreadFrom ? messages.findIndex(m => gtId(m.id, unreadFrom) && String(m.senderId) !== String(myId)) : -1
    const unreadCount = firstUnread < 0 ? 0 : messages.slice(firstUnread).filter(m => String(m.senderId) !== String(myId) && !m.isSystem).length
    const out = []
    laid.forEach((l, i) => {
      const m = messages[i]
      if (l.showDateSeparator && l.message.createdAt) out.push({ kind: 'day', key: `d-${localDayKey(l.message.createdAt)}`, label: dayPillLabel(l.message.createdAt, { lang: nlang, digits }) })
      if (i === firstUnread) out.push({ kind: 'unread', key: `u-${m.id}`, count: unreadCount })
      out.push({
        kind: 'msg', key: `m-${m.id}`, msg: m,
        position: l.position,
        runStart: l.position === 'first' || l.position === 'single',
        runEnd: l.position === 'last' || l.position === 'single',
        showAvatar: l.showAvatar,        // group chats only: on the LAST received message of a stack (spec §16.1); 1-to-1 chats show none
        showSender: l.showSenderName,    // group chats only: on the FIRST received message of a stack, in the member colour
        showTime: l.showTime,
      })
    })
    return out
  }, [messages, unreadFrom, myId, isGroup, nlang, digits])

  const pinnedSet = React.useMemo(() => new Set(pinnedIds || []), [pinnedIds])

  /* What the live region announces: only the newest message from someone
     ELSE, and only once it is real (a pending optimistic bubble is my own). */
  const liveSay = React.useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i]
      if (m.isSystem || m.deleted) continue
      if (String(m.senderId) === String(myId)) return ''
      const who = m.sender?.full || m.sender?.handle || 'Someone'
      const what = m.body
        || { IMAGE: 'a photo', VIDEO: 'a video', VOICE: 'a voice message', FILE: 'a file' }[m.media?.[0]?.kind]
        || 'a message'
      return `${who}: ${what}`
    }
    return ''
  }, [messages, myId])

  /* ----- keyboard (spec §24.1): ↑ ↓ move between messages, Home / End jump, Esc leaves select mode ----- */
  const onListKey = React.useCallback((e) => {
    if (e.key === 'Escape' && selecting) { e.preventDefault(); onExitSelect?.(); return }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
    if (e.target.closest('input,textarea,[contenteditable],[role=menu],[role=slider]')) return
    const root = scrollRef.current
    const rowsEls = [...root.querySelectorAll('.ch-row[data-mid]')]
    if (!rowsEls.length) return
    const cur = rowsEls.findIndex(r => r === e.target || r.contains(e.target))
    let next
    if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = rowsEls.length - 1
    else if (cur < 0) next = e.key === 'ArrowUp' ? rowsEls.length - 1 : 0
    else next = Math.max(0, Math.min(rowsEls.length - 1, cur + (e.key === 'ArrowUp' ? -1 : 1)))
    e.preventDefault()
    rowsEls[next].focus({ preventScroll: true })
    rowsEls[next].scrollIntoView({ block: 'nearest' })
  }, [selecting, onExitSelect])

  if (loading) {
    return (
      <div className="ch-scrollwrap">
        {/* Skeleton bubbles, not a caption card: the shape of what's coming,
            announced to assistive tech (the rail's skeleton got the same
            treatment; the thread used to flash an empty-looking pane). */}
        <div className="ch-scroll" role="status" aria-live="polite">
          <span className="sr-only">{nt('ch.loading')}</span>
          <div className="ch-skel-thread" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5].map(i => (
              <div className={'ch-skel-row' + (i % 3 === 2 ? ' mine' : '')} key={i}>
                <div className="ch-skel-bubble"/>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="ch-scrollwrap">
    <div
      className={'ch-scroll' + (bulk ? ' no-anim' : '')}
      ref={scrollRef}
      onScroll={onScroll}
      /* Focusable so a keyboard user can scroll the history with arrows/PgUp
         without tabbing into a bubble first; the label names the region. The
         ring only shows for keyboard focus (:focus-visible, global rule). */
      tabIndex={0}
      aria-label={nt('ch.history')}
      onKeyDown={onListKey}
    >
      {error && (
        /* An error that is COLOR-only, silent, and retry-less is three
           failures in one line. role=alert announces it; the retry calls the
           thread's reload instead of making the reader leave and come back. */
        <div className="ch-start ch-load-error" role="alert">
          <span>{error}</span>
          {onReload && (
            <button type="button" className="ch-older-btn" onClick={onReload}>
              {nt('ch.try_again')}
            </button>
          )}
        </div>
      )}

      <div ref={topRef}/>

      {hasMore && (
        <div className="ch-older">
          {loadingOlder
            ? <span className="ch-start">{nt('ch.older_loading')}</span>
            : (
              <button type="button" className="ch-older-btn" onClick={() => {
                const el = scrollRef.current
                if (el) prevHeightRef.current = el.scrollHeight
                prependingRef.current = true
                quietBulk()
                onLoadOlder?.()
              }}>
                {nt('ch.older')}
              </button>
            )}
        </div>
      )}

      {!hasMore && !!messages.length && (
        <div className="ch-start">{nt('ch.start')}</div>
      )}

      {/* Zero messages used to render a silently blank pane — after a "clear
          chat", the honest answer is words, not whiteness. */}
      {!hasMore && !messages.length && !error && (
        <div className="ch-start">{nt('ch.empty')}</div>
      )}

      <div className="ch-msgs">
        {rows.map(row => {
          if (row.kind === 'day') {
            return <div className="ch-day" key={row.key} role="separator"><span>{row.label}</span></div>
          }
          if (row.kind === 'unread') {
            return <div className="ch-day ch-unread-rule" key={row.key} role="separator"><span>{nt('ch.new_messages', { count: row.count })}</span></div>
          }
          const m = row.msg
          return (
            <MessageBubble
              key={row.key}
              msg={m}
              mine={String(m.senderId) === String(myId)}
              isGroup={isGroup}
              showAvatar={row.showAvatar}
              showSender={row.showSender}
              runStart={row.runStart}
              runEnd={row.runEnd}
              position={row.position}
              showTime={row.showTime}
              selecting={selecting}
              selected={!!selectedIds?.has(String(m.id))}
              onToggleSelect={onToggleSelect}
              onSelect={onSelect}
              canModerate={canModerate}
              canPin={canPin}
              isPinned={pinnedSet.has(m.id)}
              peerDelivered={peerDelivered}
              peerRead={peerRead}
              receiptsOff={receiptsOff}
              flash={flashId === m.id}
              onReply={onReply}
              onEdit={onEdit}
              onDelete={onDelete}
              onForward={onForward}
              onPin={onPin}
              onUnpin={onUnpin}
              onReact={onReact}
              onStar={onStar}
              onSeenBy={onSeenBy}
              onHydrateReactions={onHydrateReactions}
              onRetry={onRetry}
              onJumpTo={onJumpTo}
              onOpenMedia={onOpenMedia}
              onOpenProfile={onOpenProfile}
              onPoll={onPoll}
            />
          )
        })}

        {!!(typers || []).length && (() => {
          const act = dominantActivity(typers)
          const icon = activityIcon(act)                       // null → classic dots
          const first = typers[0]
          const say = typingSentence(typers, { isGroup, names: typers.map(t => t.name) })
          return (
            <div className={'ch-typing' + (icon ? ' act-' + act.toLowerCase() : '')}>
              {/* groups show WHO is live; DMs keep the spacer (identity is obvious) */}
              <div className="ch-row-av">
                {isGroup && (
                  <Avatar
                    size={26}
                    src={first?.avatar || null}
                    initials={first?.initials || '·'}
                    color={first?.avc}
                  />
                )}
              </div>
              <div className={'ch-typing-bubble' + (icon ? ' with-ico' : '')} aria-hidden="true">
                {icon && <Icon name={icon} className="ch-typing-ico"/>}
                {icon === 'mic'
                  ? (
                    <span className="ch-typing-eq">
                      <i/><i/><i/><i/><i/>
                    </span>
                  )
                  : (
                    <>
                      <span className="ch-typing-dot"/>
                      <span className="ch-typing-dot"/>
                      <span className="ch-typing-dot"/>
                    </>
                  )}
              </div>
              <span className="ch-typing-label" dir="auto">{say}<span className="ch-ell" aria-hidden="true"/></span>
            </div>
          )
        })()}
      </div>

      <div ref={bottomRef}/>
    </div>

    {/* Screen readers get the newest incoming message announced. Kept OUT of
        the scroller and limited to the latest foreign message, because a live
        region over the whole list would re-announce history on every paint. */}
    <div className="sr-only" aria-live="polite" aria-atomic="true">{liveSay}</div>

    {/* Sibling of the scroller, not a child: an absolutely-positioned child of
        a scroll container is laid out against its CONTENT box, so the pill
        scrolled away with the messages instead of floating over them. */}
    {floatDay && <div className="ch-floatday" aria-hidden="true"><span>{floatDay}</span></div>}

    {showJump && (
      <button type="button" className="ch-jump" onClick={() => scrollToBottom(true)}>
        <Icon name="chevdown"/>
        {newCount > 0
          ? <span className="ch-jump-n">{nt('ch.jump_new', { count: newCount })}</span>
          : nt('ch.jump_latest')}
      </button>
    )}
    </div>
  )
}

export default MessageList
