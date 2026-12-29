/* SHA-256 hex of a Blob/File (content-hash reuse: the same file twice is uploaded once). Null when SubtleCrypto is
   unavailable (insecure context) or the file is huge — the hash only unlocks dedup, it is never required. */
export const HASH_MAX_BYTES = 64 * 1024 * 1024

export async function sha256Hex(blob, subtle = globalThis.crypto?.subtle) {
  if (!blob || !subtle || blob.size > HASH_MAX_BYTES) return null
  try {
    const buf = await blob.arrayBuffer()
    const digest = await subtle.digest('SHA-256', buf)
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
  } catch { return null }
}
