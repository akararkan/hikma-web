/* =========================================================
   PostCard + PostMedia — presentational, live-data.
   Author comes from the adapter-attached `_author`.
   ========================================================= */
import React from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Icon, Verify, Avatar, MediaImage, linkify, fmt, showToast } from './ui.jsx'
import { MentionBox } from './MentionBox.jsx'
import { openShare } from './ShareSheet.jsx'
import { openReport } from './ReportDialog.jsx'
import { uiPrompt } from './Dialog.jsx'
import VoicePlate from './VoicePlate.jsx'
import { PlayableVideo } from './PlayableVideo.jsx'
import FileChip from './FileChip.jsx'
import { fileNameFromUrl } from '../lib/fileMeta.js'
import { ModerationAlert, ModerationBadge, useHeldWatch } from './Moderation.jsx'
import { authorOf } from '../lib/userView.js'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/index.js'
import { isHeld, isModerationError, moderationState, moderationText } from '../lib/moderation.js'

/* REPOST = a new post referencing the original (POST_API §6.1); self-repost
   allowed (§28). Optional caption. Shared by the card button + ⋯ menu. */
/* A repost IS a post, so its caption is scored like any other body: it can come
   back held (status PENDING_REVIEW — up, but visible to nobody but its author)
   or refused outright.

   The prompt therefore LOOPS, exactly as the reels rail does: a refusal
   re-opens it PRE-FILLED with the server's sentence above the field. uiPrompt
   resolves and unmounts, so without this the typed caption is destroyed by the
   very error that asks the author to reword it — and editing is the only way
   past a block. Verbatim sentence, no category, no offending phrase. */
async function doRepost(post) {
  let draft = ''
  let notice = null
  for (;;) {
    const caption = await uiPrompt({
      title:'Repost to your profile', label:'Add a note (optional)',
      placeholder:'Why is this worth sharing?', multiline:true, icon:'repost',
      confirmLabel:'Repost', initial: draft, message: notice,
    })
    if (caption === null) return                      // cancelled
    draft = caption
    try {
      const created = await api.posts.create({ postType: 'REPOST', visibility: 'PUBLIC', sharedPostId: post.id, textContent: caption || '', mediaUrls: [], mediaTypes: [] })
      const held = isHeld(created)
      showToast(held ? 'Reposted — being checked. Only you can see it until it clears.' : 'Reposted to your profile',
        held ? 'warn' : 'ok')
      return
    } catch (e) {
      if (!isModerationError(e)) { showToast('Could not repost', 'err'); return }
      notice = moderationText(e)
    }
  }
}

/* ⋯ menu — Copy link (anyone) + Edit/Delete (author-only, per the
   🟡 author-only rule on PATCH §6.4 / DELETE §6.5). Rendered through
   a portal into <body> so the post card's `overflow:hidden` (rounded
   media clip) and any ancestor transforms (`.rise` animation) cannot
   crop the dropdown. Position is computed from the trigger's bounding
   rect and flips above when room below is tight. */
