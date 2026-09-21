/* =========================================================
   Chunked/resumable uploads — client for /api/v1/uploads/sessions.
   Big files ride 5MB chunks: a dropped connection resyncs against
   GET /{id} (which chunks the server already has) and continues
   instead of starting over. complete() returns the same media-ref
   shape (IngestResult) as an inline multipart upload, so the file
   can be attached to a chat message / post via the JSON paths.
   ========================================================= */
import { http } from './http.js'

/** Files at or above this take the chunked path (below it, plain multipart wins). */
export const CHUNK_THRESHOLD = 24 * 1024 * 1024

const CHUNK_RETRIES = 3

/**
 * Upload one file through a resumable session.
 * @param file    File/Blob with name+type
 * @param surface backend MediaSurface name, e.g. 'CHAT_MEDIA'
 * @param onProgress fraction 0..1 across the WHOLE file
 * @param signal  AbortController.signal — aborting also cancels the session server-side
 * @returns IngestResult: {assetId, kind, url, thumbnailUrl, storageKey, variants,
 *                         width, height, durationSeconds, bytes, mime, fileName, processing}
 */
export async function uploadChunked(file, { surface, onProgress, signal } = {}) {
  const init = await http.post('/api/v1/uploads/sessions', {
    surface,
    fileName: file.name || 'file',
    mime: file.type || null,
    totalBytes: file.size,
  }, { signal })

  const { id, chunkBytes, totalChunks } = init
  let done = new Set()

  try {
    for (let attempt = 0; ; attempt++) {
      try {
        for (let i = 0; i < totalChunks; i++) {
          if (done.has(i)) continue
          const start = i * chunkBytes
          const blob = file.slice(start, Math.min(start + chunkBytes, file.size))
          await http.putRaw(`/api/v1/uploads/sessions/${id}/chunks/${i}`, blob, {
            signal,
            onProgress: (p) => onProgress?.((start + p * blob.size) / file.size),
          })
          done.add(i)
          onProgress?.(Math.min(1, (start + blob.size) / file.size))
        }
        break
      } catch (e) {
        if (e?.name === 'AbortError' || e?.status ||
            attempt >= CHUNK_RETRIES) throw e   // deliberate cancel / server verdict / out of retries
        // Network drop mid-chunk: ask the server what actually landed, resume from there.
        const status = await http.get(`/api/v1/uploads/sessions/${id}`, undefined, { signal })
        done = new Set(status?.receivedChunks || [])
      }
    }
    return await http.post(`/api/v1/uploads/sessions/${id}/complete`, undefined, { signal })
  } catch (e) {
    if (e?.name === 'AbortError') {
      http.del(`/api/v1/uploads/sessions/${id}`).catch(() => {})   // best-effort server cleanup
    }
    throw e
  }
}

/** IngestResult → the chat MediaRefDto shape (SendMessageRequest.media[]). */
export function toMediaRef(r, file) {
  const gif = String(r.mime || file?.type || '').toLowerCase() === 'image/gif'
  return {
    kind: gif ? 'GIF' : r.kind,
    storageKey: r.storageKey,
    url: r.url,
    thumbnailUrl: r.thumbnailUrl || null,
    mime: r.mime || file?.type || null,
    bytes: r.bytes ?? file?.size ?? null,
    width: r.width ?? null,
    height: r.height ?? null,
    durationMs: r.durationSeconds != null ? r.durationSeconds * 1000 : null,
    fileName: r.fileName || file?.name || null,
  }
}
