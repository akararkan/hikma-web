/* Explore for a visitor (BRIEF 4.2): a search box, popular people and trending tags. Search goes to /search?q=. Trending tags are the server's own
   list (GET /public/tags/trending, last 7 days); only if that call comes back empty are they counted from the popular posts already on screen. */
import React from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Page, EmptyState } from '@/components/nibras/kit'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PersonRows } from '../../components/guest/PersonRows.jsx'
import { GuestState } from '../../components/guest/GuestState.jsx'
import { api } from '../../api/index.js'
import { usePublicList } from '../../lib/guest/usePublicList.js'
import { useGuestText } from '../../lib/guestStrings.js'
import { uiLang } from '../../lib/uiLang.js'
import { trendingTagsFrom } from '../../lib/guest/trendingTags.js'

export function GuestExplorePage() {
  const { t } = useGuestText()
  const navigate = useNavigate()
  const [q, setQ] = React.useState('')
  const people = usePublicList((cursor) => api.guest.popularUsers({ cursor, limit: 20 }), [])
  const trending = usePublicList(() => api.guest.trendingTags({ limit: 12 }), [])
  const fallback = trending.state === 'ready' && trending.items.length === 0
  const posts = usePublicList((cursor) => api.guest.posts({ lang: uiLang(), cursor, limit: 10 }), [fallback], { enabled: fallback })
  const tags = React.useMemo(() => {
    if (trending.items.length) return trending.items
    return trendingTagsFrom(posts.items).map(x => ({ tag: x.tag, displayName: x.tag }))
  }, [trending.items, posts.items])
  const tagsState = fallback ? posts.state : trending.state
  const submit = (e) => { e.preventDefault(); const text = q.trim(); if (text) navigate(`/search?q=${encodeURIComponent(text)}`) }
  return (
    <Page width="content">
      <h1 className="px-4 pt-4 text-xl font-bold text-foreground sm:px-0">{t('explore.title')}</h1>
      <form role="search" onSubmit={submit} className="flex gap-2 px-4 py-3 sm:px-0">
        <Input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('explore.searchPlaceholder')} aria-label={t('explore.searchLabel')} className="h-11 flex-1" dir="auto" maxLength={80}/>
        <Button type="submit" className="h-11 cursor-pointer px-5 font-semibold">{t('nav.explore')}</Button>
      </form>

      <section aria-labelledby="gx-tags" className="px-4 pb-4 sm:px-0">
        <h2 id="gx-tags" className="pb-2 text-base font-semibold text-foreground">{t('explore.tags')}</h2>
        {tags.length === 0
          ? (tagsState === 'ready' ? <p className="text-sm text-muted-foreground">{t('explore.noTags')}</p> : null)
          : <ul className="flex flex-wrap gap-2">{tags.map(tag => (
              <li key={tag.tag}><Link to={`/tags/${encodeURIComponent(tag.tag)}`} className="inline-flex h-9 items-center rounded-pill bg-muted px-3 text-sm font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"><bdi dir="auto">#{tag.displayName || tag.tag}</bdi></Link></li>
            ))}</ul>}
      </section>

      <section aria-labelledby="gx-people">
        <h2 id="gx-people" className="px-4 pb-2 text-base font-semibold text-foreground sm:px-0">{t('explore.people')}</h2>
        {people.state !== 'ready' && <GuestState state={people.state} error={people.error} onRetry={people.retry} rows={2}/>}
        {people.state === 'ready' && !people.items.length && <EmptyState icon="users" title={t('explore.noPeople')}/>}
        {people.state === 'ready' && people.items.length > 0 && <PersonRows people={people.items}/>}
      </section>
    </Page>
  )
}

export default GuestExplorePage
