/* =========================================================
   Story reply marker — how a reply / reaction to a story arrives in chat (backend STORY_PLAYBACK.md §6):
   the message body is the text, a newline, then `/stories/{authorId}/{storyId}`. The chat shows the text and a small
   story card for the marker (same convention as the `/reels/{id}` card).
   ========================================================= */
const MARKER = /(?:^|\n)\/stories\/([\w-]{3,})\/([\w-]{3,})[ \t]*$/

/** `{ authorId, storyId }` when the body ends with a story marker, else null. */
export function storyMarkerFromText(text) {
  const m = MARKER.exec(String(text ?? ''))
  return m ? { authorId: m[1], storyId: m[2] } : null
}

/** The body without its marker line (what a reader should see as the message). */
export const stripStoryMarker = (text) => String(text ?? '').replace(MARKER, '').trimEnd()
