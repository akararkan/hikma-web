/* Trending tags for a visitor, counted from the tags of public posts already on screen. Pure. */
export function trendingTagsFrom(posts, max = 12) {
  const count = new Map()
  for (const p of posts || []) {
    const seen = new Set()
    for (const raw of p?.tags || []) {
      const tag = String(raw || '').trim().replace(/^#+/, '')
      if (!tag || seen.has(tag.toLowerCase())) continue
      seen.add(tag.toLowerCase())
      const key = tag.toLowerCase()
      const cur = count.get(key)
      count.set(key, { tag: cur?.tag || tag, n: (cur?.n || 0) + 1 })
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n || (a.tag < b.tag ? -1 : 1)).slice(0, max)
}
