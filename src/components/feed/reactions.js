/* The two reactions (owner, 2026-12-26): a tap is a heart (LIKE); holding the heart gives the fired heart (LOVE).
   Reds only. The server stores the TYPE; this file owns its name. A type from before this rule (INSIGHT, SUPPORT)
   reads as a plain heart. */
export const FIRE_REACTION = 'LOVE'
export const REACTIONS = [
  { type: 'LIKE', label: 'Heart', icon: 'heart' },
  { type: 'LOVE', label: 'Fired heart', icon: 'heart', fired: true },
]
export const reactionOf = (type) => REACTIONS.find(r => r.type === type) || REACTIONS[0]
export const isFired = (type) => type === FIRE_REACTION

export const initialsOf = (name) =>
  String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => Array.from(w)[0]).join('').toUpperCase() || '?'

export const REL_LABEL = {
  CLOSE_FRIEND: 'Close friend', MUTUAL: 'Follows each other', FOLLOWING: 'You follow', FOLLOWER: 'Follows you',
}