function PostMenu({ post, owner, onEdit, onDelete }) {
  const [open, setOpen] = React.useState(false)
  const [pos, setPos] = React.useState(null)   // { top, right } in viewport coords
  const btnRef = React.useRef(null)
  const item = { display:'flex', alignItems:'center', gap:10, width:'100%', padding:'9px 12px', borderRadius:9, background:'transparent', color:'var(--ink)', fontSize:14, textAlign:'left', cursor:'pointer', border:0 }
  const author = authorOf(post)
  const canMute = !owner && !!post.author

  /* Mute only — never unmute. The menu has no cheap way to know the current
     state (the list is a separate GET and SocialStatusResponse has no mute
     flag), and POST /settings/privacy/muted/{id} is idempotent, so the row
     always tells the truth. Undoing lives on the profile and in Settings.
     What it promises is deliberately narrow — see UserProfilePage: the server
     keeps the muted LIST but nothing reads it at feed assembly yet. */
  const mute = () => {
    api.settings.privacy.muted.mute(post.author)
      .then(() => showToast(`Muted @${author.handle} — they are never told`))
      .catch(() => showToast('Could not mute', 'err'))
  }

  const itemCount = 2 + (owner ? 0 : 1) + (canMute ? 1 : 0) + (owner && onEdit ? 1 : 0) + (owner && onDelete ? 1 : 0)
  const ESTIMATED_H = 8 + 36 * itemCount   // padding + row count

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    const vh = window.innerHeight, gap = 6
    const below = vh - r.bottom
    const dropUp = below < ESTIMATED_H + gap && r.top > below
    setPos({
      top: dropUp ? Math.max(8, r.top - ESTIMATED_H - gap) : r.bottom + gap,
      right: Math.max(8, window.innerWidth - r.right),
    })
  }

  const toggle = (e) => {
    e.stopPropagation()
    if (open) { setOpen(false); return }
    place(); setOpen(true)
  }
  const close = () => setOpen(false)

  React.useEffect(() => {
    if (!open) return
    const reposition = () => place()
    window.addEventListener('scroll', reposition, true)
    window.addEventListener('resize', reposition)
    return () => {
      window.removeEventListener('scroll', reposition, true)
      window.removeEventListener('resize', reposition)
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const copyLink = () => {
    navigator.clipboard?.writeText(`${window.location.origin}/posts/${post.id}`).catch(() => {})
    showToast('Link copied'); close()
  }

  return (
    <div style={{ position:'relative' }}>
      <button ref={btnRef} className="icon-btn" onClick={toggle} aria-label="Post options" aria-haspopup="menu" aria-expanded={open}>
        <Icon name="more"/>
      </button>
      {open && pos && createPortal(
        <>
          <div onClick={close} style={{ position:'fixed', inset:0, zIndex:1000, background:'transparent' }}/>
          <div role="menu" style={{
            position:'fixed', top:pos.top, right:pos.right, zIndex:1001,
            minWidth:184, background:'var(--card)', border:'1px solid var(--line)',
            borderRadius:12, boxShadow:'0 14px 34px rgba(0,0,0,.28)', padding:4,
          }}>
            <button style={item} onClick={copyLink}><Icon name="link" className="sm"/>Copy link</button>
            <button style={item} onClick={() => { close(); doRepost(post) }}><Icon name="repost" className="sm"/>Repost</button>
            {canMute && <button style={item} title="Adds them to your muted list. Silent and one-way — they are never told, and nothing is unfollowed or blocked." onClick={() => { close(); mute() }}><Icon name="mute" className="sm"/>Mute @{author.handle}</button>}
            {!owner && <button style={item} onClick={() => { close(); openReport({ targetType:'POST', targetId:post.id, targetLabel:'this post' }) }}><Icon name="flag" className="sm"/>Report post</button>}
            {owner && onEdit && <button style={item} onClick={() => { close(); onEdit(post.id) }}><Icon name="compose" className="sm"/>Edit post</button>}
            {owner && onDelete && <button style={{ ...item, color:'var(--rose, #b3453e)' }} onClick={() => { close(); onDelete(post.id) }}><Icon name="close" className="sm"/>Delete post</button>}
          </div>
        </>,
        document.body
      )}
    </div>
  )
}

/* Full-screen image viewer — opens on tapping a post image. Arrow keys /
   on-screen chevrons cycle multi-image posts; click backdrop or Esc closes.
   Wheel / double-click zooms (up to 4×), dragging pans while zoomed, and a
   horizontal swipe at zoom 1 changes image. Portaled to <body>: the feed list
   uses content-visibility, whose paint containment would otherwise trap this
   position:fixed overlay inside the card. */
function Lightbox({ images, index, onClose }) {
  const [i, setI] = React.useState(index)
  const [zoom, setZoom] = React.useState(1)
  const [pan, setPan] = React.useState({ x: 0, y: 0 })
  const [dragging, setDragging] = React.useState(false)
  const drag = React.useRef(null)      // pointer origin + pan origin while panning
  const swipe = React.useRef(null)     // touch X origin at zoom 1
  const imgRef = React.useRef(null)
  /* URLs that failed to load — a moderator-deleted asset must render as the
     quiet placeholder, not the browser's broken glyph. Per-URL (not a flag) so
     stepping to the album's surviving photos still shows them. */
  const [deadUrls, setDeadUrls] = React.useState(() => new Set())

  React.useEffect(() => setI(index), [index])
  React.useEffect(() => { setZoom(1); setPan({ x: 0, y: 0 }) }, [i])
  React.useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowRight') setI(x => (x + 1) % images.length)
      else if (e.key === 'ArrowLeft') setI(x => (x - 1 + images.length) % images.length)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [images.length, onClose])
  /* Lock the page scroll behind the viewer for its lifetime. */
  React.useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  /* Wheel zoom needs a non-passive listener — React's onWheel can't preventDefault. */
  React.useEffect(() => {
    const el = imgRef.current
    if (!el) return
    const onWheel = (e) => {
      e.preventDefault()
      setZoom(z => {
        const next = Math.min(4, Math.max(1, z * (e.deltaY < 0 ? 1.18 : 1 / 1.18)))
        if (next === 1) setPan({ x: 0, y: 0 })
        return next
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  if (!images.length) return null
  const step = (d, e) => { e?.stopPropagation(); setI(x => (x + d + images.length) % images.length) }
  const toggleZoom = (e) => {
    e.stopPropagation()
    if (zoom > 1) { setZoom(1); setPan({ x: 0, y: 0 }) } else setZoom(2.2)
  }
  const onPointerDown = (e) => {
    if (zoom <= 1) return
    e.preventDefault(); e.stopPropagation()
    drag.current = { px: e.clientX, py: e.clientY, x: pan.x, y: pan.y }
    setDragging(true)
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = (e) => {
    if (!drag.current) return
    setPan({ x: drag.current.x + (e.clientX - drag.current.px), y: drag.current.y + (e.clientY - drag.current.py) })
  }
  const onPointerUp = () => { drag.current = null; setDragging(false) }
  const onTouchStart = (e) => { if (zoom === 1 && e.touches.length === 1) swipe.current = e.touches[0].clientX }
  const onTouchEnd = (e) => {
    if (swipe.current == null || zoom !== 1 || images.length < 2) { swipe.current = null; return }
    const dx = e.changedTouches[0].clientX - swipe.current
    swipe.current = null
    if (Math.abs(dx) > 48) step(dx < 0 ? 1 : -1)
  }

  return createPortal(
    <div className="lightbox" onClick={onClose} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <button className="lb-close" onClick={onClose} aria-label="Close"><Icon name="close"/></button>
      {images.length > 1 && <button className="lb-nav lb-prev" onClick={e => step(-1, e)} aria-label="Previous"><Icon name="chevleft"/></button>}
      {deadUrls.has(images[i])
        ? <span className="img-dead" role="img" aria-label="Image unavailable" onClick={e => e.stopPropagation()}>
            <Icon name="image"/><small>Image unavailable</small>
          </span>
        : <img ref={imgRef} src={images[i]} alt="" draggable={false}
            className={'lb-img' + (zoom > 1 ? ' is-zoomed' : '') + (dragging ? ' is-dragging' : '')}
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
            onClick={e => e.stopPropagation()}
            onDoubleClick={toggleZoom}
            onError={() => setDeadUrls(prev => new Set(prev).add(images[i]))}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove}
            onPointerUp={onPointerUp} onPointerCancel={onPointerUp}/>}
      {images.length > 1 && <button className="lb-nav lb-next" onClick={e => step(1, e)} aria-label="Next"><Icon name="chevright"/></button>}
      {images.length > 1 && <div className="lb-count">{i + 1} / {images.length}</div>}
    </div>,
    document.body
  )
}

/* Embed the ORIGINAL post under a repost (POST_ENGAGEMENT §4). Feed items
   don't carry sharedPostId, so resolve it from the full post when missing,
   then hydrate the original. Tapping opens the original. */
function RepostEmbed({ post }) {
  const navigate = useNavigate()
  const [orig, setOrig] = React.useState(undefined)   // undefined = loading, null = unavailable
  React.useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        let sid = post.sharedPostId
        if (!sid) { const full = await api.posts.get(post.id); sid = full.sharedPostId }
        if (!sid) { if (alive) setOrig(null); return }
        const o = await api.posts.get(sid)
        if (alive) setOrig(o)
      } catch { if (alive) setOrig(null) }
    })()
    return () => { alive = false }
  }, [post.id, post.sharedPostId])

  if (orig === undefined) return <div className="post-repost is-note"><p className="rp-body muted">Loading original…</p></div>
  if (!orig) return <div className="post-repost is-note"><p className="rp-body muted">Original post is unavailable.</p></div>
  const u = orig._author || authorOf(orig)
  const media = (orig.media || []).filter(x => x.url)
  const m = media[0]
  const extra = media.length - 1
  const isReel = orig.type === 'REEL'
  const isVoice = orig.type === 'VOICE_POST'
  const go = () => navigate(`/posts/${orig.id}`)
  return (
    <div
      className="post-repost"
      role="button"
      tabIndex={0}
      aria-label={`View the original post by ${u.full}`}
      onClick={go}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go() } }}
    >
      <div className="rp-head">
        <Avatar initials={u.initials} color={u.avc} size={20} src={u.profileImage}/>
        <span className="rp-name">{u.full}</span>
        {u.verified && <Verify scholar={u.role === 'SCHOLAR'}/>}
        <span className="rp-handle">@{u.handle}</span>
        <span className="rp-time">· {orig.time}</span>
        {/* names the box: this is the ORIGINAL a repost is carrying */}
        <Icon name="repost" className="rp-mark xs"/>
      </div>
      {orig.body && <p className="rp-body">{linkify(orig.body)}</p>}
      {isVoice ? (
        <span className="rp-chip"><Icon name="mic" className="xs"/>Voice note</span>
      ) : m && (
        /* The REAL media, not a tinted placeholder: an image shows itself, a
           video shows its poster (or its own first frame via preload=metadata
           when no poster exists). Play/Reel badges + a +N flag for albums. */
        <div className="rp-media" style={{ aspectRatio: m.ratio || '16/10' }}>
          {m.type === 'VIDEO'
            ? <video className="rp-thumb" src={m.url} poster={m.poster || undefined} preload="metadata" muted playsInline tabIndex={-1} aria-hidden="true"/>
            : <MediaImage className="rp-thumb" src={m.url} loading="lazy"/>}
          {m.type === 'VIDEO' && <span className="rp-play" aria-hidden="true"><Icon name="play"/></span>}
          {isReel && <span className="rp-flag"><Icon name="reels" className="xs"/>Reel</span>}
          {extra > 0 && <span className="rp-more">+{extra}</span>}
        </div>
      )}
    </div>
  )
}

