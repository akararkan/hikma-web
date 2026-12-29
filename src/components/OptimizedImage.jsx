/* =========================================================
   OptimizedImage — one image from a media item, the way the optimized-image pipeline wants it shown.

   - `<picture>` with an AVIF and a WebP <source> built from the `opt*` variants (the browser picks the first
     format it decodes — no sniffing, no flash), the JPEG (or the legacy `feed`/`full`/url) as the <img>.
     Legacy media has no `opt*` keys → a plain <img> of the stored url, exactly as before.
   - width/height attributes reserve the frame BEFORE any byte arrives (no layout shift).
   - The placeholder paints first: the ThumbHash bitmap (ACTIVE pipeline), else the legacy BlurHash bitmap
     (lib/blurhash.js), else the dominant colour.
   - A dead URL (moderation deleted it, or it is still quarantined) becomes MediaDead, never a broken-image glyph.

   Props: pass the adapter's media item as `media`, or the pieces (`variants`, `src`, …) directly.
   ========================================================= */
import React from 'react'
import MediaDead from './MediaDead.jsx'
import { pictureFor } from '../lib/imageVariants.js'
import { placeholderBackground } from '../lib/thumbhash.js'

const DEFAULT_SIZES = '(max-width: 720px) 100vw, 640px'

export default function OptimizedImage({
  media, variants, src, use = 'feed', width, height, thumbhash, blurhash, dominantColor,
  alt = '', className = '', style, loading = 'lazy', sizes = DEFAULT_SIZES, deadLabel, onClick, ...rest
}) {
  const v = variants ?? media?.variants ?? null
  const fallback = src ?? media?.url ?? ''
  const w = width ?? media?.width ?? undefined
  const h = height ?? media?.height ?? undefined
  const th = thumbhash ?? media?.thumbhash
  const dc = dominantColor ?? media?.dominantColor
  const bh = blurhash ?? media?.blurhash

  const pic = React.useMemo(() => pictureFor(v, use, fallback), [v, use, fallback])
  const ratio = w && h ? w / h : undefined
  const ph = React.useMemo(() => placeholderBackground({ thumbhash: th, blurhash: bh, dominantColor: dc, ratio }), [th, bh, dc, ratio])
  const [state, setState] = React.useState({ key: pic.src, loaded: false, dead: false })
  // Reset when the underlying source changes (recycled cells must not inherit a neighbour's failure).
  if (state.key !== pic.src) setState({ key: pic.src, loaded: false, dead: false })

  if (!pic.src || state.dead) {
    return <MediaDead src={pic.src || fallback} label={deadLabel} className={className} style={style}/>
  }
  const imgStyle = { ...(!state.loaded && ph ? ph : null), ...(w && h ? { aspectRatio: `${w} / ${h}` } : null), ...style }
  return (
    <picture className="oi-pic">
      {pic.sources.map(s => <source key={s.type} type={s.type} srcSet={s.srcSet} sizes={sizes}/>)}
      <img
        src={pic.src}
        alt={alt}
        width={w || undefined}
        height={h || undefined}
        loading={loading}
        decoding="async"
        className={className}
        style={imgStyle}
        onClick={onClick}
        onLoad={() => setState(s => (s.key === pic.src ? { ...s, loaded: true } : s))}
        onError={() => setState(s => ({ ...s, dead: true }))}
        {...rest}
      />
    </picture>
  )
}
