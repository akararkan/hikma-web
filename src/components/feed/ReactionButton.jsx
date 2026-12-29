/* =========================================================
   ReactionButton — the heart.

   A tap (or Enter / Space) likes, or takes the like back. HOLDING the heart for a moment gives the fired heart
   (LOVE), as in the mobile app; the keyboard path for the same thing is Shift+Enter or ArrowUp. Holding it when it is
   already on fire takes it back. Without `onReact` it is a plain like button, so a surface that does not speak the
   reaction API keeps working untouched.
   ========================================================= */
import React from 'react'
import { Icon, fmt } from '../ui.jsx'
import { FIRE_REACTION, isFired } from './reactions.js'
import { FireHeart } from './FireHeart.jsx'

export const HOLD_TO_FIRE_MS = 420

export function ReactionButton({ post, onLike, onReact, disabled }) {
  const [charging, setCharging] = React.useState(false)
  const holdT = React.useRef(null)
  const suppressClick = React.useRef(false)
  const canFire = !!onReact && !disabled
  const fired = !!post.liked && isFired(post.myReaction)

  const cancel = () => { clearTimeout(holdT.current); setCharging(false) }
  React.useEffect(() => () => clearTimeout(holdT.current), [])

  const fire = () => onReact(post.id, FIRE_REACTION)
  const label = post.liked ? (fired ? 'Remove fired heart' : 'Unlike') : 'Like'

  return (
    <button type="button"
      className={'pca nb-heart' + (post.liked ? ' on' : '') + (fired ? ' is-fired' : '') + (charging ? ' is-charging' : '')}
      data-action="like"
      aria-label={post.likes > 0 ? `${label}, ${fmt(post.likes)}` : label}
      aria-pressed={!!post.liked}
      title={canFire && !fired ? 'Hold for a fired heart' : undefined}
      disabled={disabled} aria-disabled={disabled}
      onClick={() => { if (suppressClick.current) { suppressClick.current = false; return } onLike?.(post.id) }}
      onKeyDown={canFire ? (e) => {
        if (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)) { e.preventDefault(); fire() }
      } : undefined}
      onPointerDown={canFire ? (e) => {
        if (e.button > 0) return
        suppressClick.current = false
        clearTimeout(holdT.current)
        setCharging(true)
        holdT.current = setTimeout(() => { suppressClick.current = true; setCharging(false); fire() }, HOLD_TO_FIRE_MS)
      } : undefined}
      onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
      onContextMenu={canFire ? (e) => e.preventDefault() : undefined}>
      {fired ? <FireHeart/> : <Icon name="heart"/>}
      {/* keyed on the value: a change remounts the number and plays the brief rise-in */}
      <span key={post.likes} className="pca-n">{fmt(post.likes)}</span>
    </button>
  )
}