/* Voice post → VoicePlate, the mobile app's navy waveform card ported to web
   (the user asked for the two surfaces to match; the OrbitPlayer ring player
   this replaced still lives in OrbitPlayer.jsx). The wrapper supplies what
   the call site owes it: feed items arrive without the audio URL, so it is
   resolved on mount; the placeholder keeps the plate's exact footprint while
   that resolves, so the card doesn't jump. */
function VoicePostOrbit({ post }) {
  const [url, setUrl] = React.useState(post.audioUrl || null)
  React.useEffect(() => {
    if (post.audioUrl) { setUrl(post.audioUrl); return undefined }
    let alive = true
    api.posts.get(post.id).then(p => { if (alive && p?.audioUrl) setUrl(p.audioUrl) }).catch(() => {})
    return () => { alive = false }
  }, [post.id, post.audioUrl])
  return (
    <div style={{ margin: '0 16px 14px' }}>
      <VoicePlate src={url} seed={url || post.id}/>
    </div>
  )
}

/* Single-image posts: the photo renders at its own aspect ratio — never
   cropped, never stretched — capped in height so tall portraits stay readable. */
function NaturalImage({ src, label, onOpen }) {
  return (
    <div className="pm-cell pm-natural" data-label={label}>
      <MediaImage src={src} loading="lazy" onClick={onOpen} style={{ width: '100%' }}/>
    </div>
  )
}

