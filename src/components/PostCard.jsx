/* =========================================================
   PostCard + PostMedia — presentational, live-data.
   Author comes from the adapter-attached `_author`.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon, Verify, Avatar, MediaImage, linkify, fmt, showToast, pressKey } from './ui.jsx'
import { MentionBox } from './MentionBox.jsx'
import { openShare } from './ShareSheet.jsx'
import { openReport } from './ReportDialog.jsx'
import { uiPrompt } from './Dialog.jsx'
import VoicePlate from './VoicePlate.jsx'
import { PlayableVideo } from './PlayableVideo.jsx'
import FileChip from './FileChip.jsx'
import OptimizedImage from './OptimizedImage.jsx'
import WithheldMedia from './WithheldMedia.jsx'
import MediaLayoutView from './media/MediaLayoutView.jsx'

import MediaViewer from './media/MediaViewer.jsx'
import { toViewerItems } from '../lib/mediaLayout.js'
import { fileNameFromUrl } from '../lib/fileMeta.js'
import { reelPreloadFor } from '../lib/create/shareAsReel.js'
import { ModerationAlert, ModerationBadge, useHeldWatch } from './Moderation.jsx'
import { authorOf } from '../lib/userView.js'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/index.js'
import { stateAfterAction, isFollowingState } from '../lib/followState.js'
import { pt } from '../lib/privacyStrings.js'
import { isHeld, isModerationError, moderationState, moderationText } from '../lib/moderation.js'
import { ReactionButton } from './feed/ReactionButton.jsx'
import { setPostLike, setPostReaction, withReaction } from '../lib/postLikes.js'
import { requireAccount } from '../lib/guest/requireAccount.js'
import { SocialContextBar } from './feed/SocialContextBar.jsx'
import { FeaturedComments } from './feed/FeaturedComments.jsx'
import { openWhySeeing, openReactors, openNotInterested } from './feed/feedDialogBus.js'
import { isFired } from './feed/reactions.js'
import { FireHeart } from './feed/FireHeart.jsx'
import { CardMenu, CardMenuItem, CardMenuSeparator } from './feed/CardMenu.jsx'
import { Button } from '@/components/ui/button'
import { useImpressionRef } from '../lib/feedImpressions.js'
import { PostText } from './PostText.jsx'
import { CLAMP_LINES } from '../lib/postText.js'
import { CommentSort } from './nibras/CommentSort.jsx'
import { readCommentOrder, rememberCommentOrder, sortRequest, keepOwnComments } from '../lib/commentSort.js'
import { usePostText } from '../lib/postStrings.js'
import { LimitedText } from './textmod/LimitedText.jsx'
import { ModeratedText } from './textmod/ModeratedText.jsx'
import { moderatedSubmit } from '../lib/textmod/check.js'
import { usePostOwnerActions } from '../lib/postActions/usePostActions.js'
import { postMenuPlan } from '../lib/postActions/policy.js'
import { usePostActionText } from '../lib/postActionStrings.js'
import { canEditContent } from '../lib/roles.js'
import { EditedLabel } from './postActions/EditedLabel.jsx'
import { CommentMenu } from './postActions/CommentMenu.jsx'
import { askAlert } from '../lib/postActions/alerts.js'

const ALBUM_LAYOUT = { mode: 'CAROUSEL', frameMode: 'FIRST' }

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
   🟡 author-only rule on PATCH §6.4 / DELETE §6.5). A shadcn DropdownMenu (feed/CardMenu.jsx): it is portalled, so
   nothing on the row can crop it, and placement, Escape, arrow keys and focus return are Radix's. */
/* The visitor's menu: the link, and the two account actions that open the gate (mute, report). Nothing else is drawn. */
function GuestPostMenu({ post }) {
  const t = usePostText()
  const author = authorOf(post)
  const opener = () => (document.activeElement instanceof HTMLElement ? document.activeElement : undefined)
  const copyLink = () => {
    navigator.clipboard?.writeText(`${window.location.origin}/posts/${post.id}`).catch(() => {})
    showToast('Link copied')
  }
  return (
    <CardMenu label={t('options') || 'Post options'}>
      <CardMenuItem icon="link" onSelect={copyLink}>Copy link</CardMenuItem>
      {post.author && <CardMenuItem icon="mute" onSelect={() => requireAccount('mute', { kind: 'profile', id: String(post.author) }, { opener: opener() })}>Mute <bdi dir="ltr">@{author.handle}</bdi></CardMenuItem>}
      <CardMenuItem icon="flag" onSelect={() => requireAccount('report', { kind: 'post', id: String(post.id) }, { opener: opener() })}>Report post</CardMenuItem>
    </CardMenu>
  )
}

