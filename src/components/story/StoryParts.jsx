/* =========================================================
   Story parts — the sheets and the poll sticker the player uses. Every sheet is an <AppSheet pauseHost>, so the
   story freezes while one is open and resumes on the same frame. From 900px the owner's viewers list and insights
   are shown by the player in a side panel instead (<OwnerPanel>, same data, same requests); below that they stay sheets.
   Markup is Tailwind on theme classes; the sheets follow the app theme, the sticker and reply bar sit on the dark stage.
   ========================================================= */
import React from 'react'
import { clsx as cn } from 'clsx'   // plain join (see storyUi.jsx)
import { Pills } from '../nibras/kit.jsx'
import { StageIconBtn } from './storyUi.jsx'
import { Icon, Avatar, showToast } from '../ui.jsx'
import { AppSheet } from '../AppSheet.jsx'
import { uiPrompt } from '../Dialog.jsx'
import { isModerationError, moderationText } from '../../lib/moderation.js'
import { api, adapters, assetUrl } from '../../api/index.js'
import { reactionEmoji, REACTIONS } from '../../lib/storyItems.js'
import { useStoryText } from '../../lib/storyStrings.js'

// Voter list (author-only) — who picked each choice. Lazy-fetches both sides on open.
export function VotersSheet({ poll, onClose }) {
  const [sides, setSides] = React.useState({ A: null, B: null })
  React.useEffect(() => {
    let alive = true
    const grab = (choice) => api.stories.voters(poll.pollId, choice)
      .then(r => (r?.content || r || []).map(v => adapters.authorFrom(v.user || v, v.userId || v.id)))
      .catch(() => [])
    Promise.all([grab('A'), grab('B')]).then(([A, B]) => { if (alive) setSides({ A, B }) })
    return () => { alive = false }
  }, [poll.pollId])
  const col = (label, list) => (
    <div className="min-w-0 flex-1">
      <div className="mb-1.5 text-xs text-muted-foreground">{label}{list ? ` · ${list.length}` : ''}</div>
      {list == null ? <div className="text-xs text-muted-foreground">Loading…</div>
        : !list.length ? <div className="text-xs text-muted-foreground">No votes yet</div>
        : list.map(v => (
          <div key={v.id || v.handle} className="flex items-center gap-2 py-1.5">
            <Avatar initials={v.initials} color={v.avc} size={28} src={v.profileImage}/>
            <div className="min-w-0 truncate text-sm text-muted-foreground"><bdi dir="ltr">@{v.handle}</bdi></div>
          </div>
        ))}
    </div>
  )
  return (
    <AppSheet title="Votes" detents={['fit', 'half']} initialDetent="fit" pauseHost onClose={onClose}>
      <div className="nb flex gap-4 pb-2 pt-1">
        {col(poll.optionA, sides.A)}
        {col(poll.optionB, sides.B)}
      </div>
    </AppSheet>
  )
}

// "Seen by" — author-only viewer list. Hydrates each viewerId into a user row.
// `bump` ticks on every live story_viewed (stream 4) so an OPEN list refetches
// as views land — no polling, and a closed one costs nothing.
function useViewers(storyId, bump = 0) {
  const [state, setState] = React.useState({ list: null, count: null })
  React.useEffect(() => {
    let alive = true
    /* The contract's viewers list already carries names, avatars, reactions and replied-ness in ONE request; an older
       server only has the raw view log, hydrated one user at a time (capped). */
    api.stories.viewersPage(storyId, { limit: 50 }).then(r => {
      if (!alive) return
      const rows = (r?.items || []).map(v => ({
        id: v.userId, handle: v.handle, full: v.displayName || v.handle, initials: (v.displayName || v.handle || '·').slice(0, 2).toUpperCase(),
        profileImage: v.avatarUrl ? assetUrl(v.avatarUrl) : null, reaction: v.reaction || null, replied: !!v.replied,
      }))
      setState({ list: rows, count: typeof r?.count === 'number' ? r.count : rows.length })
    }).catch(async () => {
      try {
        const rows = await api.stories.viewers(storyId)
        const ids = [...new Set((rows?.content || rows || []).map(v => v.viewerId || v.id).filter(Boolean))].slice(0, 50)
        const users = await Promise.all(ids.map(id => api.users.get(id).catch(() => null)))
        if (alive) setState({ list: users.filter(Boolean), count: users.filter(Boolean).length })
      } catch { if (alive) setState({ list: [], count: 0 }) }
    })
    return () => { alive = false }
  }, [storyId, bump])
  return state
}

