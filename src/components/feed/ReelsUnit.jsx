/* =========================================================
   ReelsUnit — the Reels carousel inside the home feed.

   A short run of 3–5 Reels, about one in ten stories. It is the feed's own
   invitation to the Reels viewer: the same ranked, privacy-checked Reels the
   viewer would serve, shown as tall tiles. Clicking a tile opens the viewer on
   THAT reel.

   When a friend liked or commented on a Reel the tile carries the same
   one-line strip as the post cards ("Sara and 2 others you follow liked this")
   — never anything about friends WATCHING.
   ========================================================= */
import { Icon, MediaImage } from '../ui.jsx'
import { authorOf } from '../../lib/userView.js'
import { useHeadline } from '../../lib/feedText.js'

export function ReelsUnit({ reels, onOpen, onSeeAll }) {
  const headline = useHeadline()
  if (!reels?.length) return null
  return (
    <section className="ru-wrap" aria-label="Reels">
      <div className="ru-head">
        <Icon name="reels" className="sm"/>
        <h3>Reels</h3>
        {onSeeAll && <button type="button" className="ru-all" onClick={onSeeAll}>See all</button>}
      </div>
      <div className="ru-strip">
        {reels.map(r => {
          const strip = r._reel?.social?.headline ? headline(r._reel.social.headline) : ''
          const poster = r.media?.[0]?.poster || (r.media?.[0]?.type === 'IMAGE' ? r.media?.[0]?.url : null)
          const who = authorOf(r)?.full || ''
          return (
            <button key={r.id} type="button" className="ru-tile" onClick={() => onOpen(r, reels)} aria-label={`Reel by ${who || 'a member'}`}>
              {poster ? <MediaImage className="ru-poster" src={poster} loading="lazy"/> : <span className="ru-poster ru-noposter"/>}
              <span className="ru-scrim" aria-hidden="true"/>
              <span className="ru-play" aria-hidden="true"><Icon name="play"/></span>
              <span className="ru-foot">
                {strip && <small dir="auto">{strip}</small>}
                <b dir="auto">{who}</b>
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}