function PostMenu({ post, feedCtx }) {
  const t = usePostText()
  const pa = usePostActionText()
  const { owner, edit, remove } = usePostOwnerActions(post)   // the ONE owner rule: author only, never a guest (lib/postActions/policy.js)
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

  /* Feed v2 controls — only on a card the v2 feed composed (it carries `_story`). */
  const story = post._story
  const feedOn = !!feedCtx && !!story && !owner
  const friendActor = feedOn ? story.social?.actors?.[0] : null

  const copyLink = () => {
    navigator.clipboard?.writeText(`${window.location.origin}/posts/${post.id}`).catch(() => {})
    showToast('Link copied')
  }

  /* One plan decides the rows and their order (policy.js): the owner gets Edit first and Delete last behind a separator and
     no Report / Mute on their own post; everybody else never sees Edit or Delete. */
  const plan = postMenuPlan({ owner, canMute, feedOn: feedOn && !!(feedCtx && story) })
  const row = (r, i) => {
    switch (r.id) {
      case 'edit': return <CardMenuItem key={r.id} icon="edit" data-menu="edit" onSelect={edit}>{pa('post.edit')}</CardMenuItem>
      case 'delete': return <CardMenuItem key={r.id} icon="trash" danger data-menu="delete" onSelect={remove}>{pa('post.delete')}</CardMenuItem>
      case 'separator': return <CardMenuSeparator key={`sep${i}`}/>
      case 'whySeeing': return <CardMenuItem key={r.id} icon="info" onSelect={() => openWhySeeing({ postId: post.id, onFeedback: feedCtx.onFeedback })}>Why am I seeing this?</CardMenuItem>
      case 'moreLikeThis': return <CardMenuItem key={r.id} icon="sparkle" onSelect={() => feedCtx.moreLikeThis?.(post)}>More like this</CardMenuItem>
      case 'showFewer': return <CardMenuItem key={r.id} icon="minus" onSelect={() => feedCtx.showFewer?.(post)}>Show fewer like this</CardMenuItem>
      case 'hide': return <CardMenuItem key={r.id} icon="eyeoff" onSelect={() => feedCtx.hide?.(post)}>Hide this post</CardMenuItem>
      case 'notInterested': return <CardMenuItem key={r.id} icon="close" onSelect={() => openNotInterested({ post, surface: feedCtx.surface, onDone: feedCtx.onFeedback, onUndone: feedCtx.onUndone })}>Not interested…</CardMenuItem>
      case 'muteFriend': return friendActor ? <CardMenuItem key={r.id} icon="mute" onSelect={() => feedCtx.muteFriend?.(friendActor)}>Mute {friendActor.name.split(' ')[0]}’s activity</CardMenuItem> : null
      case 'copyLink': return <CardMenuItem key={r.id} icon="link" onSelect={copyLink}>Copy link</CardMenuItem>
      case 'repost': return <CardMenuItem key={r.id} icon="repost" onSelect={() => doRepost(post)}>Repost</CardMenuItem>
      case 'mute': return <CardMenuItem key={r.id} icon="mute" title="Adds them to your muted list. Silent and one-way — they are never told, and nothing is unfollowed or blocked." onSelect={mute}>Mute <bdi dir="ltr">@{author.handle}</bdi></CardMenuItem>
      case 'report': return <CardMenuItem key={r.id} icon="flag" onSelect={() => openReport({ targetType:'POST', targetId:post.id, targetLabel:'this post' })}>Report post</CardMenuItem>
      default: return null
    }
  }
  return <CardMenu label={t('options') || pa('post.options')}>{plan.map(row)}</CardMenu>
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
        <span className="rp-name" dir="auto" title={u.full}>{u.full}</span>
        {u.verified && <Verify/>}
        <span className="rp-handle" dir="ltr">@{u.handle}</span>
        <span className="rp-time"><span aria-hidden="true">· </span><span dir="auto">{orig.time}</span></span>
        {/* names the box: this is the ORIGINAL a repost is carrying */}
        <Icon name="repost" className="rp-mark xs"/>
      </div>
      {/* A preview: three lines, no "See more" — the whole quote is the control that opens the original. */}
      {orig.body && <div className="rp-body" dir="auto"><PostText text={orig.body} lines={CLAMP_LINES.embed} toggle={false}/></div>}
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
    <div className="pc-voice">
      <VoicePlate src={url} seed={url || post.id}/>
    </div>
  )
}

/* Single-image posts: the photo renders at its own aspect ratio — never
   cropped, never stretched — capped in height so tall portraits stay readable. */
