/* "Use what I watched" (docs/guest/BRIEF.md 4.4): the topics a visitor's own watching pointed at, matched to the topics the interests step
   offers. Matching is by id or by the English label, case-insensitive, at most 8 (the rules' own limit for this shortcut). Pure. */
export const WATCHED_MAX = 8

export function pickWatchedTopics(watched, offered, labelOf = () => '') {
  const wanted = (Array.isArray(watched) ? watched : []).map(x => String(x ?? '').trim().toLowerCase().replace(/^#/, '')).filter(Boolean)
  const out = []
  for (const w of wanted) {
    const hit = (Array.isArray(offered) ? offered : []).find(id => String(id).toLowerCase() === w || String(labelOf(id) || '').toLowerCase() === w)
    if (hit !== undefined && !out.includes(hit)) out.push(hit)
    if (out.length >= WATCHED_MAX) break
  }
  return out
}