function PostMedia({ post, onOpenReel, onOpenImage }) {
  if (post.type === 'VOICE_POST') {
    return <VoicePostOrbit post={post}/>
  }
  if (post.type === 'REPOST') {
    return <RepostEmbed post={post}/>
  }
  // REEL → a tappable cover that opens the full-screen reels viewer for THIS reel
  if (post.type === 'REEL' && post.media?.length) {
    const m = post.media[0]
    return (
      <figure className="pc-plate">
      <div className="post-media count-1">
        <button className="pm-cell pm-reel" onClick={onOpenReel} aria-label="Watch reel">
          {/* A PHOTO reel has no clip to frame — handing its image to the video
              player would render a broken <video>. It is a cover, so show it. */}
          {m.url && m.type === 'IMAGE'
            ? <MediaImage className="pm-reel-cover" src={m.url} loading="lazy"/>
            : m.url
              ? <PlayableVideo src={m.url} poster={m.poster} muted controls={false} autoPlay={false} className="pm-reel-cover" wrapperClassName="pm-reel-video" style={{ borderRadius:0 }} modal />
              : <span className="pm-reel-bg" style={{ background: m.bg }}/>}
          <span className="pm-play"><Icon name="play" className="lg"/></span>
          <span className="pm-reel-badge"><Icon name="reels" className="xs"/>Reel</span>
        </button>
      </div>
      </figure>
    )
  }
  if (post.media?.length) {
    /* Generic file attachments (backend types them OTHER) get the shared
       FileChip row under the visual grid — same renderer as chat bubbles. */
    const docs = post.media.filter(m => m.type === 'OTHER' && m.url)
    const visuals = post.media.filter(m => !docs.includes(m))
    return (
      <figure className="pc-plate">
      {!!visuals.length && (
      <div className={'post-media count-' + visuals.length}>
        {visuals.map((m, i) => (
          m.type === 'VIDEO' && m.url ? (
            <div key={i} className="pm-cell" style={{ aspectRatio: m.ratio || '16/10', background:'#000' }}>
              <PlayableVideo src={m.url} poster={m.poster} controls preload="metadata" style={{ width:'100%', height:'100%', objectFit:'cover', display:'block' }} modal />
            </div>
          ) : m.type === 'IMAGE' && m.url && visuals.length === 1 ? (
            <NaturalImage key={i} src={m.url} label={m.label} onOpen={() => onOpenImage(m.url)}/>
          ) : (
            <div key={i} className="pm-cell ph-bg" data-label={m.label} style={{ background: m.bg, aspectRatio: m.ratio || '16/10', cursor: m.type === 'IMAGE' && m.url ? 'zoom-in' : undefined }}
              onClick={m.type === 'IMAGE' && m.url ? () => onOpenImage(m.url) : undefined}>
              {m.type === 'VIDEO' && <button className="pm-play"><Icon name="play"/></button>}
            </div>
          )
        ))}
      </div>
      )}
      {!!docs.length && (
        <div className="pc-files">
          {docs.map((m, i) => (
            <FileChip key={`f${i}`} name={m.fileName || fileNameFromUrl(m.url)} href={m.url}/>
          ))}
        </div>
      )}
      </figure>
    )
  }
  return null
}

