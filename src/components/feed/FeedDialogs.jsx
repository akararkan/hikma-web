/* =========================================================
   Feed dialogs — "Why am I seeing this?", "Who reacted", "Not interested",
   and the Undo snackbar that follows a feedback action.

   Opened imperatively (openWhySeeing / openReactors / openNotInterested /
   showFeedUndo) so any card on any page can use them without owning state; a
   single <FeedDialogHost/> in the app shell renders them. The frame is the
   app-wide <ModalShell/> (components/Dialog.jsx): a centred dialog from
   600 px, a bottom drawer below; focus trap, focus return, Escape, backdrop.
   The Undo snackbar sits where the toast sits (lib/bottomBar.js): above the
   phone tab bar or a sticky footer, beside the sidebar on wide screens.
   ========================================================= */
import React from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Icon, Avatar, showToast } from '../ui.jsx'
import { Loader } from '../states.jsx'
import { api, errorText, assetUrl } from '../../api/index.js'
import { useFeedText } from '../../lib/feedText.js'
import { reactionOf, initialsOf, REL_LABEL } from './reactions.js'
import { setFeedDialogHost, showFeedUndo } from './feedDialogBus.js'
import { ModalShell } from '../Dialog.jsx'
import { keepPlaced } from '../../lib/bottomBar.js'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

export function FeedDialogHost() {
  const [stack, setStack] = React.useState([])
  const [undo, setUndo] = React.useState(null)
  const seq = React.useRef(0)

  React.useEffect(() => {
    setFeedDialogHost((req) => {
      if (req.type === 'undo') { setUndo({ ...req, id: ++seq.current }); return }
      setStack(s => [...s, { ...req, id: ++seq.current }])
    })
    return () => setFeedDialogHost(null)
  }, [])

  React.useEffect(() => {
    if (!undo) return
    const t = setTimeout(() => setUndo(u => (u && u.id === undo.id ? null : u)), 6500)
    return () => clearTimeout(t)
  }, [undo])

  const top = stack[stack.length - 1]
  const close = () => setStack(s => s.slice(0, -1))
  return (
    <>
      {top?.type === 'why' && <WhyDialog key={top.id} req={top} onClose={close}/>}
      {top?.type === 'reactors' && <ReactorsDialog key={top.id} req={top} onClose={close}/>}
      {top?.type === 'ni' && <NotInterestedDialog key={top.id} req={top} onClose={close}/>}
      {undo && (
        <UndoSnack key={undo.id} message={undo.message} onUndo={async () => {
          const fn = undo.onUndo; setUndo(null)
          try { await fn?.() } catch (e) { showToast(errorText(e), 'err') }
        }}/>
      )}
    </>
  )
}

/* The snackbar: the theme's popover surface, a round Undo button. `data-nb-float="2"`: above the banner, under a toast. */
function UndoSnack({ message, onUndo }) {
  const ref = React.useRef(null)
  React.useEffect(() => keepPlaced(ref.current), [])
  return (
    <div ref={ref} data-nb-float="2" role="status" aria-live="polite"
      className="nb nb-snack flex items-center gap-2 rounded-card border border-border bg-popover py-1.5 pe-1.5 ps-4 text-sm text-popover-foreground shadow-lg">
      <span className="min-w-0 flex-1 py-1.5 [overflow-wrap:anywhere]" dir="auto">{message}</span>
      <Button type="button" variant="ghost" size="sm" className="h-9 flex-none px-3 font-semibold text-link max-sm:h-11" onClick={onUndo}>Undo</Button>
    </div>
  )
}

/* ---- shell ---- */

function Shell({ title, icon, onClose, children }) {
  return <ModalShell title={title} icon={icon} onClose={onClose} className="sm:max-w-[27.5rem]">{children}</ModalShell>
}

