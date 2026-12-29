/* PERF: a 38-px avatar must not download the 512-px profile image.
   The media service keeps a 512-px square avatar (`avatar_512`) and a 150-px square micro thumbnail (`thumb_sq150`,
   ~4 KB instead of ~21 KB) for every uploaded image. When the box (CSS px × device pixel ratio) fits inside 150 px the
   micro thumbnail is sharp enough; anything larger keeps the full avatar. URLs that are not the avatar rendition
   (external pictures, already-small variants) pass through untouched. The caller falls back to the original URL if the
   thumbnail fails to load, so a missing rendition can never show a broken avatar. */
const AVATAR_RE = /^(.*\/)avatar_512\.(?:jpe?g)(\?.*)?$/i
export const AVATAR_MICRO_PX = 150

export function avatarSrcFor(src, sizeCss, dpr = 1) {
  if (!src || typeof src !== 'string') return src
  const m = AVATAR_RE.exec(src)
  if (!m) return src
  const px = (Number(sizeCss) || 0) * (Number(dpr) || 1)
  return px > 0 && px <= AVATAR_MICRO_PX ? `${m[1]}thumb_sq150.jpg${m[2] || ''}` : src
}
