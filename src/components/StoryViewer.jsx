/* =========================================================
   Story viewer — full-screen 24h story playback (live).
   Loads an author's active stories, records views, shows the
   two-option poll if one is attached. Reuses .reels-view/.rv-*.

   MODERATION. `/stories/by-author/{id}` is one of only two read
   surfaces in the platform that hand an author their own held
   content back (canView carves the author out, everyone else
   silently loses the row), and the raw entity it returns still
   carries `moderationStatus`. So a held frame lands HERE, in
   the author's own viewer, wearing a badge — and can land
   nowhere else, which is why no guessing is involved: another
   person's held story is never in `items` to begin with.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon, Avatar, Verify, showToast } from './ui.jsx'
import { uiConfirm, uiPrompt } from './Dialog.jsx'
import { openReport } from './ReportDialog.jsx'
import { ModerationBadge, useHeldWatch } from './Moderation.jsx'
import { moderationState, isHeld, isModerationError, moderationText } from '../lib/moderation.js'
import { useAuth } from '../context/AuthContext.jsx'
import { api, adapters, assetUrl } from '../api/index.js'

function gradientFor(id = '') {
  const grads = [
    'linear-gradient(160deg,#00172f,#1f4e7e)', 'linear-gradient(160deg,#3e5570,#1f4e7e)',
    'linear-gradient(160deg,#426a5a,#5b7a67)', 'linear-gradient(160deg,#5c2f3a,#8a4a5b)',
    'linear-gradient(160deg,#463a5c,#6b5b8a)',
  ]
  let h = 0; for (let i = 0; i < String(id).length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return grads[h % grads.length]
}

// Voter list (author-only) — who picked each choice. Lazy-fetches both sides on open.
function VotersSheet({ poll, onClose }) {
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
    <div style={{ flex:1, minWidth:0 }}>
      <div className="muted text-xs" style={{ marginBottom:6 }}>{label}{list ? ` · ${list.length}` : ''}</div>
      {list == null ? <div className="muted text-xs">Loading…</div>
        : !list.length ? <div className="muted text-xs">No votes yet</div>
        : list.map(v => (
          <div key={v.id || v.handle} className="rail-row" style={{ padding:'6px 0' }}>
            <Avatar initials={v.initials} color={v.avc} size={28} src={v.profileImage}/>
            <div className="rail-info" style={{ minWidth:0 }}><div className="rail-sub" style={{ whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>@{v.handle}</div></div>
          </div>
        ))}
    </div>
  )
  return (
    <div className="overlay open" onClick={e => { if (e.target === e.currentTarget) onClose() }} style={{ zIndex:60 }}>
      <div className="modal" style={{ maxWidth:440, width:'92%' }} onClick={e => e.stopPropagation()}>
        <div className="phead" style={{ padding:'14px 16px 0' }}><h3 style={{ margin:0 }}>Votes</h3><button className="icon-btn" onClick={onClose}><Icon name="close" className="sm"/></button></div>
        <div style={{ display:'flex', gap:16, padding:16 }}>
          {col(poll.optionA, sides.A)}
          {col(poll.optionB, sides.B)}
        </div>
      </div>
    </div>
  )
}

// "Seen by" — author-only viewer list. Hydrates each viewerId into a user row.
// `bump` ticks on every live story_viewed (stream 4) so an OPEN sheet refetches
// as views land — no polling, and a closed sheet costs nothing.
function ViewersSheet({ storyId, bump = 0, onClose }) {
  const [list, setList] = React.useState(null)
  React.useEffect(() => {
    let alive = true
    api.stories.viewers(storyId).then(async rows => {
      const ids = [...new Set((rows?.content || rows || []).map(v => v.viewerId || v.id).filter(Boolean))].slice(0, 50)
      const users = await Promise.all(ids.map(id => api.users.get(id).catch(() => null)))
      if (alive) setList(users.filter(Boolean))
    }).catch(() => { if (alive) setList([]) })
    return () => { alive = false }
  }, [storyId, bump])
  return (
    <div className="overlay open" onClick={e => { if (e.target === e.currentTarget) onClose() }} style={{ zIndex:62 }}>
      <div className="modal" style={{ maxWidth:440, width:'92%' }} onClick={e => e.stopPropagation()}>
        <div className="phead" style={{ padding:'14px 16px 4px' }}>
          <h3 style={{ margin:0 }}><Icon name="eye" className="sm"/> Seen by{list ? ` ${list.length}` : ''}</h3>
          <button className="icon-btn" onClick={onClose}><Icon name="close" className="sm"/></button>
        </div>
        <div style={{ padding:'4px 16px 16px', maxHeight:'60vh', overflowY:'auto' }}>
          {list == null ? <div className="muted text-sm" style={{ padding:'12px 0' }}>Loading…</div>
            : !list.length ? <div className="muted text-sm" style={{ padding:'12px 0' }}>No views yet.</div>
            : list.map(v => (
              <div key={v.id} className="rail-row">
                <Avatar initials={v.initials} color={v.avc} size={38} src={v.profileImage}/>
                <div className="rail-info"><div className="rail-name"><b>{v.full}</b></div><div className="rail-sub">@{v.handle}</div></div>
              </div>
            ))}
        </div>
      </div>
    </div>
  )
}

// Author-only: archive the current story into a highlight (create new or pick one).
function AddToHighlightSheet({ storyId, authorId, onClose }) {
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
    <div className="overlay open" onClick={e => { if (e.target === e.currentTarget) onClose() }} style={{ zIndex:62 }}>
      <div className="modal" style={{ maxWidth:440, width:'92%' }} onClick={e => e.stopPropagation()}>
        <div className="phead" style={{ padding:'14px 16px 4px' }}><h3 style={{ margin:0 }}><Icon name="star" className="sm"/> Add to highlight</h3><button className="icon-btn" onClick={onClose}><Icon name="close" className="sm"/></button></div>
        <div style={{ padding:'4px 16px 16px', maxHeight:'60vh', overflowY:'auto' }}>
          <button className="rail-row" style={{ width:'100%', textAlign:'left' }} onClick={newHl}>
            <span className="ntf-tile" style={{ width:38, height:38, borderRadius:10, background:'#002147' }}><Icon name="compose" className="sm"/></span>
            <div className="rail-info"><div className="rail-name"><b>New highlight</b></div></div>
          </button>
          {hls == null ? <div className="muted text-sm" style={{ padding:'10px 0' }}>Loading…</div>
            : hls.map(h => (
              <button key={h.highlightId || h.id} className="rail-row" style={{ width:'100%', textAlign:'left' }} onClick={() => addTo(h.highlightId || h.id)}>
                <span className="ntf-tile" style={{ width:38, height:38, borderRadius:10, background: h.coverUrl ? `center/cover no-repeat url("${assetUrl(h.coverUrl)}")` : 'linear-gradient(160deg,#3e5570,#1f4e7e)' }}/>
                <div className="rail-info"><div className="rail-name"><b>{h.title}</b></div></div>
              </button>
            ))}
        </div>
      </div>
    </div>
  )
}

function PollWidget({ poll, isOwner, live }) {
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
    <div className="sv-poll">
      <div className="sv-poll-head"><Icon name="qna" className="xs"/><span>Poll</span></div>
      <div className="sv-poll-q">{poll.question}</div>
      <div className="sv-poll-opts">
        {opts.map(o => (
          <button
            key={o.side}
            className={'sv-poll-opt' + (s.mine === o.side ? ' mine' : '') + (reveal && o.win ? ' win' : '')}
            onClick={() => vote(o.side)}
            disabled={isOwner}
          >
            <span className="sv-poll-fill" style={{ width: reveal && votes ? `${o.pct}%` : '0%' }}/>
            <span className="sv-poll-label">
              <span className="sv-poll-txt">{s.mine === o.side && <Icon name="check" className="xs"/>}{o.label}</span>
              {reveal && <span className="sv-poll-pct">{o.pct}%</span>}
            </span>
          </button>
        ))}
      </div>
      {isOwner ? (
        <button className="sv-poll-foot" onClick={() => setShowVoters(true)}>
          <Icon name="users" className="xs"/>{votes ? `${votes} ${votes === 1 ? 'vote' : 'votes'} · view` : 'No votes yet · view'}
        </button>
      ) : s.mine ? (
        <div className="sv-poll-foot static"><Icon name="users" className="xs"/>{votes} {votes === 1 ? 'vote' : 'votes'}</div>
      ) : null}
      {showVoters && <VotersSheet poll={poll} onClose={() => setShowVoters(false)}/>}
    </div>
  )
}

/* StoryByAuthor rows → viewer items. Module-level so the initial load and
   every live reconcile (tray story_removed, stream-4 reconnect) map rows
   identically. When the story has media, the StoryEditor has already baked
   the text layers into the image — `textContent` is metadata for search/
   notifications, never a duplicate center caption. */
