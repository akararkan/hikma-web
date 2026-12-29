/* =========================================================
   Reels viewer contract → viewer row (backend docs/feed/REELS_VIEWER.md §1).

   Pure: the URL absolutiser, the author adapter and the server-time sink are injected, so this mapping is unit-tested
   without the HTTP layer (api/reelsViewer.js wires the real ones).
   ========================================================= */

const FOLLOW_STATES = new Set(['SELF', 'MUTUAL', 'FOLLOWING', 'FOLLOWS_YOU', 'NONE', 'REQUESTED'])

/**
 * Merge the contract's additive fields (REELS_VIEWER.md §1) into a viewer row built by the legacy adapter. Every field
 * is optional: an older backend sends none of them and the row is returned unchanged.
 */
export function enrichReelWith(row, dto, { toUrl = (u) => u, author = (a) => a, onServerTime = () => {} } = {}) {
  if (!row || !dto || typeof dto !== 'object') return row
  const out = { ...row }
  const a = dto.author
  if (a && typeof a === 'object') {
    out.author = a.id || out.author
    out._author = {
      ...author({ id: a.id, username: a.handle, fullName: a.displayName || a.handle, profileImage: a.avatarUrl, verified: !!a.verified }, a.id),
      hasActiveStory: !!a.hasActiveStory,
    }
    if (FOLLOW_STATES.has(a.followState)) out.followState = a.followState
  }
  if (dto.publishedAt) out.publishedAt = dto.publishedAt
  if (dto.editedAt !== undefined) out.editedAt = dto.editedAt
  if (typeof dto.caption === 'string') out.body = dto.caption
  if (Array.isArray(dto.tags)) out.tags = dto.tags
  if (Array.isArray(dto.mentions)) out.mentions = dto.mentions
  if (dto.sound && typeof dto.sound === 'object') out.sound = { ...dto.sound }
  const m = dto.media
  if (m && typeof m === 'object') {
    const url = m.hlsUrl ? toUrl(m.hlsUrl) : m.mp4Url ? toUrl(m.mp4Url) : null
    const poster = m.posterUrl ? toUrl(m.posterUrl) : (out.media?.[0]?.poster || null)
    if (url) {
      out.media = [{
        ...(out.media?.[0] || {}), type: 'VIDEO', url, poster,
        mp4: m.mp4Url ? toUrl(m.mp4Url) : null,
        width: m.width || null, height: m.height || null, aspect: m.aspect || null,
        blurhash: m.blurhash || null, thumbhash: m.thumbhash || null,
        // v2 extras: the variant playlists (lowest first) and the ≤480p playlist for Data saver.
        renditions: Array.isArray(m.renditions)
          ? m.renditions.filter(r => r && (r.hlsUrl || r.mp4Url)).map(r => ({
              rung: r.rung || null, width: r.width || null, height: r.height || null, bitrate: r.bitrate || null,
              hlsUrl: r.hlsUrl ? toUrl(r.hlsUrl) : null, mp4Url: r.mp4Url ? toUrl(r.mp4Url) : null,
            }))
          : (out.media?.[0]?.renditions || null),
        dataSaverUrl: m.dataSaverUrl ? toUrl(m.dataSaverUrl) : (out.media?.[0]?.dataSaverUrl || null),
      }]
      out.videoHlsUrl = m.hlsUrl ? toUrl(m.hlsUrl) : out.videoHlsUrl
      out.videoUrl = m.mp4Url ? toUrl(m.mp4Url) : out.videoUrl
    }
    if (m.durationSec) out.durationMs = Math.round(m.durationSec * 1000)
    if (Array.isArray(m.captionTracks)) {
      out.captionTracks = m.captionTracks.filter(t => t && t.url).map(t => ({ language: String(t.language || '').toLowerCase(), label: t.label || t.language, url: toUrl(t.url) }))
    }
  }
  const c = dto.counts
  if (c && typeof c === 'object') {
    if (typeof c.likes === 'number') out.likes = c.likes
    if (typeof c.comments === 'number') out.comments = c.comments
    if (typeof c.shares === 'number') out.shares = c.shares
    if (typeof c.saves === 'number') out.saves = c.saves
    if (typeof c.reposts === 'number') out.reposts = c.reposts
  }
  if (dto.countsVisible && typeof dto.countsVisible === 'object') out.countsVisible = { ...dto.countsVisible }
  const v = dto.viewer
  if (v && typeof v === 'object') {
    if (typeof v.liked === 'boolean') out.liked = v.liked
    if (typeof v.saved === 'boolean') out.saved = v.saved
    if (typeof v.reposted === 'boolean') out.reposted = v.reposted
    if (typeof v.following === 'boolean') out.viewerFollows = v.following
    if (v.collection !== undefined) out.savedCollection = v.collection || null
  }
  if (dto.permissions && typeof dto.permissions === 'object') out.permissions = { ...dto.permissions }
  if (dto.social && typeof dto.social === 'object') out.social = { ...dto.social }
  if (dto.featuredComment && typeof dto.featuredComment === 'object') out.featuredComment = { ...dto.featuredComment }
  if (dto.repostedBy && typeof dto.repostedBy === 'object') out.repostedBy = { ...dto.repostedBy }
  if (dto.ownerStatus !== undefined) out.ownerStatus = dto.ownerStatus
  if (dto.remixOf && typeof dto.remixOf === 'object') {
    out.remixOf = {
      reelId: dto.remixOf.reelId || null, authorId: dto.remixOf.authorId || null,
      authorHandle: dto.remixOf.authorHandle || '', available: dto.remixOf.available !== false,
    }
  }
  if (dto.serverTime) onServerTime(dto.serverTime)
  return out
}

