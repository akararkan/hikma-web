/* =========================================================
   Share a post's tall video as a Reel (Create-flow brief §6.4).

   The post's video already lives on the server. Rather than invent a second "clone" endpoint, the reel flow takes the
   same path as any picked clip: the post's progressive video is fetched once as a Blob, wrapped in a File and handed to
   the reel step's addFiles(), so the usual validation, probe, cover frame and upload queue all apply unchanged.

   Pure parts (descriptor + the URL choice) are unit-tested; fetchVideoFile() is the only network call.
   ========================================================= */

/** Best PROGRESSIVE (mp4) url for a media item: a rendition key first, never the HLS master (a Blob needs one file). */
export function progressiveUrl(media) {
  if (!media) return null
  const v = media.variants || {}
  const keys = ['mp4', 'v1080', 'v720', 'optLargeMp4', 'feed', 'v480', 'v360']
  for (const k of keys) if (typeof v[k] === 'string' && /\.(mp4|m4v|mov)(\?|$)/i.test(v[k])) return v[k]
  if (typeof media.url === 'string' && !/\.m3u8(\?|$)/i.test(media.url)) return media.url
  return null
}

/** What the reel step needs to preload a clip, or null when this media can't be shared as a Reel. */
export function reelPreloadFor(media, postId) {
  const url = progressiveUrl(media)
  if (!url) return null
  return { url, postId: postId == null ? null : String(postId), durationMs: media.durationMs || null, width: media.width || null, height: media.height || null }
}

/** Fetch the clip as a File. Throws with `.code` = 'TOO_LARGE' | 'FETCH' so the caller can show the right text. */
export async function fetchVideoFile(preload, { maxBytes = 31_457_280, fetchImpl = (typeof fetch === 'function' ? fetch : null), signal } = {}) {
  if (!preload?.url || !fetchImpl) throw Object.assign(new Error('no source'), { code: 'FETCH' })
  let res
  try { res = await fetchImpl(preload.url, { signal, credentials: 'omit' }) }
  catch (e) { throw Object.assign(e, { code: 'FETCH' }) }
  if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), { code: 'FETCH' })
  const len = Number(res.headers?.get?.('content-length') || 0)
  if (len && len > maxBytes) throw Object.assign(new Error('too large'), { code: 'TOO_LARGE' })
  const blob = await res.blob()
  if (blob.size > maxBytes) throw Object.assign(new Error('too large'), { code: 'TOO_LARGE' })
  const type = blob.type && blob.type.startsWith('video/') ? blob.type : 'video/mp4'
  const name = `post-${preload.postId || 'video'}.${type.includes('quicktime') ? 'mov' : 'mp4'}`
  return new File([blob], name, { type })
}