/* A grouped list of choices: one rounded box, a row per choice, a chevron that follows the reading direction. */
function Choices({ children }) {
  return <div className="flex flex-col divide-y divide-border overflow-hidden rounded-card border border-border">{children}</div>
}
function Choice({ icon, children, className, ...rest }) {
  return (
    <button type="button" {...rest}
      className={cn('flex min-h-12 w-full cursor-pointer items-center gap-3 bg-transparent px-3.5 py-2.5 text-start text-callout text-foreground outline-none transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-60 [&_.ico]:size-[1.125rem] [&_.ico]:flex-none', className)}>
      <span className="text-muted-foreground"><Icon name={icon}/></span>
      <span className="min-w-0 flex-1" dir="auto">{children}</span>
      <span className="text-muted-foreground rtl:-scale-x-100 [&_.ico]:size-4"><Icon name="chevright"/></span>
    </button>
  )
}
const Msg = ({ children }) => <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
const Foot = ({ children }) => <p className="mt-3 text-footnote leading-snug text-muted-foreground [&_a]:font-semibold [&_a]:text-link [&_a]:underline">{children}</p>

/* ---- why am I seeing this ---- */

const CONTROL_LABEL = {
  SHOW_FEWER: ['why.control.show_fewer', 'Show fewer posts like this', 'minus'],
  MUTE_TOPIC: ['why.control.mute_topic', 'Not interested in this topic', 'block'],
  MUTE_FRIEND_ACTIVITY: ['why.control.mute_friend_activity', "Mute this friend's activity", 'users'],
  MANAGE_PREFERENCES: ['why.control.manage_preferences', 'Manage what friends can see about me', 'settings'],
}

function WhyDialog({ req, onClose }) {
  const { postId, onFeedback, contentType } = req
  const text = useFeedText()
  const navigate = useNavigate()
  const [state, setState] = React.useState({ loading: true })
  React.useEffect(() => {
    let alive = true
    api.feed.why(postId, contentType)
      .then(w => { if (alive) setState({ why: w }) })
      .catch(() => { if (alive) setState({ failed: true }) })
    return () => { alive = false }
  }, [postId, contentType])

  const run = async (ctl) => {
    try {
      if (ctl.id === 'SHOW_FEWER') {
        await api.feed.feedback({ postId, kind: 'SHOW_FEWER', scope: 'POST', contentType })
        showToast("We'll show fewer posts like this")
        onFeedback?.('SHOW_FEWER', postId)
      } else if (ctl.id === 'MUTE_TOPIC') {
        await api.feed.feedback({ postId, kind: 'NOT_INTERESTED', scope: 'TOPIC', reason: 'NOT_INTERESTED_TOPIC', contentType })
        showToast('Topic muted')
        onFeedback?.('MUTE_TOPIC', postId)
      } else if (ctl.id === 'MUTE_FRIEND_ACTIVITY' && ctl.params?.actorId) {
        await api.feed.muteFriendActivity(String(ctl.params.actorId))
        showToast('Friend activity muted')
        onFeedback?.('MUTE_FRIEND_ACTIVITY', postId)
      } else if (ctl.id === 'MANAGE_PREFERENCES') {
        navigate('/settings/privacy#activity-sharing')
      }
      onClose()
    } catch (e) { showToast(errorText(e), 'err') }
  }

  const { why, failed } = state
  return (
    <Shell title="Why am I seeing this?" icon="info" onClose={onClose}>
      {!why && !failed && <Loader label="Loading…"/>}
      {failed && <Msg>Couldn’t load the reason. Try again in a moment.</Msg>}
      {why && (
        <>
          {why.reasons.map(r => <p key={r.code} className="mb-2.5 text-callout leading-normal text-foreground" dir="auto">{text(r.i18nKey, r.params)}</p>)}
          <Choices>
            {why.controls.map(ctl => {
              const [key, fallback, icon] = CONTROL_LABEL[ctl.id] || [null, ctl.id, 'chevright']
              return (
                <Choice key={ctl.id} icon={icon} onClick={() => run(ctl)}>
                  {text(ctl.i18nKey, ctl.params) || (key && text(key)) || fallback}
                </Choice>
              )
            })}
          </Choices>
          <Foot>Hiding or muting only changes what you see. Nobody is told.</Foot>
        </>
      )}
    </Shell>
  )
}

/* ---- who reacted ---- */

