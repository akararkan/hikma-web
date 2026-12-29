/* A tag for a visitor (/tags/:tag): the grid of public posts that carry it. Follow tag opens the gate (the tag follow is performed after sign-up). */
import React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Page, EmptyState } from '@/components/nibras/kit'
import { ProfileGrid } from '../../components/ProfilePosts.jsx'
import { GuestState } from '../../components/guest/GuestState.jsx'
import { api } from '../../api/index.js'
import { usePublicList } from '../../lib/guest/usePublicList.js'
import { requireAccount } from '../../lib/guest/requireAccount.js'
import { useGuestText } from '../../lib/guestStrings.js'

const TAG_OK = /^[\p{L}\p{M}\p{N}_]{1,50}$/u

export function GuestTagPage() {
  const { t } = useGuestText()
  const navigate = useNavigate()
  const raw = useParams().tag || ''
  const key = String(raw).replace(/^[#＃﹟]+/, '')
  const valid = TAG_OK.test(key)
  const [head, setHead] = React.useState(null)      // { displayName, postCount } from the tag page's own answer
  const list = usePublicList(async (cursor) => { const r = await api.guest.tagPage(key, { cursor, limit: 20 }); setHead({ tag: key, displayName: r.displayName, postCount: r.postCount }); return r }, [key], { enabled: valid })
  const shown = head && head.tag === key && head.displayName ? head.displayName : key
  const open = (p) => navigate(p.type === 'REEL' ? `/reels/${p.id}` : `/posts/${p.id}`)
  if (!valid) return <Page><GuestState state="unavailable"/></Page>
  return (
    <Page width="content">
      <header className="flex items-center gap-3 px-4 pt-4 sm:px-0">
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold text-foreground"><bdi dir="auto">#{shown}</bdi></h1>
        {/* The tag's id for the rules is a fixed word: tag names can be in any script and a target id is ASCII; the way back (/tags/<tag>) carries the name. */}
        <Button type="button" className="h-11 cursor-pointer px-5 font-semibold" onClick={(e) => { requireAccount('follow', { kind: 'tag', id: 'tag' }, { opener: e.currentTarget }) }}>{t('tag.follow')}</Button>
      </header>
      <div className="pt-3">
        {list.state !== 'ready' && <GuestState state={list.state} error={list.error} onRetry={list.retry}/>}
        {list.state === 'ready' && !list.items.length && <EmptyState icon="feed" title={t('tag.empty')}/>}
        {list.state === 'ready' && list.items.length > 0 && <ProfileGrid posts={list.items} onOpen={open}/>}
        {list.state === 'ready' && list.next && (
          <div className="flex justify-center p-4"><Button type="button" variant="secondary" className="h-11 cursor-pointer px-6 font-semibold" disabled={list.more} onClick={list.loadMore}>{t('more.loadMore')}</Button></div>
        )}
      </div>
    </Page>
  )
}

export default GuestTagPage
