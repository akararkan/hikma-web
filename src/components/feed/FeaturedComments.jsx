/* =========================================================
   FeaturedComments — a friend's comment, right under the post.

   One comment by default, two when two different friends commented. Each
   shows the commenter, up to three lines of what they wrote, and a caption
   ("Sara commented") on the one that is the reason the post is here, so the
   header and the comment read as one thought.

   Direction is decided PER COMMENT: a Kurmanji comment under a Sorani post is
   left-to-right inside a right-to-left layout.
   ========================================================= */
import { Avatar } from '../ui.jsx'
import { initialsOf } from './reactions.js'

const firstName = (n) => String(n || '').split(' ')[0] || n

export function FeaturedComments({ comments, total, onPressAll, onPressAuthor }) {
  if (!comments?.length) return null
  return (
    <div className="fc-wrap">
      {comments.map(cm => (
        <div key={cm.id} className="fc-row">
          <span role={onPressAuthor ? 'button' : undefined} className="fc-av" onClick={onPressAuthor ? () => onPressAuthor(cm.author.id) : undefined}>
            <Avatar initials={initialsOf(cm.author.name)} src={cm.author.avatar} size={32}/>
          </span>
          <div className="fc-bubble">
            <b className="fc-name" dir="auto" title={cm.author.name}>{cm.author.name}</b>
            <p className="fc-text" dir={cm.dir === 'rtl' ? 'rtl' : cm.dir === 'ltr' ? 'ltr' : 'auto'}>{cm.text}</p>
            <span className="fc-meta">{cm.social ? `${firstName(cm.author.name)} commented · ` : ''}{cm.time}</span>
          </div>
        </div>
      ))}
      {total > comments.length && (
        <button type="button" className="pc-viewall" onClick={onPressAll}>View all {total} comments</button>
      )}
    </div>
  )
}