/** The reactors list — shared by the dialog and the /posts/:id/reactors page. */
export function ReactorsList({ postId, limit = 60 }) {
  const navigate = useNavigate()
  const [state, setState] = React.useState({ loading: true })
  const [followed, setFollowed] = React.useState(() => new Set())
  React.useEffect(() => {
    let alive = true
    api.feed.reactors(postId, limit)
      .then(r => { if (alive) setState({ items: r?.items || [] }) })
      .catch(e => { if (alive) setState({ error: e }) })
    return () => { alive = false }
  }, [postId, limit])

  /* `flipped` holds the ids whose follow state the viewer changed here, relative to what the server said. */
  const flip = (userId) => setFollowed(prev => { const n = new Set(prev); if (n.has(userId)) n.delete(userId); else n.add(userId); return n })
  const follow = async (userId, already) => {
    flip(userId)
    try { await (already ? api.users.unfollow(userId) : api.users.follow(userId)) }
    catch (e) { flip(userId); showToast(errorText(e), 'err') }
  }

  if (state.loading) return <Loader label="Loading…"/>
  if (state.error) return <Msg>Couldn’t load reactions.</Msg>
  if (!state.items.length) {
    return <Msg>No reactions you can see. People who reacted may be sharing their activity only with friends.</Msg>
  }
  return (
    <ul className="nb flex flex-col gap-0.5">
      {state.items.map(r => {
        const def = reactionOf(r.reaction)
        const uid = String(r.userId)
        const isFollowing = !!r.viewerFollows !== followed.has(uid)
        return (
          <li key={uid} className="flex items-center gap-2.5 py-1.5">
            <button type="button" onClick={() => navigate(`/u/${uid}`)}
              className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg text-start outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Avatar initials={initialsOf(r.displayName)} src={r.avatarUrl ? assetUrl(r.avatarUrl) : null} size={40}/>
              <span className="flex min-w-0 flex-col">
                <b className="truncate text-callout font-semibold text-foreground" dir="auto">{r.displayName || 'Member'}</b>
                <small className="flex items-center gap-1 text-footnote text-muted-foreground [&_.ico]:size-3.5"><Icon name={def.icon}/> {def.label}{REL_LABEL[r.relationship] ? ` · ${REL_LABEL[r.relationship]}` : ''}</small>
              </span>
            </button>
            <Button type="button" size="sm" variant={isFollowing ? 'secondary' : 'default'} className="flex-none max-sm:h-9" onClick={() => follow(uid, isFollowing)}>
              {isFollowing ? 'Following' : 'Follow'}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
function ReactorsDialog({ req, onClose }) {
  return (
    <Shell title="Reactions" icon="heart" onClose={onClose}>
      <ReactorsList postId={req.postId}/>
      <Foot><Link to={`/posts/${req.postId}/reactors`} onClick={onClose}>Open as a page</Link></Foot>
    </Shell>
  )
}

/* ---- not interested ---- */

function NotInterestedDialog({ req, onClose }) {
  const { post, surface = 'FOR_YOU', onDone } = req
  const [busy, setBusy] = React.useState(false)
  const who = post?._author?.full || 'this author'
  const choices = [
    { label: 'Not interested in this topic', icon: 'hash', scope: 'TOPIC', reason: 'NOT_INTERESTED_TOPIC', toast: 'Got it — fewer posts on this topic' },
    { label: `Not interested in ${who}`, icon: 'user', scope: 'AUTHOR', reason: 'NOT_INTERESTED_AUTHOR', toast: "Got it — you'll see less from them" },
    { label: "I've seen this too often", icon: 'clock', scope: 'POST', reason: 'SEEN_TOO_OFTEN', toast: 'Post hidden' },
    { label: 'Just not for me', icon: 'minus', scope: 'POST', reason: 'OTHER', toast: 'Post hidden' },
  ]
  const pick = async (c) => {
    if (busy) return
    setBusy(true)
    try {
      const res = await api.feed.feedback({ postId: post.id, kind: 'NOT_INTERESTED', scope: c.scope, reason: c.reason, surface })
      onClose()
      onDone?.('NOT_INTERESTED', post.id, res)
      showFeedUndo(c.toast, async () => { if (res?.feedbackId) await api.feed.undoFeedback(res.feedbackId); req.onUndone?.(post.id) })
    } catch (e) { setBusy(false); showToast(errorText(e), 'err') }
  }
  return (
    <Shell title="Not interested" icon="eyeoff" onClose={onClose}>
      <Choices>
        {choices.map(c => (
          <Choice key={c.reason} icon={c.icon} disabled={busy} onClick={() => pick(c)}>{c.label}</Choice>
        ))}
      </Choices>
      <Foot>This only changes what you see. Nobody is told.</Foot>
    </Shell>
  )
}