/* "Suggested for you" — the ranked feed's EXPLORE slice (guide §2).
   These are the ~5-10% of the page from authors the viewer does NOT follow, so
   the caption is not decoration: without it the row reads as "someone I
   follow posted this", which is the one thing it is not. Just the label —
   the Follow button itself renders on the author row (ExploreFollowBtn),
   same line as the avatar/name, not up here. */
function ExploreCaption() {
  return (
    <div className="pc-src">
      <Icon name="trending" className="xs"/>
      <span>Suggested for you</span>
    </div>
  )
}

/* The EXPLORE slice's Follow button, rendered inline on the author row
   (.pc-head) next to the avatar/name — not on the "Suggested for you"
   caption above it, so the action sits on the same line as the profile
   it acts on.

   Follow state starts at false BY CONSTRUCTION — an EXPLORE candidate is
   filtered server-side to non-followed authors — so nothing is fetched to seed
   it, and a failed call rolls the button back rather than lying. */
function ExploreFollowBtn({ authorId, authorName }) {
  const [following, setFollowing] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  if (!authorId) return null
  const toggle = (e) => {
    e.stopPropagation()
    if (busy) return
    const next = !following
    setFollowing(next); setBusy(true)
    ;(next ? api.users.follow(authorId) : api.users.unfollow(authorId))
      .then(() => showToast(next ? `Following ${authorName}` : `Unfollowed ${authorName}`))
      .catch(() => { setFollowing(!next); showToast('Could not update following') })
      .finally(() => setBusy(false))
  }
  return (
    <button className={'btn btn-sm pc-follow ' + (following ? 'btn-secondary' : 'btn-primary')} disabled={busy} onClick={toggle}>
      {following ? 'Following' : 'Follow'}
    </button>
  )
}

/**
 * @param {boolean} [inlineComments=true] — whether the comment button expands
 *   this card's OWN thread. False on a surface that already renders the full
 *   thread below the card (the post detail page): there, expanding would put a
 *   second comment list and a second composer on screen, and a reply typed in
 *   the wrong one silently lands in a list the reader is not looking at. With
 *   it off the button becomes a jump to the real thread via `onOpenComments`.
 * @param {(post:object)=>void} [onModerationCleared] — fired once with the fresh
 *   post when a moderation hold on it resolves. The card re-checks the hold
 *   itself (see below), so a page that renders its own banner from the same post
 *   subscribes here rather than running a second poller against the same id.
 */
