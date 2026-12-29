/* =========================================================
   Message status (spec §16.3) — derived from the delivery / read cursors, never stored per message:
   sending (clock) · sent (✓) · delivered (✓✓) · read (✓✓ accent) · failed (retry).
   Ids are Snowflake strings: compare with the id helpers, never lexicographically.
   ========================================================= */
import { gteId } from '../../api/ids.js'

/**
 * @param {{id:string, pending?:boolean, failed?:boolean}} msg
 * @param {{peerDelivered?:string|null, peerRead?:string|null, receiptsOff?:boolean}} cursors
 * @returns {'sending'|'failed'|'sent'|'delivered'|'read'}
 */
export function messageStatus(msg, { peerDelivered = null, peerRead = null, receiptsOff = false } = {}) {
  if (msg.failed) return 'failed'
  if (msg.pending) return 'sending'
  if (receiptsOff) return 'sent'               // the ladder cannot advance when either side turned receipts off
  if (peerRead && gteId(peerRead, msg.id)) return 'read'
  if (peerDelivered && gteId(peerDelivered, msg.id)) return 'delivered'
  return 'sent'
}

/* ---------- emoji-only (spec §15.2 / §17): 1–3 emoji = no bubble, shown large ---------- */
const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[#*0-9]️?⃣)/u

/** The number of emoji when `text` is made of emoji only (1..3), else 0. */
export function emojiOnlyCount(text) {
  const t = String(text || '').trim()
  if (!t || t.length > 40) return 0
  const parts = SEG ? [...SEG.segment(t)].map(s => s.segment) : Array.from(t)
  let n = 0
  for (const g of parts) {
    if (/^\s+$/.test(g)) continue
    if (!EMOJI.test(g)) return 0
    n++
  }
  return n >= 1 && n <= 3 ? n : 0
}
