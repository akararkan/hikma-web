/* MediaGridTile — a profile-grid thumbnail (create-flow brief §6.9): a FIXED square tile, cropped around the author's
   tile focal point. Only the tile is cropped; the post itself is never touched. Use it wherever a post is shown as a
   tile (the composer's "Profile grid" preview uses the same math). */
import OptimizedImage from '../OptimizedImage.jsx'
import { resolveGridTile } from '../../lib/mediaLayout.js'

export default function MediaGridTile({ item, focal, onClick, label, className = '' }) {
  const t = resolveGridTile(item, { focal })
  const poster = item?.type === 'VIDEO' ? { ...item, url: item.poster || item.url, variants: null } : item
  const inner = (
    <span className="ml-crop">
      <span className="ml-crop-in" style={{ width: `${100 / t.crop.w}%`, height: `${100 / t.crop.h}%`, left: `${(-t.crop.x / t.crop.w) * 100}%`, top: `${(-t.crop.y / t.crop.h) * 100}%` }}>
        <OptimizedImage media={poster} use="thumb" alt={item?.altText || ''} style={{ width: '100%', height: '100%', objectFit: 'fill', display: 'block' }} draggable={false}/>
      </span>
    </span>
  )
  const box = { aspectRatio: String(t.ratio), position: 'relative', overflow: 'hidden', display: 'block', width: '100%', borderRadius: 'var(--r-card)' }
  return onClick
    ? <button type="button" className={'ml-tile ' + className} style={box} aria-label={label} onClick={onClick}>{inner}</button>
    : <span className={'ml-tile ' + className} style={box}>{inner}</span>
}
