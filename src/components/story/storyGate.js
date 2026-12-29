/* =========================================================
   storyGate — may this frame's content be shown? (pure; unit-tested in tests/storyGate.test.js)
   ---------------------------------------------------------
   The server only sends a story that has not been approved to its own author. The player does not rely on that: a frame
   whose moderation marker is anything other than "approved" FAILS CLOSED here.

     open     approved (no marker). Plays normally.
     held     MINE, still waiting (checking / under review). Shown to me as a veiled still with the notice; nothing plays
              and the clock does not run.
     removed  MINE, refused by moderation. No content at all, only the notice.
     closed   SOMEONE ELSE'S, not approved (whatever the marker says, including one this client does not know).
              No media element, no picture behind the card, no caption, no poll, no reply bar, never reported as seen.

   `state` is the moderation state the notice is written for: 'live' | 'checking' | 'review' | 'removed'.
   ========================================================= */
import { moderationState } from '../../lib/moderation.js'

const APPROVED = new Set(['', 'APPROVED'])

/** @returns {{ gate: 'open' | 'held' | 'removed' | 'closed', state: 'live' | 'checking' | 'review' | 'removed' }} */
export function frameGate(item, isMine) {
  if (!item) return { gate: 'closed', state: 'live' }
  let state = moderationState(item)
  /* A marker moderationState does not recognise is NOT approval: treat it as the cautious "still being checked". */
  const raw = typeof item.moderationStatus === 'string' ? item.moderationStatus.trim().toUpperCase() : ''
  if (state === 'live' && !APPROVED.has(raw)) state = 'checking'
  if (state === 'live') return { gate: 'open', state }
  if (!isMine) return { gate: 'closed', state }
  return { gate: state === 'removed' ? 'removed' : 'held', state }
}

/** True when the frame's media, text, caption and poll may be drawn and played. */
export const framePlayable = (item, isMine) => frameGate(item, isMine).gate === 'open'
