/* =========================================================
   Chat invite — /chat/join/:token  and  /join/:token
   ---------------------------------------------------------
   An invite link is a URL someone pastes into another app, so it has to be a route. Opening it now SHOWS the group first
   (name, description, member count, and whether an admin must approve you) and only joins when the person presses the
   button — a link preview or a mistaken tap must not burn a use of the link.

   Outcomes of `POST /conversations/join`:
     · JOINED    → replace the URL with the joined thread (the token never sits in history);
     · REQUESTED → the group needs approval: "Request sent", with a way to withdraw it.
   A banned person, an expired / revoked / used-up link and a missing group all read the same neutral sentence — the
   server deliberately answers them identically and so does this page.

   Falls back to the original one-step join when the preview endpoint is not available (an older server).
   ========================================================= */
import React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api/index.js'
import { Icon, showToast } from '../components/ui.jsx'
import { Loader } from '../components/states.jsx'
import { Button } from '@/components/ui/button'
import { EmptyState } from '../components/nibras/kit.jsx'
import { useChat } from '../context/ChatContext.jsx'
import { chatError } from '../components/chat/chatErrors.js'
import { convoFrom } from '../api/chat.js'
import { tokenFromInput } from '../lib/chatGroups.js'

function reasonOf(e) {
  if (e?.code === 'BLOCKED') return 'You can’t join this conversation.'
  if (e?.code === 'NOT_FOUND') return 'That group no longer exists.'
  if (e?.code === 'GROUP_FULL') return 'This group is full.'
  return chatError(e, 'This invite link could not be opened.')
}

export function ChatJoinPage() {
  const { token: raw } = useParams()
  const token = tokenFromInput(raw)
  const navigate = useNavigate()
  const { upsertConvo } = useChat()
  // 'loading' | 'preview' | 'joining' | 'requested' | 'error'
  const [state, setState] = React.useState('loading')
  const [preview, setPreview] = React.useState(null)
  const [error, setError] = React.useState(null)
  const claimed = React.useRef(false)

  const enter = React.useCallback((conversation) => {
    const c = conversation ? (conversation.isGroup !== undefined ? conversation : convoFrom(conversation)) : null
    if (c?.id) { upsertConvo(c); navigate(`/chat/${c.id}`, { replace: true }) }          // replace: don't re-POST on back
    else navigate('/chat', { replace: true })
  }, [navigate, upsertConvo])

  const join = React.useCallback(async () => {
    if (claimed.current) return
    claimed.current = true
    setState('joining')
    try {
      const res = await api.chatGroups.join(token)
      if (res?.status === 'REQUESTED') setState('requested')
      else enter(res?.conversation)
    } catch (e) { claimed.current = false; setError(reasonOf(e)); setState('error') }
  }, [token, enter])

  React.useEffect(() => {
    if (!token) { setError('This invite link could not be opened.'); setState('error'); return undefined }
    let alive = true
    api.chatGroups.invitePreview(token)
      .then(p => { if (alive) { setPreview(p); setState('preview') } })
      .catch(e => {
        if (!alive) return
        // No preview endpoint (older server): the original behaviour — join straight away.
        if (e?.status === 404 && !e?.code) { join(); return }
        setError(reasonOf(e)); setState('error')
      })
    return () => { alive = false }
  }, [token, join])

  const withdraw = async () => {
    try { await api.chatGroups.withdrawRequest(preview.conversationId); showToast('Request withdrawn'); navigate('/chat', { replace: true }) }
    catch (e) { showToast(chatError(e, 'Could not withdraw the request'), 'err') }
  }

  const toMessages = () => navigate('/chat', { replace: true })

  return (
    /* One centred card on the chat wallpaper; as tall as the window (minus the phone bars), like the chat itself. */
    <div className="nb grid min-h-[calc(100dvh-7.25rem-env(safe-area-inset-bottom))] w-full place-items-center bg-chat-wallpaper px-4 py-8 text-foreground sm:min-h-dvh">
      <section className="w-full max-w-[28rem] rounded-card border border-border bg-card text-card-foreground shadow-sm" aria-live="polite">
        {(state === 'loading' || state === 'joining') && <Loader label={state === 'joining' ? 'Joining…' : 'Opening the invite…'}/>}

        {state === 'preview' && preview && (
          <EmptyState className="py-10" icon="users"
            title={<span dir="auto"><bdi>{preview.title || 'A group'}</bdi></span>}
            text={<>
              {preview.description && <span className="block" dir="auto"><bdi>{preview.description}</bdi></span>}
              <span className="mt-1 block font-medium text-foreground">{preview.memberCount ?? 0} {preview.memberCount === 1 ? 'member' : 'members'}</span>
              {preview.full
                ? <span className="mt-2 block text-danger" role="alert">This group is full.</span>
                : preview.requiresApproval && <span className="mt-2 block">An admin has to approve you before you can join.</span>}
            </>}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {!preview.full && (
                  <Button onClick={join}>
                    <Icon name={preview.requiresApproval ? 'follow' : 'chat'} className="size-4"/>
                    {preview.requiresApproval ? 'Request to join' : 'Join group'}
                  </Button>
                )}
                <Button variant="secondary" onClick={toMessages}>Not now</Button>
              </div>
            }/>
        )}

        {state === 'requested' && (
          <EmptyState className="py-10" icon="check" title="Request sent"
            text={`An admin of ${preview?.title ? `“${preview.title}”` : 'the group'} will review it. You will be notified.`}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={toMessages}>Go to messages</Button>
                {preview?.conversationId && <Button variant="secondary" onClick={withdraw}>Withdraw request</Button>}
              </div>
            }/>
        )}

        {state === 'error' && (
          <EmptyState className="py-10" icon="link" title="Invite unavailable" text={error}
            action={<Button onClick={toMessages}><Icon name="chat" className="size-4"/>Go to messages</Button>}/>
        )}
      </section>
    </div>
  )
}

export default ChatJoinPage
