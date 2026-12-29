/* Search for a visitor (BRIEF 4.2): people and tags. Two characters or more; typed text is sent only as the `q` of one public GET (never logged,
   never stored). The tag result is the typed word itself as a tag page link: the public API has no tag search. */
import React from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Page, EmptyState } from '@/components/nibras/kit'
import { Input } from '@/components/ui/input'
import { PersonRows } from '../../components/guest/PersonRows.jsx'
import { GuestState } from '../../components/guest/GuestState.jsx'
import { api } from '../../api/index.js'
import { usePublicList } from '../../lib/guest/usePublicList.js'
import { useGuestText } from '../../lib/guestStrings.js'

const TAG_OK = /^[\p{L}\p{M}\p{N}_]{1,50}$/u

export function GuestSearchPage() {
  const { t } = useGuestText()
  const [params, setParams] = useSearchParams()
  const q = (params.get('q') || '').trim().slice(0, 80)
  const [text, setText] = React.useState(q)
  React.useEffect(() => { setText(q) }, [q])
  /* Debounced: one request per pause, not per key. */
  React.useEffect(() => {
    const id = setTimeout(() => { const v = text.trim(); if (v !== q) setParams(v ? { q: v } : {}, { replace: true }) }, 350)
    return () => clearTimeout(id)
  }, [text, q, setParams])
  const long = Array.from(q).length >= 2
  const people = usePublicList(() => api.guest.searchUsers(q, { limit: 20 }), [q], { enabled: long })
  const tagWord = q.replace(/^#+/, '')
  const tagOk = long && TAG_OK.test(tagWord)
  const tags = usePublicList(() => api.guest.searchTags(tagWord, { limit: 10 }), [tagWord], { enabled: tagOk })
  return (
    <Page width="content">
      <h1 className="px-4 pt-4 text-xl font-bold text-foreground sm:px-0">{t('search.title')}</h1>
      <div role="search" className="px-4 py-3 sm:px-0">
        <Input type="search" value={text} onChange={e => setText(e.target.value)} placeholder={t('explore.searchPlaceholder')} aria-label={t('explore.searchLabel')} className="h-11" dir="auto" maxLength={80} autoFocus/>
      </div>
      {!long && <p className="px-4 text-sm text-muted-foreground sm:px-0">{t('search.hint')}</p>}
      {long && (
        <>
          {tagOk && tags.state === 'ready' && tags.items.length > 0 && (
            <section aria-labelledby="gs-tags" className="px-4 pb-4 sm:px-0">
              <h2 id="gs-tags" className="pb-2 text-base font-semibold text-foreground">{t('search.tags')}</h2>
              <ul className="flex flex-wrap gap-2">{tags.items.map(tag => (
                <li key={tag.tag}><Link to={`/tags/${encodeURIComponent(tag.tag)}`} className="inline-flex h-9 items-center rounded-pill bg-muted px-3 text-sm font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"><bdi dir="auto">#{tag.displayName || tag.tag}</bdi></Link></li>
              ))}</ul>
            </section>
          )}
          <section aria-labelledby="gs-people">
            <h2 id="gs-people" className="px-4 pb-2 text-base font-semibold text-foreground sm:px-0">{t('search.people')}</h2>
            {people.state !== 'ready' && <GuestState state={people.state} error={people.error} onRetry={people.retry} rows={2}/>}
            {people.state === 'ready' && !people.items.length && <EmptyState icon="search" title={t('search.none')}/>}
            {people.state === 'ready' && people.items.length > 0 && <PersonRows people={people.items}/>}
          </section>
        </>
      )}
    </Page>
  )
}

export default GuestSearchPage
