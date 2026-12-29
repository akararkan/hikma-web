/* =========================================================
   SocialContextBar — "Sara and 2 others you follow liked this".

   The line that tells you WHY a post you did not follow is in front of you:
   people you follow reacted to it, commented on it or shared it. Up to two
   overlapping faces and one line of text on a soft Oxford-blue wash. Click
   opens the list of people who reacted — only people the server says you may
   see.

   It never shows anything private: the server has already dropped every action
   whose owner does not share it with you, and saves, views and searches are
   never social to begin with.

   `placement` FOOTER (you follow the author) is the same line, quieter and
   without the wash — the post is shown once, not twice.
   ========================================================= */
import { Avatar } from '../ui.jsx'
import { useHeadline } from '../../lib/feedText.js'
import { initialsOf } from './reactions.js'

export function SocialContextBar({ social, onPress, placement }) {
  const headline = useHeadline()
  if (!social || !social.headline) return null
  const text = headline(social.headline)
  if (!text) return null
  const header = (placement || social.placement) !== 'FOOTER'
  const faces = (social.actors || []).slice(0, 2)
  const body = (
    <>
      <span className="sc-faces" aria-hidden="true">
        {faces.map((a, i) => (
          <span key={a.id || i} className="sc-face"><Avatar initials={initialsOf(a.name)} src={a.avatar} size={24}/></span>
        ))}
      </span>
      {/* dir="auto": the line is a sentence in the reader's language with a name
          from another script inside it — direction is decided per block. */}
      <span className="sc-text" dir="auto">{text}</span>
    </>
  )
  const cls = 'sc-bar ' + (header ? 'is-header' : 'is-footer')
  return onPress
    ? <button type="button" className={cls} onClick={onPress} aria-label={text}>{body}</button>
    : <div className={cls}>{body}</div>
}
