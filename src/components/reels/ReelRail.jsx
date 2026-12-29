/* =========================================================
   Reels viewer — the action rail (mobile: features/reels/components/ReelActionRail.tsx).

     Like · Comment · Save · Share · (Repost) · More — never more than six.

   · Every glyph sits on a translucent dark disc, so it reads on a white sky as well as on a night scene.
   · State is never colour alone: liked and saved are FILLED glyphs; the fired heart is its own mark.
   · The heart: a tap likes or takes the like back; HOLDING it gives the fired heart (Shift+Enter or ArrowUp on the
     keyboard), exactly as on a post (components/feed/ReactionButton.jsx).
   · Each button's name carries its exact count; the number under it is decoration for the eye.
   · Placement is the parent's (over the video's end edge on phones, beside the video from 600 px).
   ========================================================= */
import React from 'react'
import { cn } from '@/lib/utils'
import { Icon } from '../ui.jsx'
import { FireHeart } from '../feed/FireHeart.jsx'
import { isFired } from '../feed/reactions.js'
import { HOLD_TO_FIRE_MS } from '../feed/ReactionButton.jsx'
import { formatCount, countA11y, reelText } from '../../lib/reelFormat.js'
import { likesVisible } from '../../lib/reelView.js'

const PLATE = 'relative grid size-11 place-items-center rounded-full border border-overlay-foreground/25 bg-scrim text-overlay-foreground backdrop-blur-md transition-[background-color,transform] group-hover:bg-overlay-foreground/20 group-active:scale-90 group-focus-visible:ring-2 group-focus-visible:ring-overlay-foreground [&_.ico]:size-6'

function RailButton({ action, icon, glyph, count, tone, dimmed, className, ...rest }) {
  return (
    <button type="button" data-reel-action={action}
      className={cn('group flex min-h-11 min-w-11 touch-manipulation select-none flex-col items-center gap-1 outline-none', dimmed && 'opacity-45', className)} {...rest}>
      <span className={cn(PLATE, tone)}>{glyph || <Icon name={icon}/>}</span>
      {/* On phones the rail lies ON the video, and a white figure with only a shadow vanishes over bright footage
          (measured 1.1:1 on a white clip): there the count sits on its own dark chip. Beside the video (from 600 px)
          it is on the stage and needs none. */}
      {count ? <small aria-hidden="true" className="rounded-pill bg-[color:var(--nbr-shade)] px-2 font-mono text-xs font-bold tabular-nums text-overlay-foreground sm:bg-transparent sm:px-0">{count}</small> : null}
    </button>
  )
}

export function ReelRail({
  reel, isSelf, perms, lang, digits, commentsOpen, disabled, className,
  onLike, onFire, onComments, onCommentsOff, onShare, onRepost, onMore,
  onSaveClick, onSaveDown, onSaveUp, onSaveMenu,
}) {
  const n = (v) => formatCount(v, { lang, digits })
  const showLikes = likesVisible(reel, isSelf)
  const fired = !!reel.liked && isFired(reel.myReaction)

  /* Hold = fired heart. The release of a hold is not a tap. */
  const [charging, setCharging] = React.useState(false)
  const holdT = React.useRef(null)
  const suppress = React.useRef(false)
  const cancel = () => { clearTimeout(holdT.current); setCharging(false) }
  React.useEffect(() => () => clearTimeout(holdT.current), [])
  const canFire = !!onFire && !disabled

  return (
    <div role="group" aria-label="Reel actions" data-reel-rail
      className={cn('nbr-chrome nbr-fade flex w-14 flex-col items-center gap-3.5 sm:gap-4', disabled && 'pointer-events-none opacity-45', className)}>
      <RailButton action="like"
        glyph={fired ? <FireHeart/> : <Icon name="heart" className={reel.liked ? 'nbr-like-pop' : ''}/>}
        tone={cn(reel.liked && !fired && '[&_.ico]:fill-like [&_.ico]:stroke-like', charging && 'scale-110 bg-overlay-foreground/25')}
        count={showLikes ? n(reel.likes) : ''}
        aria-pressed={!!reel.liked}
        aria-label={countA11y(reel.liked ? 'unlikeA11y' : 'likeA11y', showLikes ? reel.likes : 0, { lang, digits })}
        title={canFire && !fired ? 'Hold for a fired heart' : undefined}
        onClick={() => { if (suppress.current) { suppress.current = false; return } onLike() }}
        onKeyDown={canFire ? (e) => { if (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)) { e.preventDefault(); e.stopPropagation(); onFire() } } : undefined}
        onPointerDown={canFire ? (e) => {
          if (e.button > 0) return
          suppress.current = false
          clearTimeout(holdT.current)
          setCharging(true)
          holdT.current = setTimeout(() => { suppress.current = true; setCharging(false); onFire() }, HOLD_TO_FIRE_MS)
        } : undefined}
        onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
        onContextMenu={canFire ? (e) => e.preventDefault() : undefined}/>

      <RailButton action="comment" icon="comment" dimmed={!perms.comments}
        tone={commentsOpen ? 'border-overlay-foreground bg-overlay-foreground/25' : ''}
        count={perms.comments ? n(reel.comments) : ''}
        aria-expanded={perms.comments ? !!commentsOpen : undefined}
        aria-disabled={!perms.comments || undefined}
        aria-label={perms.comments ? countA11y('commentA11y', reel.comments, { lang, digits }) : reelText('commentsOff', lang)}
        onClick={perms.comments ? onComments : onCommentsOff}/>

      <RailButton action="save" icon="bookmark"
        tone={reel.saved ? '[&_.ico]:fill-sky [&_.ico]:stroke-sky' : ''}
        count={n(reel.saves)}
        aria-pressed={!!reel.saved} aria-haspopup="dialog" aria-description={reelText('saveToCollection', lang)}
        aria-label={countA11y(reel.saved ? 'unsaveA11y' : 'saveA11y', reel.saves, { lang, digits })}
        onClick={onSaveClick} onPointerDown={onSaveDown} onPointerUp={onSaveUp} onPointerLeave={onSaveUp} onPointerCancel={onSaveUp}
        onContextMenu={onSaveMenu}/>

      {perms.share && (
        <RailButton action="share" icon="share" count={n(reel.shares)}
          aria-label={countA11y('shareA11y', reel.shares, { lang, digits })} onClick={onShare}/>
      )}
      {perms.repost && !isSelf && (
        <RailButton action="repost" icon="repost" count={n(reel.reposts)}
          tone={reel.reposted ? '[&_.ico]:stroke-sky' : ''}
          aria-pressed={!!reel.reposted} aria-label={reelText(reel.reposted ? 'undoRepost' : 'repost', lang)} onClick={onRepost}/>
      )}
      <RailButton action="more" icon="more" aria-haspopup="dialog" aria-label={reelText('more', lang)} onClick={onMore}/>
    </div>
  )
}

export default ReelRail
