/* Picking what a page shows from a public post's media list. Pure. */
import { absUrl } from './origin.js'

const isVideo = (m) => m.kind === 'VIDEO'
export const isHls = (url) => /\.m3u8(?:$|\?)/i.test(String(url || ''))

export function mediaOf(post, origin) {
  const media = (post?.media || []).slice().sort((a, b) => (a.position || 0) - (b.position || 0))
  const video = media.find(isVideo) || null
  const isImage = (m) => m.kind === 'IMAGE'
  const firstImage = media.find(isImage) || null
  const videoUrl = video ? (absUrl(video.url, origin) || absUrl(video.hlsUrl, origin)) : null
  const poster = absUrl(video?.thumbnailUrl, origin) || (video ? null : absUrl(firstImage?.url, origin)) || absUrl(media.find(m => m.thumbnailUrl)?.thumbnailUrl, origin) || (video ? absUrl(firstImage?.url, origin) : null)
  return { media, video, videoUrl, poster, durationMs: video?.durationMs || null, images: media.filter(isImage) }
}

/** milliseconds → ISO 8601 duration (PT1M30S); null when unknown. */
export function isoDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null
  const total = Math.max(1, Math.round(ms / 1000))
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60
  return `PT${h ? h + 'H' : ''}${m ? m + 'M' : ''}${s || (!h && !m) ? s + 'S' : ''}`
}

/** A date string the structured data may carry: ISO 8601 or nothing. */
export function isoDate(v) {
  if (typeof v !== 'string' || !v) return null
  const t = Date.parse(v)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}
