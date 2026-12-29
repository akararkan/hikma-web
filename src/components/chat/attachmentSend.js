/* =========================================================
   Sending a message WITH attachments through the registry
   pipeline (declare → chunks → complete → READY → send).
   ---------------------------------------------------------
   One function so the first send and a retry share the exact same steps, and so the thread store stays a store.

   Retry is cheap by design: once every attachment is READY the ids are kept on the outbox entry, and a retry only
   re-sends the message (idempotent by clientNonce) instead of uploading the files again.

   When the feature is switched off server-side (404 CHAT_FEATURE_DISABLED) the caller falls back to the legacy
   multipart path — `isFeatureOff(e)` is the signal.
   ========================================================= */
import { api } from '../../api/index.js'
import { isModerationError } from '../../lib/moderation.js'

/**
 * @param {string} conversationId
 * @param {{nonce:string, body?:string, files?:File[], replyToId?:any, voice?:boolean, durationMs?:number,
 *          readyIds?:string[], signal?:AbortSignal, onProgress?:(f:number)=>void, onItem?:(i:number,s:string)=>void,
 *          viewOnce?:boolean}} o
 * @returns {Promise<{message:object, attachmentIds:string[]}>}
 */
export async function sendWithAttachments(conversationId, o) {
  const { nonce, body, files = [], replyToId, voice = false, durationMs, readyIds, signal, onProgress, onItem, viewOnce = false } = o
  let ids = readyIds
  if (!ids?.length) {
    const ready = await api.chatMedia.uploadAll(files, { conversationId, voice, durationMs, signal, onProgress, onItem })
    ids = ready.map(a => a.id)
  }
  try {
    const message = await api.chat.messages.send(conversationId, {
      clientNonce: nonce, type: 'TEXT', body: body || '', replyToId,
      media: ids.map(attachmentId => ({ attachmentId })),
      // View once: exactly one IMAGE / VOICE — the server refuses anything else rather than degrading it.
      viewOnce: viewOnce || undefined,
    })
    return { message, attachmentIds: ids }
  } catch (e) {
    /* A caption the moderation gate refused can never succeed with these exact words, so the staged uploads are
       discarded; every other failure keeps them READY for a cheap retry. */
    if (isModerationError(e)) await Promise.allSettled(ids.map(id => api.chatMedia.cancel(id)))
    e.attachmentIds = ids
    throw e
  }
}

/** Best-effort discard of attachments that will never be sent (a deleted failed bubble, a cancelled draft). */
export function discardAttachments(ids) {
  return Promise.allSettled((ids || []).map(id => api.chatMedia.cancel(id)))
}
