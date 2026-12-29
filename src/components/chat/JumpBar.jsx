/* =========================================================
   JumpBar — "jump to my mention" / unread count above the composer.
   ---------------------------------------------------------
   GET /conversations/{id}/counters → { unread, mentions, firstMentionMessageId, lastReadMessageId }. Refreshed when the
   conversation opens and whenever a new message arrives for it. Shown only when there is something to jump to.
   The unread jump itself is the thread's own "new messages" divider; this bar adds the MENTION jump and the counts.
   ========================================================= */
import React from 'react'
import { Icon } from '../ui.jsx'
import { api } from '../../api/index.js'
import { useChat } from '../../context/ChatContext.jsx'
import { jumpTargets } from '../../lib/chatGroups.js'

/* BF1: the conversation itself now carries the mention state and both jump targets (CHAT_GROUPS §12), so the bar
   also works when /counters is unavailable, and offers "jump to first unread" when the backlog is long enough that the
   divider is far away (≥ UNREAD_JUMP_MIN). */
const UNREAD_JUMP_MIN = 10

export function JumpBar({ conversationId, onJump, convo = null }) {
  const { subscribe } = useChat()
  const [counters, setCounters] = React.useState(null)

  const refresh = React.useCallback(async () => {
    try { setCounters(await api.chatGroups.counters(conversationId)) } catch { setCounters(null) }
  }, [conversationId])

  React.useEffect(() => { setCounters(null); refresh() }, [refresh])
  React.useEffect(() => subscribe?.((evt) => {
    if (evt?.conversationId === conversationId && (evt.type === 'message.new' || evt.type === 'receipt.read')) refresh()
  }), [subscribe, conversationId, refresh])

  const targets = jumpTargets(counters)
  const fromConvo = convo?.firstUnreadMentionMessageId
    ? { kind: 'MENTION', messageId: convo.firstUnreadMentionMessageId, count: convo.unreadMentionCount || 1 }
    : null
  const mention = targets.find(t => t.kind === 'MENTION') || fromConvo
  const unreadAfter = convo?.jumpToUnreadAfterMessageId
  const unread = convo?.unreadCount || 0
  const showUnread = !!unreadAfter && unread >= UNREAD_JUMP_MIN
  if (!mention && !showUnread) return null
  return (
    <div className="jb" role="status">
      {mention && (
        <button type="button" className="jb-btn" onClick={() => onJump?.(mention.messageId)}>
          <Icon name="at" className="xs"/>
          {mention.count === 1 ? 'You were mentioned — jump to it' : `${mention.count} mentions — jump to the first`}
        </button>
      )}
      {showUnread && (
        <button type="button" className="jb-btn" onClick={() => onJump?.(unreadAfter)}>
          <Icon name="chevup" className="xs"/>
          {`${unread > 99 ? '99+' : unread} unread — jump to the first`}
        </button>
      )}
    </div>
  )
}

export default JumpBar