export function PostCard({ post, onLike, onSave, index = 0, onOpenComments, owner = false, onEdit, onDelete, observeView = true, inlineComments = true, onModerationCleared, reelScope }) {
  const [shares, setShares] = React.useState(post.shares)
  const u = authorOf(post)
  const { user } = useAuth() || {}

  /* ---- moderation: the author's own view of a held post -------------------
     A held post is a normal post that nobody but its author can see. It never
     comes back from a list endpoint — not even the author's own profile or home
     feed — so the only copy in the app is the one the composer handed straight
     to the feed, carrying `status: "PENDING_REVIEW"` from the create response.
     This card is therefore the only place that state can be shown at all.

     `owner` is passed by the surfaces that know (feed, profile, post page) but
     not by all of them, so authorship is also derived the way the rest of the
     app derives it — the signed-in user's id against post.author.

     Nothing pushes when a hold clears: there is no realtime moderation event
     anywhere, and the "your content is live" bell fires only for content that
     actually waited. So the card re-reads GET /posts/{id} on the back-off
     schedule until the verdict lands, and takes the STATUS alone off that read
     — the parent owns this row's counters and viewer flags (delta-maintained,
     with likes/saves possibly in flight), and swapping the whole object in
     would clobber them. */
  const [modStatus, setModStatus] = React.useState(null)   // status observed by the re-check
  /* The parent's word wins whenever it changes: an edit can push an already
     cleared post back into review, and a stale local "PUBLISHED" would hide it. */
  React.useEffect(() => { setModStatus(null) }, [post.status])
  const mine = owner || (!!user?.id && post.author === user.id)
  const modState = moderationState({ status: modStatus || post.status })
  const flagged = mine && modState !== 'live'              // held OR removed — either way it is not public
  const watching = flagged && modState !== 'removed'       // a verdict is still coming
  useHeldWatch(watching, 'POST', async () => {
    const fresh = await api.posts.get(post.id)
    if (!fresh?.status) return
    setModStatus(fresh.status)
    if (!isHeld(fresh)) {
      onModerationCleared?.(fresh)
      /* Nothing pushes a verdict and the "your content is live" bell only
         fires for content that actually waited on a human — so this watch is
         the one place the author can be told the badge flipped. */
      if (moderationState(fresh) === 'live') showToast('Your post is live — everyone can see it now.')
    }
  })
  const navigate = useNavigate()
  const goAuthor = () => post.author && navigate(`/u/${post.author}`)
  /* Long captions collapse to ~7 lines behind "See more". Decided from the
     text itself (length / newlines) rather than by measuring the rendered
     box: cards further down the list sit inside content-visibility-skipped
     subtrees where clientHeight reads 0, so a measurement there would lie. */
  const longBody = !!post.body && (post.body.length > 560 || post.body.split('\n').length > 8)
  const [expanded, setExpanded] = React.useState(false)
  const [lightbox, setLightbox] = React.useState(null)
  const imgs = React.useMemo(() => (post.media || []).filter(m => m.type === 'IMAGE' && m.url).map(m => m.url), [post.media])
  const openImage = (url) => setLightbox(Math.max(0, imgs.indexOf(url)))
  /* A reel opened from a profile grid stays inside that profile's reels
     (`?by=` — see ReelsPage); from the feed it opens on top of discover. */
  const openReel = () => navigate(reelScope === 'author' && post.author ? `/reels/${post.id}?by=${encodeURIComponent(post.author)}` : `/reels/${post.id}`)

  // Record a view once the card is meaningfully visible (≥50% for ~1s),
  // then seed the count from the authoritative viewCount (POST_ENGAGEMENT §2).
  // Views render as a quiet muted line above the action buttons.
  const [views, setViews] = React.useState(post.views || 0)
  React.useEffect(() => { setViews(post.views || 0) }, [post.views])
  const cardRef = React.useRef(null)
  const viewedRef = React.useRef(false)
  React.useEffect(() => {
    if (!observeView) return
    const el = cardRef.current
    if (!el || viewedRef.current) return
    let timer
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && e.intersectionRatio >= 0.5) {
        timer = setTimeout(() => {
          if (viewedRef.current) return
          viewedRef.current = true; io.disconnect()
          api.posts.recordView(post.id).then(r => { if (r?.viewCount != null) setViews(r.viewCount) }).catch(() => {})
        }, 1000)
      } else clearTimeout(timer)
    }, { threshold: [0, 0.5, 1] })
    io.observe(el)
    return () => { clearTimeout(timer); io.disconnect() }
  }, [post.id, observeView])

  // Inline comments + comment reactions — expand under the card (lazy-loaded).
  const [showC, setShowC] = React.useState(false)
  const [comments, setComments] = React.useState(null)     // null = not loaded yet
  const [cText, setCText] = React.useState('')
  const [cBusy, setCBusy] = React.useState(false)
  const [cErr, setCErr] = React.useState(null)             // moderation refusal on the comment box
  const [cCount, setCCount] = React.useState(post.comments || 0)
  React.useEffect(() => { setCCount(post.comments || 0) }, [post.comments])
  const toggleComments = () => {
    /* The page owns the thread — hand off instead of growing a second one. */
    if (!inlineComments) { onOpenComments?.(post.id); return }
    setShowC(s => !s)
    if (comments == null) api.posts.comments(post.id, { pageSize: 20 }).then(r => setComments(r || [])).catch(() => setComments([]))
  }
  /* Comments are scored like everything else, but their response carries NO
     moderation marker of any kind: CommentResponse has no status field and the
     mapper writes none, so a held comment is byte-identical to a cleared one.
     There is deliberately no badge here — guessing would mark clean comments as
     "Checking…" — and nothing is lost by staying quiet: the server's read filter
     carves the author out, so we keep seeing our own comment in the list either
     way. The refusal is the half the wire DOES tell us, and it renders inline
     next to the box (below) with the draft untouched. */
  const postComment = () => {
    const v = cText.trim(); if (!v || cBusy) return
    setCBusy(true); setCErr(null)
    api.posts.addComment(post.id, { text: v })
      .then(saved => { setComments(cs => [saved, ...(cs || [])]); setCText(''); setCCount(n => n + 1) })
      .catch(e => { if (isModerationError(e)) setCErr(e); else showToast('Could not post comment', 'err') })
      .finally(() => setCBusy(false))
  }
  const reactComment = (cid) => {
    const flip = () => setComments(cs => (cs || []).map(c => c.id === cid ? { ...c, liked: !c.liked, likes: (c.likes || 0) + (c.liked ? -1 : 1) } : c))
    flip(); api.posts.toggleCommentReaction(post.id, cid).catch(flip)
  }

  return (
    <article ref={cardRef} className={'post-card rise' + (post.source === 'EXPLORE' ? ' is-explore' : '') + (flagged ? ' mod-held' : '')} style={{ animationDelay: `${index * 60}ms` }}>
      {post.source === 'EXPLORE' && <ExploreCaption/>}
      <header className="pc-head">
        <span role="button" onClick={goAuthor} style={{ cursor:'pointer' }}>
          <Avatar initials={u.initials} color={u.avc} size={40} src={u.profileImage}/>
        </span>
        <div className="pc-who">
          <div className="pc-line" role="button" onClick={goAuthor} style={{ cursor:'pointer' }}>
            <b>{u.full}</b>
            {u.verified && <Verify scholar={u.role === 'SCHOLAR'}/>}
          </div>
          <div className="pc-meta">
            <span>{u.role === 'SCHOLAR' ? 'Scholar' : u.role === 'RESEARCHER' ? 'Researcher' : 'Member'}</span>
            <span className="pc-dot"/>
            <span className="pc-handle" role="button" onClick={goAuthor} style={{ cursor:'pointer' }}>@{u.handle}</span>
            {/* On the meta line rather than in .pc-side: that row wraps and this
                one does not, so a chip up there would squeeze the time and the
                ⋯ menu on a narrow card. Only the author ever sees it. */}
            {flagged && <ModerationBadge state={modState}/>}
          </div>
        </div>
        {post.source === 'EXPLORE' && <ExploreFollowBtn authorId={post.author} authorName={u.full}/>}
        <div className="pc-side">
          <span className="pc-time">{post.time}</span>
          <Icon name={post.visibility === 'PUBLIC' ? 'globe' : post.visibility === 'FOLLOWERS' ? 'users' : 'lock'} className="xs"/>
          <PostMenu post={post} owner={owner} onEdit={onEdit} onDelete={onDelete}/>
        </div>
      </header>

      {post.body && (
        <div className={'pc-body' + (longBody && !expanded ? ' is-clamped' : '')} dir="auto">{linkify(post.body)}</div>
      )}
      {longBody && (
        <button className="pc-more" onClick={() => setExpanded(x => !x)} aria-expanded={expanded}>
          {expanded ? 'See less' : 'See more'}
        </button>
      )}
      {post.location && (
        <div className="pc-loc"><Icon name="pin" className="xs"/>{post.location}</div>
      )}

      <PostMedia post={post} onOpenReel={openReel} onOpenImage={openImage}/>

      {/* Nobody can like, comment on, repost or share what nobody can see, so
          while the post is held every engagement affordance is genuinely dead.
          They stay in the DOM (aria-disabled + disabled, dimmed by .mod-off)
          rather than being removed, so the row does not reflow under the
          reader's finger the moment the verdict lands. */}
      <div className={'pc-actions' + (flagged ? ' mod-off' : '')}>
        <button className={'pca ' + (post.liked ? 'on' : '')} onClick={() => onLike?.(post.id)} aria-label="Like" disabled={flagged} aria-disabled={flagged}>
          {/* keyed on the value: a change remounts the number and plays the
              brief rise-in, so likes tick instead of snapping */}
          <Icon name="heart"/><span key={post.likes} className="pca-n">{fmt(post.likes)}</span>
        </button>
        <button className={'pca ' + (showC ? 'active' : '')} onClick={toggleComments} disabled={flagged} aria-disabled={flagged}>
          <Icon name="comment"/><span key={cCount} className="pca-n">{fmt(cCount)}</span>
        </button>
        <button className="pca" onClick={() => doRepost(post)} aria-label="Repost" disabled={flagged} aria-disabled={flagged}>
          <Icon name="repost"/>
        </button>
        <button className="pca" disabled={flagged} aria-disabled={flagged}
          onClick={() => openShare({ kind:'post', id:post.id, title: post.body ? post.body.slice(0, 90) : 'this post', count: shares, onShared: setShares })}>
          <Icon name="share"/><span>Share</span>
        </button>
        {views > 0 && (
          <span className="pc-views" title={`${fmt(views)} views`}><Icon name="eye" className="xs"/><span>{fmt(views)}</span></span>
        )}
        <button className={'pca pca-end ' + (post.saved ? 'saved' : '')} onClick={() => onSave?.(post.id)} disabled={flagged} aria-disabled={flagged}>
          <Icon name="bookmark"/><span>Save</span>
        </button>
      </div>

      {showC && (
        <div className="pc-comments t-stagger">
          <div className="pc-clabel">Comments — {fmt(cCount)}</div>
          {comments == null ? <div className="muted text-sm" style={{ padding:'10px 2px' }}>Loading comments…</div>
            : !comments.length ? <div className="muted text-sm" style={{ padding:'10px 2px' }}>No comments yet — be the first.</div>
            : comments.map(c => {
              const cu = authorOf(c)
              return (
                <div key={c.id} className="cmt">
                  <span role="button" style={{ cursor:'pointer' }} onClick={() => c.author && navigate(`/u/${c.author}`)}>
                    <Avatar initials={cu.initials} color={cu.avc} size={32} src={cu.profileImage}/>
                  </span>
                  <div className="cmt-col">
                    <div className="cmt-bubble">
                      <div className="cmt-name"><b>{cu.full}</b>{cu.verified && <Verify scholar={cu.role === 'SCHOLAR'}/>}</div>
                      <p>{linkify(c.body)}</p>
                    </div>
                    <div className="cmt-meta">
                      <button onClick={() => reactComment(c.id)} style={c.liked ? { color:'var(--rubric)' } : undefined}>
                        <Icon name="heart" className="xs" style={c.liked ? { fill:'var(--rubric)', stroke:'var(--rubric)' } : undefined}/>{c.likes || 0}
                      </button>
                      <button onClick={() => onOpenComments?.(post.id)}>Reply</button>
                      <span className="cmt-when">{c.time}</span>
                    </div>
                  </div>
                </div>
              )
            })}
          {comments && cCount > comments.length && (
            <button className="pc-viewall" onClick={() => onOpenComments?.(post.id)}>View all {fmt(cCount)} comments</button>
          )}
          <div className="cmt-box">
            <MentionBox className="field" placeholder="Write a comment…" value={cText}
              onChange={e => { setCErr(null); setCText(e.target.value) }}
              onKeyDown={e => { if (e.key === 'Enter') postComment() }}/>
            <button className="icon-btn tint" disabled={cBusy || !cText.trim()} onClick={postComment} aria-label="Post comment"><Icon name="send" className="sm"/></button>
          </div>
          {/* Inline under the box that produced it, never a toast: the refusal
              is the only guidance the server gives and a 3.6s pill takes it
              away before it can be read. The draft stays in the input (it is
              only cleared on success), so editing is a live option — which is
              the sole way past a block. */}
          <ModerationAlert error={cErr} onRetry={postComment} onDismiss={() => setCErr(null)}/>
        </div>
      )}

      {lightbox !== null && <Lightbox images={imgs} index={lightbox} onClose={() => setLightbox(null)}/>}
    </article>
  )
}
