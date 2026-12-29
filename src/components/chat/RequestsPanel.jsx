/* =========================================================
   RequestsPanel — the Message Requests inbox.
   ---------------------------------------------------------
   A stranger's first contact never lands in the main inbox: the
   backend quarantines it behind a `message_requests` row and
   gives them exactly three pre-acceptance messages. This panel
   is the recipient's side of that contract.

   Accept graduates the thread into the normal inbox (and unlocks
   receipts/typing, which are suppressed while a request is
   pending). Decline hides it silently — deliberately WITHOUT
   telling the requester. Block does both and blocks the account.

   The three actions are optimistic in ChatContext, so the row
   disappears immediately and restores itself if the call fails.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '../nibras/kit.jsx'
import { Icon, Avatar, Verify } from '../ui.jsx'
import { uiConfirm } from '../Dialog.jsx'
import { GroupInvitationsBlock } from './GroupAdmin.jsx'
import { useChat } from '../../context/ChatContext.jsx'

/* STRANGER_MESSAGE_CAP — a stranger may send this many messages into an
   un-accepted thread; the next one is refused with REQUEST_LIMIT_REACHED.
   Mirrored from message-requests.md purely to label the inbox; the server
   owns the actual enforcement. */
const STRANGER_CAP = 3

function RequestRow({ req, onOpen }) {
  const navigate = useNavigate()
  const { acceptRequest, declineRequest, blockRequest, watchUsers, enrichAuthor } = useChat()
  const [busy, setBusy] = React.useState(false)

  // MessageRequestResponse carries no avatar either — resolve the requester.
  React.useEffect(() => {
    if (req.requesterId) watchUsers([req.requesterId])
  }, [req.requesterId, watchUsers])

  const run = async (fn) => {
    if (busy) return
    setBusy(true)
    try { await fn() } catch { /* the context toasts + restores the row */ }
    finally { setBusy(false) }
  }

  const doBlock = () => run(async () => {
    const ok = await uiConfirm({
      title: 'Block this person',
      message: `Block @${req.requester?.handle || 'this account'}? They won’t be able to message or follow you.`,
      danger: true,
      confirmLabel: 'Block',
    })
    if (!ok) return
    await blockRequest(req.id)
  })

  const who = enrichAuthor(req.requester, req.requesterId)

  return (
    <div className="flex items-start gap-3 rounded-xl px-3 py-3">
      <button
        type="button"
        className="flex-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        onClick={() => who?.id && navigate(`/u/${who.id}`)}
        aria-label={`View ${who?.full || 'profile'}`}
      >
        <Avatar size={48} src={who?.profileImage || null} initials={who?.initials || '·'} color={who?.avc}/>
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 text-base font-semibold text-foreground">
          <span className="min-w-0 truncate" dir="auto">{who?.full || 'Someone'}</span>
          {who?.verified && <Verify/>}
        </div>
        {who?.handle && <div className="truncate text-sm text-muted-foreground"><bdi dir="ltr">@{who.handle}</bdi></div>}
        <div className="mt-0.5 text-footnote text-muted-foreground">
          {req.messageCount || 1} message{(req.messageCount || 1) === 1 ? '' : 's'} · {req.time}
          {/* A stranger gets STRANGER_MESSAGE_CAP messages before you answer,
              then the 4th is refused. Showing the cap only once it is reached
              turns "they went quiet" into "they ran out of room" — otherwise
              silence reads as them losing interest, when the app stopped them. */}
          {(req.messageCount || 0) >= STRANGER_CAP && (
            <span className="font-medium text-foreground" title={`A first message is limited to ${STRANGER_CAP} messages`}>
              {' '}· limit reached
            </span>
          )}
        </div>

        <div className="mt-2.5 flex flex-wrap gap-2">
          <Button size="sm" disabled={busy}
            onClick={() => run(async () => {
              await acceptRequest(req.id)
              if (req.conversationId) onOpen?.(req.conversationId)
            })}>
            Accept
          </Button>
          <Button size="sm" variant="secondary" disabled={busy}
            onClick={() => req.conversationId && onOpen?.(req.conversationId)}>
            Read
          </Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => declineRequest(req.id))}>
            Decline
          </Button>
          <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy} onClick={doBlock}>
            Block
          </Button>
        </div>
      </div>
    </div>
  )
}

const LIST_CLS = 'chat-list nb-chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3'

function RequestSkeleton() {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">Loading requests…</span>
      {[0, 1, 2].map(i => (
        <div className="flex items-start gap-3 px-3 py-3" key={i}>
          <Skeleton className="size-12 flex-none rounded-full"/>
          <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
            <Skeleton className="h-3.5 w-2/5"/>
            <Skeleton className="h-3 w-3/5"/>
            <Skeleton className="mt-1 h-8 w-4/5 rounded-pill"/>
          </div>
        </div>
      ))}
    </div>
  )
}

export function RequestsPanel({ onOpen }) {
  const { requests, loadRequests } = useChat()
  const [loading, setLoading] = React.useState(true)

  React.useEffect(() => {
    let alive = true
    loadRequests().finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [loadRequests])

  if (loading && !requests.length) return <div className={LIST_CLS}><RequestSkeleton/></div>

  /* Group invitations (someone added me but my "who can add me" setting asked for a confirmation, or I left and was
     re-added) wait here beside message requests: both are "someone wants me in a conversation". */
  const invites = <GroupInvitationsBlock onJoined={(cid) => onOpen?.(cid)}/>

  if (!requests.length) {
    return (
      <div className={LIST_CLS}>
        {invites}
        <EmptyState
          icon="message"
          title="No message requests"
          text="Messages from people you don’t follow will wait here."
        />
      </div>
    )
  }

  return (
    <div className={LIST_CLS}>
      {invites}
      <div className="px-3 pb-1 pt-3 text-xs font-semibold text-muted-foreground">
        Pending · {requests.length}
      </div>
      {requests.map(r => <RequestRow key={r.id} req={r} onOpen={onOpen}/>)}
      <p className="flex items-center justify-center gap-1.5 px-4 pb-2 pt-5 text-center text-footnote text-muted-foreground [&_.ico]:size-3.5">
        <Icon name="lock"/> They can’t see whether you’ve read their messages.
      </p>
    </div>
  )
}

export default RequestsPanel