function ViewersList({ list }) {
  if (list == null) {
    return (
      <div className="flex flex-col" aria-busy="true">
        {[0, 1, 2].map(i => (
          <div key={i} className="flex items-center gap-3 py-2">
            <span className="size-10 flex-none animate-pulse rounded-full bg-skeleton"/>
            <span className="flex flex-1 flex-col gap-2"><span className="h-3 w-2/5 animate-pulse rounded-full bg-skeleton"/><span className="h-3 w-1/4 animate-pulse rounded-full bg-skeleton"/></span>
          </div>
        ))}
        <span className="sr-only">Loading…</span>
      </div>
    )
  }
  if (!list.length) return <p className="py-6 text-center text-sm text-muted-foreground">No views yet.</p>
  return (
    <ul className="flex flex-col">
      {list.map(v => (
        <li key={v.id} className="flex items-center gap-3 py-2">
          <Avatar initials={v.initials} color={v.avc} size={40} src={v.profileImage}/>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-callout font-semibold text-foreground">
              <bdi dir="auto" className="truncate">{v.full}</bdi>
              {v.reaction && <span aria-label={`Reacted ${v.reaction}`}>{reactionEmoji(v.reaction)}</span>}
            </div>
            <div className="truncate text-footnote text-muted-foreground"><bdi dir="ltr">@{v.handle}</bdi>{v.replied ? ' · replied' : ''}</div>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function ViewersSheet({ storyId, bump = 0, onClose }) {
  const { list, count } = useViewers(storyId, bump)
  return (
    <AppSheet title={`Seen by${count != null ? ` ${count}` : ''}`} detents={['half', 'full']} initialDetent="half" pauseHost onClose={onClose}>
      <div className="nb"><ViewersList list={list}/></div>
    </AppSheet>
  )
}

/** A full-width row inside a sheet (options, highlight picker). */
export const SHEET_ROW = 'flex min-h-14 w-full items-center gap-3 rounded-lg px-1 py-2 text-start outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring'

// Author-only: archive the current story into a highlight (create new or pick one).
export function AddToHighlightSheet({ storyId, authorId, onClose }) {
  const [hls, setHls] = React.useState(null)
  React.useEffect(() => { api.highlights.byAuthor(authorId).then(r => setHls(r || [])).catch(() => setHls([])) }, [authorId])
  const addTo = (hid) => { api.highlights.addStory(hid, storyId, authorId).then(() => showToast('Added to highlight')).catch(() => showToast('Could not add')); onClose() }
  /* A highlight TITLE is scored text with no held state: the backend refuses
     anything short of an approved verdict, so borderline wording — or the
     classifier merely being unreachable — comes back as a flat 400, more often
     than a post would ever be refused. There is no rename endpoint either, so
     the name can only be set here, once. Losing it to a toast was the wrong
     trade: re-open the prompt PRE-FILLED with the server's own sentence above
     the field, verbatim and undecorated, and let the author edit their way out.
     (Same shape as ProfilePage.addHighlight — the other place a highlight is
     born.) Adding the story afterwards submits no text and is not moderated. */
  const newHl = async () => {
    let draft = ''
    let notice = null
    for (;;) {
      const typed = await uiPrompt({ title:'New highlight', label:'Name', initial: draft, message: notice })
      if (typed == null) { onClose(); return }        // dismissed
      draft = typed
      const title = typed.trim()
      if (!title) { onClose(); return }
      try {
        const h = await api.highlights.create({ authorId, title })
        await api.highlights.addStory(h.highlightId || h.id, storyId, authorId)
        showToast('Highlight created')
        onClose(); return
      } catch (e) {
        if (!isModerationError(e)) { showToast('Could not create highlight'); onClose(); return }
        notice = moderationText(e)
      }
    }
  }
  return (
    <AppSheet title="Add to highlight" detents={['half', 'full']} initialDetent="half" pauseHost onClose={onClose}>
      <div className="nb flex flex-col">
        <button type="button" className={SHEET_ROW} onClick={newHl}>
          <span className="grid size-10 flex-none place-items-center rounded-md bg-primary text-primary-foreground [&_.ico]:size-5"><Icon name="compose"/></span>
          <span className="min-w-0 flex-1 truncate text-callout font-semibold text-foreground">New highlight</span>
        </button>
        {hls == null ? <p className="py-2.5 text-sm text-muted-foreground">Loading…</p>
          : hls.map(h => (
            <button type="button" key={h.highlightId || h.id} className={SHEET_ROW} onClick={() => addTo(h.highlightId || h.id)}>
              <span className="size-10 flex-none rounded-md bg-accent bg-cover bg-center" style={h.coverUrl ? { backgroundImage: `url("${assetUrl(h.coverUrl)}")` } : undefined}/>
              <span className="min-w-0 flex-1 truncate text-callout font-semibold text-foreground" dir="auto">{h.title}</span>
            </button>
          ))}
      </div>
    </AppSheet>
  )
}

export function PollWidget({ poll, isOwner, live }) {
  const [s, setS] = React.useState({ a: poll.voteA || 0, b: poll.voteB || 0, mine: poll.myChoice || null })
  const [showVoters, setShowVoters] = React.useState(false)
  // Live tally from the story-tray SSE (author only) — set the absolute counts, keep my own choice.
  React.useEffect(() => {
    if (live && live.pollId === poll.pollId) setS(p => ({ ...p, a: live.voteA ?? p.a, b: live.voteB ?? p.b }))
  }, [live, poll.pollId])
  // Percentages are computed off the REAL vote total — with zero votes both are
  // 0% (never the old "100% to B" artefact of dividing by a clamped total).
  const votes = s.a + s.b
  const pa = votes ? Math.round((s.a / votes) * 100) : 0
  const pb = votes ? 100 - pa : 0
  // The author can't vote on their own poll (server self-suppresses); they always see tallies.
  const reveal = isOwner || !!s.mine
  const vote = (side) => {
    if (isOwner || s.mine === side) return
    setS(p => ({ a: p.a + (side==='A'?1:0) - (p.mine==='A'?1:0), b: p.b + (side==='B'?1:0) - (p.mine==='B'?1:0), mine: side }))
    api.stories.vote(poll.pollId, side).catch(() => {})
  }
  const opts = [
    { side:'A', label: poll.optionA, pct: pa, win: votes > 0 && s.a > s.b },
    { side:'B', label: poll.optionB, pct: pb, win: votes > 0 && s.b > s.a },
  ]
  return (
    <div className="sv-poll w-full rounded-card border border-overlay-foreground/20 bg-scrim p-3.5 text-overlay-foreground shadow-lg backdrop-blur-md">
      <div className="mb-2 inline-flex items-center gap-1.5 text-micro font-extrabold uppercase text-sky [&_.ico]:size-3.5"><Icon name="qna" className="xs"/><span>Poll</span></div>
      <div className="mb-3 break-words font-serif text-lg font-semibold leading-snug" dir="auto">{poll.question}</div>
      <div className="flex flex-col gap-2">
        {opts.map(o => (
          <button
            type="button"
            key={o.side}
            className={cn('sv-poll-opt relative block min-h-11 w-full overflow-hidden rounded-card border bg-overlay-foreground/15 px-3.5 py-2.5 text-start outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
              'enabled:cursor-pointer enabled:hover:bg-overlay-foreground/25', s.mine === o.side ? 'mine border-overlay-foreground' : 'border-transparent', reveal && o.win && 'win')}
            onClick={() => vote(o.side)}
            disabled={isOwner}
          >
            <span className={cn('absolute inset-y-0 start-0 transition-[width] duration-500', reveal && o.win ? 'bg-sky/45' : 'bg-overlay-foreground/20')} style={{ width: reveal && votes ? `${o.pct}%` : '0%' }}/>
            <span className="relative flex items-center justify-between gap-2.5 text-sm font-semibold">
              <span className="inline-flex min-w-0 items-center gap-1.5 [&_.ico]:size-3.5 [&_.ico]:flex-none">{s.mine === o.side && <Icon name="check" className="xs"/>}<span className="truncate" dir="auto">{o.label}</span></span>
              {reveal && <span className="flex-none font-bold tabular-nums">{o.pct}%</span>}
            </span>
          </button>
        ))}
      </div>
      {isOwner ? (
        <button type="button" className="mt-2.5 inline-flex min-h-11 items-center gap-1.5 rounded-pill text-footnote font-medium text-overlay-foreground/85 outline-none hover:text-overlay-foreground focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-3.5" onClick={() => setShowVoters(true)}>
          <Icon name="users" className="xs"/>{votes ? `${votes} ${votes === 1 ? 'vote' : 'votes'} · view` : 'No votes yet · view'}
        </button>
      ) : s.mine ? (
        <div className="mt-2.5 inline-flex items-center gap-1.5 text-footnote font-medium text-overlay-foreground/85 [&_.ico]:size-3.5"><Icon name="users" className="xs"/>{votes} {votes === 1 ? 'vote' : 'votes'}</div>
      ) : null}
      {showVoters && <VotersSheet poll={poll} onClose={() => setShowVoters(false)}/>}
    </div>
  )
}

/* ---- owner: insights ----------------------------------------------------------------------------------------------- */
function useInsights(storyId) {
  const [d, setD] = React.useState(undefined)         // undefined = loading, null = unavailable
  React.useEffect(() => {
    let alive = true
    setD(undefined)
    api.stories.insights(storyId).then(r => { if (alive) setD(r || null) }).catch(() => { if (alive) setD(null) })
    return () => { alive = false }
  }, [storyId])
  return d
}

function InsightsBody({ d }) {
  const stat = (label, v) => (
    <div className="min-w-0 flex-1 rounded-card bg-muted px-1 py-3 text-center">
      <div className="text-2xl font-bold tabular-nums text-foreground">{v ?? 0}</div><div className="text-xs text-muted-foreground">{label}</div>
    </div>
  )
  if (d === undefined) return <p className="py-3 text-sm text-muted-foreground">Loading…</p>
  if (d === null) return <p className="py-3 text-sm text-muted-foreground">Insights are not available for this story yet.</p>
  return (
    <div className="flex flex-col gap-3 pb-2">
      <div className="flex gap-2">{stat('Views', d.views)}{stat('Reactions', d.reactions)}{stat('Replies', d.replies)}</div>
      {d.reactionBreakdown && Object.keys(d.reactionBreakdown).length > 0 && (
        <div className="flex flex-wrap gap-2">
          {Object.entries(d.reactionBreakdown).map(([k, n]) => (
            <span key={k} className="inline-flex h-8 items-center gap-1 rounded-pill bg-muted px-3 text-sm tabular-nums text-foreground" aria-label={`${k} ${n}`}>{reactionEmoji(k) || k} {n}</span>
          ))}
        </div>
      )}
      {d.expiresAt && <p className="text-xs text-muted-foreground">Disappears {new Date(d.expiresAt).toLocaleString()}</p>}
    </div>
  )
}

export function InsightsSheet({ storyId, onClose }) {
  const d = useInsights(storyId)
  return (
    <AppSheet title="Story insights" detents={['fit', 'half']} initialDetent="fit" pauseHost onClose={onClose}>
      <div className="nb"><InsightsBody d={d}/></div>
    </AppSheet>
  )
}

function ViewersPane({ storyId, bump, onCount }) {
  const { list, count } = useViewers(storyId, bump)
  React.useEffect(() => { onCount?.(count) }, [count, onCount])
  return <ViewersList list={list}/>
}
function InsightsPane({ storyId }) { return <InsightsBody d={useInsights(storyId)}/> }

/* ---- owner, from 900px: viewers + insights beside the story instead of over it ------------------------------------- */
/**
 * The side panel of the player. `tab` is 'viewers' | 'insights' (the same two things the sheets show, read by the same
 * requests). It lives INSIDE the player dialog, so the player's focus trap covers it; the title takes focus on open.
 */
export function OwnerPanel({ tab, onTab, storyId, bump, onClose, titleRef }) {
  const tt = useStoryText()
  const [count, setCount] = React.useState(null)
  React.useEffect(() => { setCount(null) }, [storyId])
  const seenLabel = `Seen by${count != null ? ` ${count}` : ''}`
  return (
    <aside className="sp-panel relative z-[8] flex w-[22rem] flex-none flex-col border-s border-border bg-card text-card-foreground" aria-label={tab === 'viewers' ? seenLabel : 'Story insights'}>
      <header className="flex min-h-16 items-center gap-2 px-4">
        <h2 ref={titleRef} tabIndex={-1} className="min-w-0 flex-1 truncate text-xl font-bold outline-none">{tab === 'viewers' ? seenLabel : 'Story insights'}</h2>
        <button type="button" aria-label={tt('close')} title={tt('close')} onClick={onClose}
          className="grid size-10 flex-none place-items-center rounded-full text-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-5"><Icon name="close"/></button>
      </header>
      <Pills label="Your story" value={tab} onChange={onTab} className="px-4 sm:px-4"
        items={[{ value: 'viewers', label: 'Viewers', icon: 'eye' }, { value: 'insights', label: tt('insights') }]}/>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6" role="tabpanel">
        {tab === 'viewers' ? <ViewersPane storyId={storyId} bump={bump} onCount={setCount}/> : <InsightsPane storyId={storyId}/>}
      </div>
    </aside>
  )
}

/* ---- owner: who may see it / reply / save -------------------------------------------------------------------------- */
const VIS = [['PUBLIC', 'Everyone'], ['FOLLOWERS_ONLY', 'Followers'], ['CLOSE_FRIENDS', 'Close friends'], ['ONLY_ME', 'Only me']]
const REPLY = [['EVERYONE', 'Everyone'], ['FRIENDS', 'Friends'], ['OFF', 'Off']]
export function PrivacySheet({ item, onChanged, onClose }) {
  const [vis, setVis] = React.useState(item.visibility || 'PUBLIC')
  const [rp, setRp] = React.useState(item.replyPolicy || 'EVERYONE')
  const [busy, setBusy] = React.useState(false)
  const save = async (body, rollback) => {
    setBusy(true)
    try { const r = await api.stories.patch(item.id, body); onChanged?.({ ...body, ...(r && typeof r === 'object' ? { visibility: r.visibility, replyPolicy: r.replyPolicy } : null) }); showToast('Saved') }
    catch (e) { rollback(); showToast(e?.status === 404 || e?.status === 405 ? 'Story privacy can’t be changed on this server yet' : 'Could not save', 'error') }
    finally { setBusy(false) }
  }
  const seg = (label, opts, value, set, field) => (
    <div className="pb-3 pt-1.5">
      <div className="mb-2 text-xs text-muted-foreground">{label}</div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {opts.map(([v, t]) => (
          <button type="button" key={v} role="radio" aria-checked={value === v} disabled={busy}
            className={cn('inline-flex h-11 items-center rounded-pill px-4 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 sm:h-9',
              value === v ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground hover:bg-accent')}
            onClick={() => { const prev = value; set(v); save({ [field]: v }, () => set(prev)) }}>{t}</button>
        ))}
      </div>
    </div>
  )
  return (
    <AppSheet title="Story privacy" detents={['fit']} initialDetent="fit" pauseHost onClose={onClose}>
      <div className="nb">
        {seg('Who can see this story', VIS, vis, setVis, 'visibility')}
        {seg('Who can reply', REPLY, rp, setRp, 'replyPolicy')}
      </div>
    </AppSheet>
  )
}

/* ---- viewer: the reply bar with the quick reactions ----------------------------------------------------------------- */
/**
 * Pause-while-typing is the PARENT's job (`onFocusChange`). Enter sends a reply; tapping an emoji reacts; the heart toggles
 * a HEART reaction. `disabledReason` replaces the field with the server's own reason (replies off / friends only).
 */
export function ReplyBar({ name, reaction, onReact, onSend, onFocusChange, disabledReason, inputRef }) {
  const tt = useStoryText()
  const [text, setText] = React.useState('')
  const [open, setOpen] = React.useState(false)
  const [sending, setSending] = React.useState(false)
  const send = async () => {
    const t = text.trim()
    if (!t || sending) return
    setSending(true)
    try { await onSend(t); setText(''); inputRef?.current?.blur() } finally { setSending(false) }
  }
  if (disabledReason) return <div className="sp-reply sp-reply-off rounded-card bg-scrim px-4 py-3 text-center text-sm text-overlay-foreground/90" role="note">{disabledReason}</div>
  return (
    <div className="sp-reply" data-sp-interactive>
      {open && (
        <div className="sp-reactions mb-2.5 flex justify-center gap-1.5" role="group" aria-label={tt('quickReactions')}>
          {REACTIONS.map(r => (
            <button type="button" key={r.name} aria-pressed={reaction === r.name} aria-label={r.label}
              className={cn('sp-react grid size-12 place-items-center rounded-full bg-scrim text-[1.625rem] leading-none outline-none transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring motion-reduce:hover:scale-100',
                reaction === r.name && 'on ring-2 ring-story-ring')}
              onClick={() => { onReact(r.name); setOpen(false) }}>{r.emoji}</button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <input ref={inputRef} dir="auto" value={text} maxLength={500}
          className="sp-reply-input h-12 min-w-0 flex-1 rounded-pill border border-overlay-foreground/50 bg-scrim px-4.5 text-lg text-overlay-foreground outline-none backdrop-blur-sm placeholder:text-overlay-foreground/80 focus-visible:border-overlay-foreground focus-visible:ring-2 focus-visible:ring-ring"
          placeholder={tt('replyTo', { name })} aria-label={tt('replyTo', { name })}
          onChange={e => setText(e.target.value)}
          onFocus={() => { setOpen(true); onFocusChange?.(true) }}
          onBlur={() => { setTimeout(() => { setOpen(false); onFocusChange?.(false) }, 150) }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); send() } else if (e.key === 'Escape') e.currentTarget.blur() }}/>
        {text.trim()
          ? <StageIconBtn icon="send" label={tt('sendReply')} disabled={sending} className="size-12 sm:size-12" onMouseDown={e => e.preventDefault()} onClick={send}/>
          : <StageIconBtn icon="heart" label={reaction ? tt('removeReaction') : tt('loveStory')} on={!!reaction} aria-pressed={!!reaction} className="size-12 sm:size-12"
              onMouseDown={e => e.preventDefault()} onClick={() => onReact(reaction ? null : 'HEART')}/>}
      </div>
    </div>
  )
}