function NaturalImage({ media, src, label, onOpen, priority = false }) {
  /* Pipeline media (opt* variants / ThumbHash / known size) → <picture> with the frame reserved up front; legacy media
     (no variants, no size) keeps the plain <img> it always had, so nothing about old posts changes. */
  const rich = media && (media.variants || media.thumbhash || media.dominantColor || (media.width && media.height))
  /* A legacy picture has no size until its bytes arrive: until then the cell holds a stable 3:2 box (the usual camera
     shape) instead of 0 px, so the feed does not jump by the picture's full height when it lands (UI-W-022); the box is
     released to the picture's own shape the moment it has loaded. */
  const [loaded, setLoaded] = React.useState(false)
  const [key, setKey] = React.useState(src)
  if (key !== src) { setKey(src); setLoaded(false) }
  return (
    <div className={'pm-cell pm-natural' + (!rich && !loaded ? ' is-sizing' : '')} data-label={label}>
      {rich
        ? <OptimizedImage media={media} use="feed" onClick={onOpen} style={{ width: '100%' }} loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : undefined}/>
        : <MediaImage src={src} loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : undefined} onClick={onOpen} onLoad={() => setLoaded(true)} style={{ width: '100%' }}/>}
    </div>
  )
}

function PostMedia({ post, mine = false, onOpenReel, onOpenImage, onOpenAt, priority = false }) {
  const navigate = useNavigate()
  if (post.type === 'VOICE_POST') {
    return <VoicePostOrbit post={post}/>
  }
  if (post.type === 'REPOST') {
    return <RepostEmbed post={post}/>
  }
  // REEL → a tappable cover that opens the full-screen reels viewer for THIS reel
  if (post.type === 'REEL' && post.media?.length) {
    const m = post.media[0]
    /* Quarantine: a reel whose media the server has not approved is a quiet tile (owner: status + appeal), never a player. */
    if (m.withheld) return <figure className="pc-plate"><WithheldMedia assetId={m.assetId} ratio={m.width && m.height ? m.width / m.height : 9 / 16}/></figure>
    return (
      <figure className="pc-plate">
      <div className="post-media count-1">
        <button className="pm-cell pm-reel" onClick={onOpenReel} aria-label="Watch reel">
          {/* A PHOTO reel has no clip to frame — handing its image to the video
              player would render a broken <video>. It is a cover, so show it. */}
          {m.url && m.type === 'IMAGE'
            ? <OptimizedImage media={m} use="feed" className="pm-reel-cover"/>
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
    const richImg = (m) => m.type === 'IMAGE' && m.url && (m.variants || m.thumbhash || m.dominantColor)
    /* New posts carry a `layout` (create-flow): the whole picture in its true shape, drawn by the SAME component the
       composer previews with. Legacy posts (no `layout`) and anything held by moderation keep the rendering below. */
    const layoutOn = !!post.layout && !!visuals.length && visuals.every(m => (m.type === 'IMAGE' || m.type === 'VIDEO') && m.url && !m.withheld)
    /* An album that has no saved layout (older posts, seeded posts) is a swipeable set: one picture at a time, whole inside
       its frame (never cropped), with the dots and the previous / next buttons. */
    const albumOn = !layoutOn && visuals.length > 1 && visuals.every(m => (m.type === 'IMAGE' || m.type === 'VIDEO') && m.url && !m.withheld)
    return (
      <figure className="pc-plate">
      {albumOn && <MediaLayoutView items={visuals} layout={ALBUM_LAYOUT} onOpen={onOpenAt} priority={priority}/>}
      {layoutOn && <MediaLayoutView items={visuals} layout={post.layout} onOpen={onOpenAt} priority={priority}
        onShareAsReel={mine ? (() => {
          const pre = reelPreloadFor(visuals.find(m => m.type === 'VIDEO'), post.id)
          if (pre) navigate('/create/reel/record', { state: { preloadVideo: pre } })
        }) : undefined}/>}
      {!layoutOn && !albumOn && !!visuals.length && (
      <div className={'post-media count-' + visuals.length}>
        {visuals.map((m, i) => (
          m.withheld ? (
            <div key={i} className="pm-cell pm-withheld"><WithheldMedia assetId={m.assetId} ratio={m.width && m.height ? m.width / m.height : undefined}/></div>
          ) : m.type === 'VIDEO' && m.url ? (
            <div key={i} className="pm-cell" style={{ aspectRatio: m.ratio || '16/10', background:'#000', position:'relative' }}>
              <PlayableVideo src={m.url} poster={m.poster} controls preload="metadata" style={{ width:'100%', height:'100%', objectFit:'cover', display:'block' }} modal captionsFor={m.assetId || null} />
              {/* Quality-first pipeline: playable already (progressive MP4), better renditions still being made (PARTIAL). */}
              {m.processing && <span className="pm-proc" role="status">Optimizing video…</span>}
            </div>
          ) : m.type === 'IMAGE' && m.url && visuals.length === 1 ? (
            <NaturalImage key={i} media={m} src={m.url} label={m.label} priority={priority && i === 0} onOpen={() => onOpenImage(m.fullUrl || m.url)}/>
          ) : richImg(m) ? (
            <div key={i} className="pm-cell" data-label={m.label} style={{ aspectRatio: m.ratio || '16/10', cursor: 'zoom-in', overflow: 'hidden' }} onClick={() => onOpenImage(m.fullUrl || m.url)}>
              <OptimizedImage media={m} use="feed" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} loading={priority && i === 0 ? 'eager' : 'lazy'} fetchPriority={priority && i === 0 ? 'high' : undefined}/>
            </div>
          ) : (
            <div key={i} className="pm-cell ph-bg" data-label={m.label} style={{ background: m.bg, aspectRatio: m.ratio || '16/10', cursor: m.type === 'IMAGE' && m.url ? 'zoom-in' : undefined }}
              onClick={m.type === 'IMAGE' && m.url ? () => onOpenImage(m.fullUrl || m.url) : undefined}>
              {m.type === 'VIDEO' && <button aria-label="Play video" className="pm-play"><Icon name="play"/></button>}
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
  // 'NONE' | 'FOLLOWING' | 'REQUESTED' — a private author turns the follow into a pending request (PRIVATE_ACCOUNTS.md)
  const [state, setState] = React.useState('NONE')
  const [busy, setBusy] = React.useState(false)
  if (!authorId) return null
  const toggle = (e) => {
    e.stopPropagation()
    if (busy) return
    const prev = state
    const action = prev === 'NONE' ? 'follow' : prev === 'REQUESTED' ? 'cancel' : 'unfollow'
    setState(action === 'follow' ? 'FOLLOWING' : 'NONE'); setBusy(true)
    const req = action === 'follow' ? api.users.follow(authorId)
      : action === 'cancel' ? api.users.cancelFollowRequest(authorId).catch(err => { if (err?.status === 404 || err?.status === 405) return api.users.unfollow(authorId); throw err })
      : api.users.unfollow(authorId)
    req
      .then((res) => {
        const next = stateAfterAction(res, prev, action)
        const shown = next === 'REQUESTED' ? 'REQUESTED' : isFollowingState(next) ? 'FOLLOWING' : 'NONE'
        setState(shown)
        showToast(shown === 'REQUESTED' ? pt('requestSent') : action === 'cancel' ? pt('requestCancelled') : shown === 'FOLLOWING' ? `${pt('followingNow')} · ${authorName}` : `${pt('unfollowed')} · ${authorName}`)
      })
      .catch((err) => { setState(prev); showToast(err?.code === 'FOLLOW_REQUEST_RATE_LIMITED' ? pt('rateLimited') : pt('updateFailed')) })
      .finally(() => setBusy(false))
  }
  return (
    <Button type="button" size="sm" variant={state === 'NONE' ? 'default' : 'secondary'} className="pc-follow h-11 px-4 sm:h-8" disabled={busy} onClick={toggle}
      aria-pressed={state !== 'NONE'} title={state === 'REQUESTED' ? pt('cancelRequest') : undefined}>
      {state === 'REQUESTED' ? pt('requested') : state === 'FOLLOWING' ? pt('following') : pt('follow')}
    </Button>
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
export function PostCard({ post, onLike, onReact, onSave, index = 0, onOpenComments, owner = false, observeView = true, inlineComments = true, clampLines = CLAMP_LINES.post, onModerationCleared, reelScope, feedCtx, priority = false }) {
  const [shares, setShares] = React.useState(post.shares)
  const u = authorOf(post)
  const { user, signedIn } = useAuth() || {}
  /* GUEST MODE: a visitor reads. Like, comment, save, repost-less sharing and the menu's account actions open the sign-up gate; no view is counted. */
  const guest = signedIn === false
  const gate = (action, target) => requireAccount(action, target, { opener: document.activeElement instanceof HTMLElement ? document.activeElement : undefined })
  const postTarget = { kind: 'post', id: String(post.id) }

  /* Likes on surfaces whose parent does not own the row's counters (profile, user profile, …): the card keeps a
     local override and talks to the idempotent v2 like / react endpoints itself (lib/postLikes.js). A parent that
     passes `onLike` stays the single owner, exactly as before. */
  const [rx, setRx] = React.useState({ id: post.id, view: null })
  if (rx.id !== post.id) setRx({ id: post.id, view: null })     // recycled row: never inherit a neighbour's like
  const selfOwned = !onLike
  const shown = selfOwned && rx.view ? { ...post, ...rx.view } : post
  const rxBusy = React.useRef(false)
  const selfApply = (liked, type) => setRx(r => {
    const base = { ...post, ...(r.view || {}) }
    const next = withReaction(base, liked, type)
    return { id: post.id, view: { liked: next.liked, likes: next.likes, myReaction: next.myReaction } }
  })
  const selfLike = () => {
    if (guest) { gate('like', postTarget); return }
    if (rxBusy.current || !user?.id) return
    const was = !!shown.liked, prev = shown.myReaction
    rxBusy.current = true
    selfApply(!was)
    setPostLike(post.id, !was)
      .then(truth => { if (truth !== !was) selfApply(truth) })
      .catch(() => { selfApply(was, prev); showToast('Could not update your like', 'err') })
      .finally(() => { rxBusy.current = false })
  }
  const selfReact = (_id, type) => {
    if (guest) { gate('like', postTarget); return }
    if (rxBusy.current || !user?.id) return
    if (shown.liked && shown.myReaction === type) { selfLike(); return }
    const was = !!shown.liked, prev = shown.myReaction
    rxBusy.current = true
    selfApply(true, type)
    setPostReaction(post.id, type)
      .catch(() => { selfApply(was, prev); showToast('Could not update your reaction', 'err') })
      .finally(() => { rxBusy.current = false })
  }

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
  const goAuthor = () => { const to = guest ? (u.handle || post.author) : post.author; if (to) navigate(`/u/${to}`) }
  /* Long captions collapse behind "See more" — decided by MEASURING the drawn text (PostText), never by its length:
     the same caption is three lines on a desktop column and nine on a phone. Cards further down the list are skipped
     by content-visibility:auto; reading their size lays that one card out, so the answer is right from the first
     paint, and a later change of width is picked up by PostText's ResizeObserver when the card comes near the screen. */
  const t = usePostText()
  const audience = t.audience(post.visibility)
  const [lightbox, setLightbox] = React.useState(null)          // { index, rect } | null
  const viewerItems = React.useMemo(() => toViewerItems(post.media), [post.media])
  const openAt = (index, rect) => setLightbox({ index, rect: rect || null })
  const openImage = (url) => openAt(Math.max(0, viewerItems.findIndex(v => v.url === url || v.fullUrl === url)))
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
  /* Feed v2: a qualified impression (≥50% visible for ≥1 s) tells the ranker this card was SEEN. */
  const impressionRef = useImpressionRef(post.id, index, !!feedCtx?.impressions && !!post._story)
  const setCardRef = React.useCallback((n) => { cardRef.current = n; impressionRef(n) }, [impressionRef])   // stable: a new function per render would re-arm the observer every time
  React.useEffect(() => {
    if (!observeView || guest) return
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
  }, [post.id, observeView, guest])

  // Inline comments + comment reactions — expand under the card (lazy-loaded).
  const [showC, setShowC] = React.useState(false)
  const [comments, setComments] = React.useState(null)     // null = not loaded yet
  const [cText, setCText] = React.useState('')
  const [cBusy, setCBusy] = React.useState(false)
  const [cErr, setCErr] = React.useState(null)             // moderation refusal on the comment box
  const [cCount, setCCount] = React.useState(post.comments || 0)
  React.useEffect(() => { setCCount(post.comments || 0) }, [post.comments])
  /* Comment order (owner, 2026-12-29: the feed card has the same menu as the post page): Most relevant · Newest ·
     Oldest, remembered for posts, sorted by the SERVER (GET /posts/{id}/comments/page). `cReq` numbers the requests so
     a slow answer for the previous order never lands on the list on screen; a comment the viewer has just written
     stays at the top whatever order is picked (lib/commentSort.js keepOwnComments). */
  const [cSort, setCSort] = React.useState(() => readCommentOrder('posts'))
  const [cLoading, setCLoading] = React.useState(false)
  const cReq = React.useRef(0)
  const ownC = React.useRef(new Set())
  const loadComments = (order, first) => {
    const ask = ++cReq.current
    setCLoading(true)
    api.posts.commentPage(post.id, { sort: sortRequest('posts', order).param, limit: 20 })
      .then(page => { if (ask === cReq.current) setComments(prev => keepOwnComments(page.items, prev, ownC.current, 'start')) })
      .catch(() => {
        if (ask !== cReq.current) return
        if (first) setComments(prev => prev ?? [])
        else showToast('Could not load comments', 'err')
      })
      .finally(() => { if (ask === cReq.current) setCLoading(false) })
  }
  const changeSort = (order) => {
    const next = rememberCommentOrder('posts', order)
    setCSort(next)
    loadComments(next, false)
  }
  const toggleComments = () => {
    /* The page owns the thread — hand off instead of growing a second one. */
    if (!inlineComments || guest) { onOpenComments?.(post.id); return }
    setShowC(s => !s)
    if (comments == null) {
      const order = readCommentOrder('posts')      // the order last picked anywhere (another card, the post page)
      setCSort(order)
      loadComments(order, true)
    }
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
    /* moderatedSubmit: the advisory nudge first (only when the server says so, never slower than 700 ms), then the write. A HELD comment is a
       2xx too: it is shown to its author as "Under review" and is neither counted nor announced. */
    moderatedSubmit({ surface: 'comment', text: v, write: () => api.posts.addComment(post.id, { text: v }) })
      .then(out => {
        if (out.status === 'edit') return                            // "Edit": the draft stays in the box
        const saved = out.value
        ownC.current.add(saved.id); setComments(cs => [saved, ...(cs || [])]); setCText('')
        if (!out.held) setCCount(n => n + 1)
      })
      .catch(e => { if (isModerationError(e)) setCErr(e); else showToast('Could not post comment', 'err') })
      .finally(() => setCBusy(false))
  }
  /* The author's own comments (the three-dots menu, same plan as the post page): edit in place, delete after a confirm, copy, report.
     A tmp- row is an optimistic one the server does not know yet, so it gets no menu. */
  const pa = usePostActionText()
  const [editingId, setEditingId] = React.useState(null)
  const [editValue, setEditValue] = React.useState('')
  const [editBusy, setEditBusy] = React.useState(false)
  const [editErr, setEditErr] = React.useState(null)
  const copyComment = (body) => { navigator.clipboard?.writeText(String(body || '')).then(() => showToast(pa('post.textCopied'))).catch(() => {}) }
  const startEdit = (c) => { setEditErr(null); setEditingId(c.id); setEditValue(c.body || '') }
  const cancelEdit = () => { setEditingId(null); setEditErr(null) }
  const saveEdit = async (cid) => {
    const v = editValue.trim(); if (!v || editBusy) return
    setEditBusy(true); setEditErr(null)
    try {
      const out = await moderatedSubmit({ surface: 'comment', text: v, write: () => api.posts.editComment(cid, v) })
      if (out.status === 'edit') { setEditBusy(false); return }        // "Edit": the box stays open with the text
      const edited = { body: v, edited: true, editedAt: new Date().toISOString(), ...(out.held ? { held: true } : null) }
      setComments(cs => (cs || []).map(c => c.id === cid ? { ...c, ...edited } : c))
      setEditingId(null)
    } catch (e) {
      if (isModerationError(e)) setEditErr(e)
      else showToast('Could not edit', 'err')
    } finally { setEditBusy(false) }
  }
  const delComment = async (cid) => {
    const ok = await askAlert({ title: pa('post.deleteCommentTitle'), message: pa('post.deleteCommentBody'), confirmLabel: pa('post.delete'), cancelLabel: pa('post.cancel'), danger: true })
    if (!ok) return
    const row = (comments || []).find(c => c.id === cid)
    const cascade = 1 + (row?.replyCount || 0)                        // a comment takes its replies with it
    setComments(cs => (cs || []).filter(c => c.id !== cid))
    setCCount(n => Math.max(0, n - cascade))
    try { await api.posts.deleteComment(cid) } catch { showToast('Could not delete comment', 'err') }
  }
  const reactComment = (cid) => {
    const flip = () => setComments(cs => (cs || []).map(c => c.id === cid ? { ...c, liked: !c.liked, likes: (c.likes || 0) + (c.liked ? -1 : 1) } : c))
    flip(); api.posts.toggleCommentReaction(post.id, cid).catch(flip)
  }

  return (
    <article ref={setCardRef} className={'post-card' + (post.source === 'EXPLORE' ? ' is-explore' : '') + (flagged ? ' mod-held' : '')}>
      {post.source === 'EXPLORE' && <ExploreCaption/>}
      {post._story?.social && post._story.social.placement !== 'FOOTER' && (
        <SocialContextBar social={post._story.social} onPress={() => openReactors({ postId: post.id })}/>
      )}
      {/* The app's author row (mobile AuthorRow): avatar · name + seal over "@handle · time · audience" · menu.
          Everything that can be long sits in .pc-who, the one part of the row that is allowed to shrink. */}
      <header className="pc-head">
        <span aria-hidden="true" onClick={goAuthor} style={{ cursor:'pointer' }}>
          <Avatar initials={u.initials} color={u.avc} size={40} src={u.profileImage}/>
        </span>
        <div className="pc-who">
          <div className="pc-line" role="button" tabIndex={0} onKeyDown={pressKey} onClick={goAuthor} style={{ cursor:'pointer' }}>
            <b className="pc-name" dir="auto" title={u.full}>{u.full}</b>
            {u.verified && <Verify/>}
          </div>
          <div className="pc-meta">
            {/* One line, as in the app: the handle gives way first (ellipsis), then the time; the dots and the
                audience mark never shrink. The handle's box is dir="ltr" (a handle is always Latin), so on an Arabic
                page it is still cut at its END — "@rojin.rea…", not "…in.reads". */}
            <span className="pc-meta-main">
              <span className="pc-handle" dir="ltr" role="button" tabIndex={0} onKeyDown={pressKey} onClick={goAuthor} style={{ cursor:'pointer' }}>@{u.handle}</span>
              {post.time && <span className="pc-sep" aria-hidden="true">·</span>}
              {/* dir="auto": "12 Mar" must not be re-ordered to "Mar 12" on an Arabic page, and an Arabic time reads RTL */}
              {post.time && <span className="pc-time" dir="auto">{post.time}</span>}
              {post.editedAt && <><span className="pc-sep" aria-hidden="true">·</span><EditedLabel editedAt={post.editedAt}/></>}
              <span className="pc-sep" aria-hidden="true">·</span>
              <span className="pc-audience" title={audience} role="img" aria-label={audience}>
                <Icon name={post.visibility === 'PUBLIC' ? 'globe' : post.visibility === 'FOLLOWERS' ? 'users' : 'lock'} className="xs"/>
              </span>
            </span>
            {/* Only the author ever sees it. It is outside the one-line group, so on a narrow card it drops to a second
                line instead of squeezing the handle, the name or the menu. */}
            {flagged && <ModerationBadge state={modState}/>}
          </div>
        </div>
        {post.source === 'EXPLORE' && !guest && <ExploreFollowBtn authorId={post.author} authorName={u.full}/>}
        <div className="pc-side">
          {guest ? <GuestPostMenu post={post}/> : <PostMenu post={post} feedCtx={feedCtx}/>}
        </div>
      </header>

      {/* .pc-body is the padded wrapper (dir="auto" lets the older :dir(rtl) font rule follow the text); the text
          box and its "See more" are PostText's. */}
      {post.body && (
        <div className="pc-body" dir="auto">
          {/* A caption behind a warning collapses to one line with Show; the post and its media stay (text moderation v2). */}
          <LimitedText limited={!!post.limited} own={mine || post.limitedNote === true} decisionId={post.decisionId || null}><PostText text={post.body} lines={clampLines}/></LimitedText>
        </div>
      )}
      {post.location && (
        <div className="pc-loc" title={post.location}><Icon name="pin" className="xs"/><span className="pc-loc-text" dir="auto">{post.location}</span></div>
      )}

      <PostMedia post={post} mine={mine} onOpenReel={openReel} onOpenImage={openImage} onOpenAt={openAt} priority={priority}/>

      {/* Nobody can like, comment on, repost or share what nobody can see, so
          while the post is held every engagement affordance is genuinely dead.
          They stay in the DOM (aria-disabled + disabled, dimmed by .mod-off)
          rather than being removed, so the row does not reflow under the
          reader's finger the moment the verdict lands. */}
      <div className={'pc-actions' + (flagged ? ' mod-off' : '')}>
        <ReactionButton post={shown} onLike={onLike || selfLike} onReact={onReact || (selfOwned ? selfReact : undefined)} disabled={flagged}/>
        <button className={'pca ' + (showC ? 'active' : '')} data-action="comment" onClick={toggleComments} disabled={flagged} aria-disabled={flagged}
          aria-label={t('comments', cCount)} aria-expanded={inlineComments ? showC : undefined}>
          <Icon name="comment"/><span key={cCount} className="pca-n">{fmt(cCount)}</span>
        </button>
        {!guest && (
          <button className="pca" data-action="repost" onClick={() => doRepost(post)} aria-label={t('repost')} disabled={flagged} aria-disabled={flagged}>
            <Icon name="repost"/>
          </button>
        )}
        {/* .pca-label is hidden by a container query when the CARD is narrow (styles/post-card.css); the button keeps
            its name through aria-label, so nothing changes for a screen reader. */}
        <button className="pca" data-action="share" aria-label={t('share', shares)} disabled={flagged} aria-disabled={flagged}
          onClick={() => openShare({ kind:'post', id:post.id, title: post.body ? post.body.slice(0, 90) : 'this post', count: shares, onShared: setShares })}>
          <Icon name="share"/><span className="pca-label">{t('share')}</span>
        </button>
        {views > 0 && (
          <span className="pc-views" title={`${fmt(views)} ${t('views')}`}><Icon name="eye" className="xs"/><span>{fmt(views)}</span></span>
        )}
        <button className={'pca pca-end ' + (post.saved ? 'saved' : '')} data-action="save" onClick={() => (guest ? gate('save', postTarget) : onSave?.(post.id))} disabled={flagged} aria-disabled={flagged}
          aria-label={post.saved ? t('unsave') : t('save')} aria-pressed={!!post.saved}>
          <Icon name="bookmark"/><span className="pca-label">{t('save')}</span>
        </button>
      </div>

      {post._story?.reactionTypes?.length > 0 && post.likes > 0 && (
        <button type="button" className="pc-rx" onClick={() => openReactors({ postId: post.id })} aria-label="See who reacted">
          {/* two marks at most: a heart, and the fired heart when somebody held it */}
          <span className="pc-rx-marks" aria-hidden="true">
            {post._story.reactionTypes.some(x => !isFired(x)) && <Icon name="heart" className="xs"/>}
            {post._story.reactionTypes.some(isFired) && <FireHeart/>}
          </span>
          <span>{post._story.namedLikers?.length ? `${post._story.namedLikers[0]}${post.likes > 1 ? ` and ${fmt(post.likes - 1)} others` : ''}` : `${fmt(post.likes)} reactions`}</span>
        </button>
      )}
      {post._story?.social && post._story.social.placement === 'FOOTER' && (
        <SocialContextBar social={post._story.social} placement="FOOTER" onPress={() => openReactors({ postId: post.id })}/>
      )}
      {!showC && post._story?.featured?.length > 0 && (
        <FeaturedComments comments={post._story.featured} total={cCount}
          onPressAll={() => onOpenComments?.(post.id)} onPressAuthor={(id) => id && navigate(`/u/${id}`)}/>
      )}

      {showC && (
        <div className="pc-comments">
          <div className="flex min-h-9 items-center justify-between gap-2">
            <div className="pc-clabel">{t('comments')} · {fmt(cCount)}</div>
            {comments?.length > 0 && <CommentSort value={cSort} onChange={changeSort} disabled={cLoading}/>}
          </div>
          {comments == null ? <div className="pc-cnote">Loading comments…</div>
            : !comments.length ? <div className="pc-cnote">No comments yet — be the first.</div>
            : comments.map(c => {
              const cu = authorOf(c)
              const cOwner = canEditContent(user, c) && !String(c.id).startsWith('tmp-')
              const editing = editingId === c.id
              return (
                <div key={c.id} className="cmt">
                  <span role="button" tabIndex={0} onKeyDown={pressKey} style={{ cursor:'pointer' }} onClick={() => c.author && navigate(`/u/${c.author}`)}>
                    <Avatar initials={cu.initials} color={cu.avc} size={32} src={cu.profileImage}/>
                  </span>
                  <div className="cmt-col">
                    {editing ? (
                      <>
                        <div className="cmt-box">
                          <input className="field" value={editValue} autoFocus aria-label="Edit comment"
                            onChange={e => { setEditErr(null); setEditValue(e.target.value) }}
                            onKeyDown={e => { if (e.key === 'Enter') saveEdit(c.id); if (e.key === 'Escape') cancelEdit() }}/>
                          <button aria-label="Save" className="icon-btn" disabled={editBusy || !editValue.trim()} onClick={() => saveEdit(c.id)}><Icon name="check" className="sm"/></button>
                          <button aria-label="Close" className="icon-btn" onClick={cancelEdit}><Icon name="close" className="sm"/></button>
                        </div>
                        <ModerationAlert error={editErr} onRetry={() => saveEdit(c.id)} onDismiss={() => setEditErr(null)}/>
                      </>
                    ) : (
                    <div className="cmt-bubble">
                      <div className="cmt-name"><b dir="auto" title={cu.full}>{cu.full}</b>{cu.verified && <Verify/>}</div>
                      <ModeratedText item={c}><p dir="auto">{linkify(c.body)}</p></ModeratedText>
                    </div>
                    )}
                    {!editing && <div className="cmt-meta">
                      <button className={c.liked ? 'is-liked' : undefined} aria-pressed={!!c.liked} onClick={() => reactComment(c.id)}>
                        <Icon name="heart" className="xs"/>{c.likes || 0}
                      </button>
                      <button onClick={() => onOpenComments?.(post.id)}>Reply</button>
                      <span className="cmt-when">{c.time}</span>
                      {c.edited && <EditedLabel editedAt={c.editedAt || c.createdAt}/>}
                      {c.id && !String(c.id).startsWith('tmp-') && (
                        <CommentMenu owner={cOwner} onEdit={() => startEdit(c)} onDelete={() => delComment(c.id)} onCopy={() => copyComment(c.body)}
                          onReport={() => openReport({ targetType:'COMMENT', targetId:c.id, targetLabel:'this comment', subject:c.body })}/>
                      )}
                    </div>}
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

      {lightbox !== null && viewerItems.length > 0 && <MediaViewer items={viewerItems} index={lightbox.index} originRect={lightbox.rect} onClose={() => setLightbox(null)}/>}
    </article>
  )
}