const mapStories = (rows) => (rows || []).map(r => ({
  id: r.storyId, type: r.storyType, visibility: r.visibility,
  bg: r.mediaUrl ? `#0b131d center/contain no-repeat url("${assetUrl(r.mediaUrl)}")` : gradientFor(r.storyId),
  mediaUrl: r.mediaUrl ? assetUrl(r.mediaUrl) : null,   // bare URL so the NEXT frame can be preloaded
  text: r.textContent || '',
  hasMedia: !!r.mediaUrl,
  time: adapters.timeAgo(r.createdAt),
  /* Carried through untouched so moderationState() can read it: "PENDING",
     "IN_REVIEW", or absent once the verdict lands. Absent also covers every
     row written before moderation existed, which is exactly right — no
     marker has always meant approved. */
  moderationStatus: r.moderationStatus || null,
}))

export function StoryViewer({ authorId, author, onClose }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const isOwner = !!user?.id && user.id === authorId
  const [items, setItems] = React.useState([])
  const [idx, setIdx] = React.useState(0)
  const [poll, setPoll] = React.useState(null)
  const [liveTally, setLiveTally] = React.useState(null)   // latest POLL_VOTE_CAST from the tray stream
  const [showViewers, setShowViewers] = React.useState(false)
  const [seenBump, setSeenBump] = React.useState(0)   // ticks (debounced) per live story_viewed → the open Seen-by sheet refetches
  const seenT = React.useRef(0)                       // trailing debounce — a viewer burst is ONE refetch, not one per event
  React.useEffect(() => () => clearTimeout(seenT.current), [])
  const pollRef = React.useRef(null)                  // current poll, for handlers that must name it without re-subscribing
  const [addHl, setAddHl] = React.useState(false)
  const [reporting, setReporting] = React.useState(false)   // holds the auto-advance while the report dialog is up
  const [loading, setLoading] = React.useState(true)
  /* Press-and-hold pause. `held` freezes the advance timer (below) and, via
     the .is-held class, the CSS progress fill. elapsedRef accumulates how much
     of the current frame has actually played so the timer resumes with the
     REMAINING time instead of a fresh 6s. */
  const [held, setHeld] = React.useState(false)
  const elapsedRef = React.useRef(0)
  const holdT = React.useRef(0)                 // long-press threshold timer (handler-scoped only)
  const suppressClick = React.useRef(false)     // a release after a hold must not also click
  const u = author || { full: 'Member', handle: 'member', initials: '··', avc: gradientFor(authorId) }

  /* Defined up here (not below the early returns) so the keyboard effect can
     use it directly instead of smuggling it through a ref. */
  const step = (d) => { const n = idx + d; if (n < 0) return; if (n >= items.length) { onClose(); return } setIdx(n) }

  /* Tray SSE: the author's live poll tallies (POLL_VOTE_CAST) — and, for
     EVERYONE, `story_removed` for this author: the per-story stream 4 is not
     emitted by the backend yet, so the tray event is the one live signal that
     a story died while we watch. Its payload names only the author, so the
     reconcile is a re-fetch of the authoritative list, never a guess. */
  React.useEffect(() => api.stories.trayStream({
    onPollVote: (ev) => { if (isOwner && ev?.pollId) setLiveTally(ev) },
    onStoryRemoved: (ev) => {
      if (String(ev?.authorId) !== String(authorId)) return
      api.stories.byAuthor(authorId).then(rows => setItems(mapStories(rows))).catch(() => {})
    },
  }), [isOwner, authorId])

  React.useEffect(() => {
    let alive = true
    api.stories.byAuthor(authorId).then(rows => {
      if (!alive) return
      setItems(mapStories(rows))
    }).catch(() => {}).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [authorId])

  const item = items[idx]

  /* This frame's moderation state, and whether to say so. The ownership test is
     belt-and-braces: a stranger's held story is never in `items` because the
     server refuses to serve the row at all, so `heldState` can only be
     non-'live' on my own list. */
  const heldState = moderationState(item)
  const showHeld = isOwner && isHeld(item)

  /* A hold clears silently — there is no moderation event on any stream and the
     "your content is live" bell only fires for content that actually waited —
     so while any of my frames is held the list re-reads itself on the STORY
     back-off (ceiling 15s, past which the backend fails OPEN and publishes it
     regardless). Re-mapping the rows is the whole update: the marker vanishes
     from the entity and the badge goes with it. */
  useHeldWatch(isOwner && items.some(isHeld), 'STORY',
    () => api.stories.byAuthor(authorId).then(rows => setItems(mapStories(rows))),
    /* Identity of the held SET: a second story going up while the first is
       still held must restart the back-off, not inherit a chain that may have
       already run out. */
    items.filter(isHeld).map(s => s.id ?? s.storyId).join(','))

  React.useEffect(() => {
    if (!item) return
    let alive = true
    api.stories.recordView(item.id).catch(() => {})
    setPoll(null)
    // getPoll only returns question/options — hydrate live tallies (results) and
    // my prior choice (vote/me) so the widget shows the true state, not 0/0.
    api.stories.getPoll(item.id).then(async p => {
      if (!alive || !p) return
      const [res, mine] = await Promise.allSettled([api.stories.results(p.pollId), api.stories.myVote(p.pollId)])
      const r = res.status === 'fulfilled' ? (res.value || {}) : {}
      const mv = mine.status === 'fulfilled' ? (mine.value || {}) : {}
      if (alive) setPoll({ ...p, voteA: r.voteA ?? 0, voteB: r.voteB ?? 0, myChoice: mv.choice ?? null })
    }).catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id])

  // Auto-advance like a real story tray (6s, synced with the .rv-progress bar).
  // Poll stories don't auto-advance so viewers have time to vote — and neither
  // does a story being reported: 6s is nowhere near long enough to pick a reason,
  // and advancing would pull the story out from under the open dialog.
  // A HELD frame (press-and-hold) pauses too: the cleanup below banks the time
  // already played, and the re-run after release schedules only the remainder.
  // The reset effect is declared FIRST so an idx change zeroes the bank AFTER
  // the outgoing timer's cleanup deposited into it.
  React.useEffect(() => { elapsedRef.current = 0 }, [idx])
  React.useEffect(() => {
    if (!item || poll || reporting || held) return
    const startedAt = Date.now()
    const t = setTimeout(() => {
      if (idx + 1 >= items.length) onClose()
      else setIdx(idx + 1)
    }, Math.max(250, 6000 - elapsedRef.current))
    return () => { clearTimeout(t); elapsedRef.current += Date.now() - startedAt }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, items.length, poll, reporting, held])

  /* Keyboard: ← / → step through frames, Esc closes. Stands down while any
     sub-sheet is up (voters / seen-by / highlight / report all render
     .overlay.open and own the keys then) or while focus is in a field. */
  React.useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented) return
      const t = e.target
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (document.querySelector('.overlay.open')) return
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') step(1)
      else if (e.key === 'ArrowLeft') step(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, items.length, onClose])

  /* Warm the NEXT frame's media while this one plays, so advancing paints from
     cache instead of flashing — the same trick as Reels' hidden .rv-preload.
     Videos are skipped: pulling a whole clip ahead of time is not a warm-up. */
  React.useEffect(() => {
    const next = items[idx + 1]
    if (next?.mediaUrl && next.type !== 'VIDEO') { const img = new Image(); img.src = next.mediaUrl }
  }, [idx, items])

  React.useEffect(() => { pollRef.current = poll }, [poll])

  /* Per-story live stream (stream 4) while THIS story is on screen — one
     socket per story, closed on advance/unmount by the effect cleanup.
     (Emit-side the backend currently sends only connected/heartbeat here —
     see storyStream's note — so today the tray subscription above carries
     removals; everything below lights up the moment the server wires its
     broadcasts, with the tray path staying idempotent beside it.)
     · a remote delete / TTL expiry mid-view SKIPS the dead story instead of
       leaving a ghost (the render guard snaps idx back when the shrink lands
       past the end, and closes only when nothing is left);
     · poll tallies move live for EVERY viewer — via setLiveTally, because
       PollWidget snapshots `poll` at mount and `live` is its only live
       channel. StoryRealtimeEvent spells the tallies pollVoteACount/BCount
       (the tray says voteA/voteB) — accept both, fall back to a ±1 from
       pollChoice when the counts are omitted;
     · the owner's open "Seen by" sheet refreshes as views land (debounced —
       a burst of viewers is one refetch). */
  React.useEffect(() => {
    const sid = item?.id
    if (!sid) return undefined
    let first = true
    return api.stories.storyStream(sid, {
      onConnected: () => {
        // Every RE-connect reconciles what the dead socket missed (§3). The
        // first connect skips — the [authorId] load just fetched this list.
        if (first) { first = false; return }
        api.stories.byAuthor(authorId).then(rows => setItems(mapStories(rows))).catch(() => {})
      },
      onRemoved: () => setItems(list => list.filter(x => x.id !== sid)),
      onPollVoted: (ev) => {
        if (!ev) return
        const cur = pollRef.current
        if (!cur) return
        const a = typeof ev.voteA === 'number' ? ev.voteA
          : typeof ev.pollVoteACount === 'number' ? ev.pollVoteACount
          : (ev.pollChoice === 'A' ? (cur.voteA || 0) + 1 : undefined)
        const b = typeof ev.voteB === 'number' ? ev.voteB
          : typeof ev.pollVoteBCount === 'number' ? ev.pollVoteBCount
          : (ev.pollChoice === 'B' ? (cur.voteB || 0) + 1 : undefined)
        if (a == null && b == null) return
        setPoll(p => p ? { ...p, voteA: a ?? p.voteA, voteB: b ?? p.voteB } : p)
        setLiveTally({ pollId: ev.pollId ?? cur.pollId, voteA: a ?? cur.voteA, voteB: b ?? cur.voteB })
      },
      onViewed: () => {
        if (!isOwner) return
        clearTimeout(seenT.current)
        seenT.current = setTimeout(() => setSeenBump(v => v + 1), 1200)
      },
    })
  }, [item?.id, isOwner, authorId])

  /* Every story gone (all deleted/expired, live or on load) → close — from an
     effect, never mid-render: a render-phase onClose is a parent setState
     during this component's render. */
  React.useEffect(() => { if (!loading && !items.length) onClose() }, [loading, items.length, onClose])

  if (loading) return <div className="reels-view is-story" style={{ display:'grid', placeItems:'center', color:'#fff' }}>Loading…<button className="rv-close" onClick={onClose} style={{ position:'absolute', top:18, right:22 }}><Icon name="close"/></button></div>
  if (!item) {
    /* A live shrink can land idx past the end (the last-position story died
       remotely while earlier ones remain) — snap back during render (React's
       sanctioned same-component pattern) instead of ejecting the viewer. */
    if (items.length) { setIdx(items.length - 1); return null }
    return null   // truly empty → the close effect above handles it
  }

  // Author-only delete (full backend cascade: story + poll tables + tray story_removed fan-out).
  const removeCurrent = async () => {
    if (!item) return
    const ok = await uiConfirm({ title:'Delete this story?', message:'This removes it for everyone, along with any poll on it. This cannot be undone.', confirmLabel:'Delete', danger:true, icon:'trash' })
    if (!ok) return
    const sid = item.id
    api.stories.remove(sid).then(() => showToast('Story deleted')).catch(() => showToast('Could not delete story'))
    window.dispatchEvent(new CustomEvent('ika:story-deleted', { detail: { storyId: sid } }))   // feed tray re-reads
    const remaining = items.filter(x => x.id !== sid)
    if (!remaining.length) { onClose(); return }
    setItems(remaining)
    setIdx(i => Math.min(i, remaining.length - 1))
  }

  return (
    <div className={'reels-view is-story' + (held ? ' is-held' : '')}>
      <div className="rv-top">
        <div className="rvm-author" style={{ margin:0 }}>
          <Avatar initials={u.initials} color={u.avc} size={36} src={u.profileImage}/>
          <div>
            <div className="rvm-name"><b>{u.full}</b>{u.verified && <Verify scholar={u.role === 'SCHOLAR'}/>}</div>
            <div className="rvm-time">{item.time} ago · {item.visibility?.toLowerCase?.() || 'public'}</div>
          </div>
        </div>
        {isOwner && <button className="rv-close" style={{ marginLeft:'auto' }} onClick={() => setAddHl(true)} title="Add to highlight" aria-label="Add to highlight"><Icon name="star"/></button>}
        {isOwner && <button className="rv-close" onClick={removeCurrent} title="Delete story" aria-label="Delete story"><Icon name="trash"/></button>}
        {!isOwner && item?.id && (
          <button className="rv-close" style={{ marginLeft:'auto' }} title="Report story" aria-label="Report story"
            onClick={async () => {
              setReporting(true)
              try { await openReport({ targetType:'STORY', targetId:item.id, targetLabel:'this story' }) }
              finally { setReporting(false) }
            }}>
            <Icon name="flag"/>
          </button>
        )}
        <button className="rv-close" onClick={onClose}><Icon name="close"/></button>
      </div>
      {addHl && <AddToHighlightSheet storyId={item.id} authorId={authorId} onClose={() => setAddHl(false)}/>}

      <div className="rv-progress">
        {items.map((_, i) => <i key={i} className={i < idx ? 'done' : i === idx ? 'cur' : ''}/>)}
      </div>

      <div className="rv-stage"
        /* Press-and-hold anywhere on the stage pauses playback (180ms
           threshold keeps ordinary taps as taps). The capture-phase click
           guard swallows the click a released hold would otherwise fire —
           without it, long-press over a tap zone or the reply pill would
           also activate it on release. */
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return
          suppressClick.current = false
          clearTimeout(holdT.current)
          holdT.current = setTimeout(() => { suppressClick.current = true; setHeld(true) }, 180)
        }}
        onPointerUp={() => { clearTimeout(holdT.current); setHeld(false) }}
        onPointerLeave={() => { clearTimeout(holdT.current); setHeld(false) }}
        onPointerCancel={() => { clearTimeout(holdT.current); setHeld(false) }}
        onClickCapture={(e) => {
          if (suppressClick.current) { suppressClick.current = false; e.preventDefault(); e.stopPropagation() }
        }}>
        {/* keyed per story → the page-turn animation replays on every step */}
        <div key={idx} className="rv-card">
          <div className="rv-bg" style={{ background: item.bg }}/>
          {/* Held: the frame keeps playing, it just stops pretending to be
              published. The plate is the shared .mod-veil, empty — the chip
              itself rides in .rv-meta below, in normal flow, because the foot
              of a story frame is already occupied (reply pill, poll sticker)
              and absolutely positioning a second thing into it would mean
              guessing pixel offsets that differ per breakpoint. */}
          {showHeld && <div className="mod-veil" aria-hidden="true"/>}
          {item.text && !item.hasMedia && <div className="rv-center">{item.text}</div>}
          {poll && (
            <div
              className={'sv-poll-wrap' + (poll.posX != null && poll.posY != null ? ' placed' : '')}
              style={poll.posX != null && poll.posY != null ? { left: `${poll.posX}%`, top: `${poll.posY}%` } : undefined}
            >
              <PollWidget poll={poll} isOwner={isOwner} live={liveTally}/>
            </div>
          )}
          <div className="rv-meta">
            {/* The chip and the one line that answers the question it raises.
                Above the foot control rather than over the picture: this is
                information about the frame, and the foot is where this viewer
                already keeps information about the frame. */}
            {showHeld && (
              <div style={{ marginBottom: 8 }}>
                <ModerationBadge state={heldState}/>
                <span style={{ display: 'block', marginTop: 5, fontSize: 12.5, lineHeight: 1.45, textShadow: '0 1px 3px rgba(0,0,0,.6)' }}>
                  Only you can see this story until it clears.
                </span>
              </div>
            )}
            {isOwner ? (
              <button className="rvm-sound" onClick={() => setShowViewers(true)}>
                <Icon name="eye" className="xs"/>Seen by — view
              </button>
            ) : (
              /* A REAL reply path: open (or reuse) the DM with the author —
                 createDirect is get-or-create on the backend, so this never
                 duplicates a thread. (The old stub toasted "Reply sent"
                 without sending anything.) */
              <div className="rvm-sound" onClick={async () => {
                try {
                  const convo = await api.chat.conversations.createDirect(authorId)
                  onClose?.()
                  if (convo?.id) navigate(`/chat/${convo.id}`)
                } catch { showToast('Could not open the conversation') }
              }}>
                <Icon name="send" className="xs"/>Reply to {u.full.split(' ')[0]}…
              </div>
            )}
          </div>
          {showViewers && <ViewersSheet storyId={item.id} bump={seenBump} onClose={() => setShowViewers(false)}/>}
        </div>
        <div className="rv-nav">
          <button onClick={() => step(-1)} disabled={idx === 0}><Icon name="chevup"/></button>
          <button onClick={() => step(1)}><Icon name="chevdown"/></button>
        </div>
      </div>
    </div>
  )
}
