/* The fired heart — a heart with three tongues of flame behind it (the mobile app's FireHeart glyph, same paths).
   Reds only: every part is the theme's `like` red at a different strength (styles/nibras/feed.css → .nb-fire). */
const HEART = 'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'
const FLAME_MID = 'M12 0.6C13.9 3.7 16.7 5.9 16.7 10.1 16.7 13 14.6 14.8 12 14.8 9.4 14.8 7.3 13 7.3 10.1 7.3 7.8 8.8 6.5 9.7 4.8 10.1 6.5 10.9 7.3 11.5 7.6 11.3 5.3 11.5 2.9 12 0.6Z'
const FLAME_L = 'M6.4 4.6C7.6 6.8 9.1 8.1 9.1 10.6 9.1 12.4 7.8 13.7 6.2 13.7 4.6 13.7 3.5 12.4 3.5 10.7 3.5 8.5 5.4 7.2 6.4 4.6Z'
const FLAME_R = 'M17.6 4.6C16.4 6.8 14.9 8.1 14.9 10.6 14.9 12.4 16.2 13.7 17.8 13.7 19.4 13.7 20.5 12.4 20.5 10.7 20.5 8.5 18.6 7.2 17.6 4.6Z'

export function FireHeart({ className = '' }) {
  return (
    <svg className={'nb-fire ' + className} viewBox="0 0 24 24" aria-hidden="true">
      <g className="nb-fire-flames">
        <path className="nb-fire-side" d={FLAME_L}/>
        <path className="nb-fire-side" d={FLAME_R}/>
        <path className="nb-fire-mid" d={FLAME_MID}/>
      </g>
      <g transform="translate(2.16 6.4) scale(0.82)"><path className="nb-fire-heart" d={HEART}/></g>
    </svg>
  )
}

export default FireHeart
