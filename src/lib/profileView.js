import React from 'react'

/* Profile Posts tab helpers (kept out of the component file so fast refresh stays happy). */
const KEY = 'nibras_profile_posts_view'

/** The first visual of a post that a tile can show (image, or a video's poster); null for text-only posts. */
export function tileMediaOf(post) {
  const m = (post?.media || []).find(x => (x.type === 'IMAGE' || x.type === 'VIDEO') && x.url && !x.withheld)
  return m || null
}

export function useProfileView() {
  const [view, setView] = React.useState(() => { try { return localStorage.getItem(KEY) === 'GRID' ? 'GRID' : 'LIST' } catch { return 'LIST' } })
  const set = (v) => { setView(v); try { localStorage.setItem(KEY, v) } catch { /* private mode */ } }
  return [view, set]
}

