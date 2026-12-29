/* =========================================================================
   Publishing posts / stories from NEW-PIPELINE image ids
   (backend docs/media/IMAGE_OPTIMIZATION.md "Posts and stories from new-pipeline ids").

   When GET /api/v1/media/capabilities says `images.uploadApi === 'OPTIMIZED'` for this user, photos go through the
   presigned API (upload-url → PUT → complete), we wait until the image is displayable (PARTIAL/READY), and the
   post / story is created by id (`mediaIds` / `mediaId`). The server resolves the display URL from the optimized set.

   Fallback is transparent: `IMAGE_PIPELINE_NOT_ACTIVE`, or a 404/405/501/503 from the new endpoints, makes the caller
   use the legacy multipart create — same files, nothing lost. `MEDIA_NOT_READY` is retried (poll, then create again)
   within a bounded wait.

   Pure orchestration with injected dependencies so it is unit-testable without a network (tests/optimizedPublish.test.js).
   ========================================================================= */

/** Statuses on the image view that mean "the post can be created now" (backend ImageModel.Status: PARTIAL = FAST lane done). */
export const IMAGE_DISPLAYABLE = new Set(['PARTIAL', 'READY'])
const IMAGE_FAILED = new Set(['REJECTED', 'FAILED'])
const FALLBACK_HTTP = new Set([404, 405, 501, 503])

const codeOf = e => String(e?.code || '')

/** True when an error means "the by-id path isn't available here — use the legacy upload". */
export function shouldFallBack(e) {
  if (!e) return false
  if (codeOf(e) === 'IMAGE_PIPELINE_NOT_ACTIVE') return true
  return FALLBACK_HTTP.has(Number(e.status))
}

/** True when the create was refused only because the photo isn't displayable yet. */
export function isNotReady(e) { return codeOf(e) === 'MEDIA_NOT_READY' }

/** Every file is a still image the optimized pipeline accepts (GIFs stay on the legacy path: they may be animated). */
export function allOptimizable(files, accepted) {
  const ok = accepted && accepted.length ? new Set(accepted) : new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif'])
  ok.delete('image/gif')
  return Array.isArray(files) && files.length > 0 && files.every(f => f && ok.has(String(f.type || '').toLowerCase()))
}

/** Is the presigned image API on for this user? Never throws. */
export async function optimizedEnabled(deps) {
  try {
    const caps = await deps.capabilities()
    return caps?.images?.uploadApi === 'OPTIMIZED' ? caps : null
  } catch { return null }
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms)
  signal?.addEventListener?.('abort', () => { clearTimeout(t); reject(abortError()) }, { once: true })
})
function abortError() { const e = new Error('Aborted'); e.name = 'AbortError'; return e }

/**
 * Upload each image through the optimized path. Returns the ids in order, or `null` when any upload came back on the
 * legacy path (capabilities flipped, upload-url refused) — the caller then uses the multipart create for everything.
 * Progress is the mean of the per-file fractions.
 */
export async function uploadImagesById(files, deps, { onProgress, signal } = {}) {
  const fractions = files.map(() => 0)
  const report = () => onProgress?.(fractions.reduce((a, b) => a + b, 0) / fractions.length)
  const ids = []
  for (let i = 0; i < files.length; i++) {
    if (signal?.aborted) throw abortError()
    const res = await deps.upload(files[i], {
      type: 'IMAGE', signal,
      onProgress: f => { fractions[i] = f; report() },
    })
    if (!res?.optimized || !res.mediaId) return null
    fractions[i] = 1; report()
    ids.push(res.mediaId)
  }
  return ids
}

/** Poll each image until displayable (bounded). Throws on REJECTED/FAILED; returns false when the wait ran out. */
export async function waitDisplayable(ids, deps, { signal, pollMs = 1200, maxWaitMs = 30000, now = Date.now } = {}) {
  const started = now()
  const pending = new Set(ids)
  while (pending.size) {
    for (const id of [...pending]) {
      const view = await deps.imageStatus(id).catch(() => null)
      if (view && IMAGE_FAILED.has(view.status)) {
        const err = new Error(view.errorMessage || `This photo could not be processed (${view.status}).`)
        err.status = view.status; err.code = view.errorCode || 'MEDIA_NOT_READY'
        throw err
      }
      if (view && IMAGE_DISPLAYABLE.has(view.status)) pending.delete(id)
    }
    if (!pending.size) return true
    if (now() - started >= maxWaitMs) return false
    await sleep(pollMs, signal)
  }
  return true
}

/** Run `create`, retrying while the server answers MEDIA_NOT_READY (re-polling the images in between). */
export async function createWhenReady(create, ids, deps, { signal, pollMs = 1500, maxWaitMs = 60000, now = Date.now } = {}) {
  const started = now()
  for (;;) {
    try { return await create() } catch (e) {
      if (!isNotReady(e) || now() - started >= maxWaitMs) throw e
      await waitDisplayable(ids, deps, { signal, pollMs, maxWaitMs: Math.max(0, maxWaitMs - (now() - started)), now })
      if (now() - started >= maxWaitMs) throw e
      await sleep(pollMs, signal)
    }
  }
}

/**
 * The whole by-id publish. Returns `{ created }` on success, or `{ fallback: true }` when the caller must use the
 * legacy multipart path. Any other error is thrown (moderation refusals, 429, network) exactly like the legacy path.
 *
 * @param files   image Files/Blobs
 * @param build   ids => Promise<created>  (calls posts.create({ …, mediaIds: ids }) or stories.create({ …, mediaId }))
 * @param deps    { capabilities, upload, imageStatus }
 */
export async function publishByImageIds(files, build, deps, opts = {}) {
  const caps = await optimizedEnabled(deps)
  if (!caps || !allOptimizable(files, caps.images?.acceptedMime)) return { fallback: true }
  let ids
  try {
    ids = await uploadImagesById(files, deps, opts)
  } catch (e) {
    if (e?.name === 'AbortError') throw e
    if (shouldFallBack(e)) return { fallback: true }
    throw e
  }
  if (!ids) return { fallback: true }
  await waitDisplayable(ids, deps, opts)
  try {
    return { created: await createWhenReady(() => build(ids), ids, deps, opts) }
  } catch (e) {
    /* A photo that is still not displayable after the bounded wait (a slow worker) is not the user's problem: publish
       through the legacy path instead of failing the post. */
    if (shouldFallBack(e) || (isNotReady(e) && !IMAGE_FAILED.has(e?.status))) return { fallback: true }
    throw e
  }
}
