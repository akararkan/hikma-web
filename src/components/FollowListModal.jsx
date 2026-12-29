/* =========================================================
   Followers / Following — the people manager.
   ---------------------------------------------------------
   One modal, two tabs, and a row per relationship that can be
   MANAGED in place (the Facebook friends-dialog model) instead
   of merely listed:

     <FollowListModal userId={id} mode="followers" onClose={…}/>

   · Tabs switch between the two lists without closing; a search
     field filters what is loaded; pages append on scroll.
   · Each row: avatar · name (+ badge) · handle/affiliation, a
     primary pill (Follow / Follow back / Following) and a "…"
     menu — View profile · Message · Follow/Unfollow · Restrict ·
     Remove follower · Block · Report.

   FOLLOW STATE IS NOT ON THE LIST WIRE: UserResponse rows carry
   no relationship flag, so each row reads the truth through the
   shared useFollowState (GET /users/{id}/social-status) and is
   indeterminate until it answers. The viewer's OWN following list
   is seeded true — every row there is followed by definition.

   "REMOVE FOLLOWER" HAS NO VERB IN THE API. A block tears down the
   follow edges in BOTH directions and an unblock does not restore
   them (USER social.md §block/§unblock), and neither is ever
   notified — so block → unblock is the silent removal. The pair
   also clears OUR follow of them and any restriction, which are
   re-applied afterwards from a status read taken just before.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogPortal, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Drawer, DrawerContent, DrawerPortal, DrawerTitle, DrawerDescription } from '@/components/ui/drawer'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Pills, EmptyState } from '@/components/nibras/kit'
import { useIsMobile } from '@/hooks/use-mobile'
import { Icon, Avatar, Badges, Verify, showToast } from './ui.jsx'
import { uiConfirm } from './Dialog.jsx'
import { openReport } from './ReportDialog.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/index.js'
import { useFollowState } from './useFollowState.js'
import { pt } from '../lib/privacyStrings.js'

const PAGE = 30
const SKELETON = [0, 1, 2, 3, 4, 5]

/* ---------------------------------------------------------
   One row = one person. The follow pill is the shared model
   (hydrate → indeterminate → optimistic toggle with reconcile).
   The "…" menu reads the FULL social status lazily, on first
   open, so Restrict / Message can show their true state without
   a second GET per row up front.
   --------------------------------------------------------- */
function PersonRow({ u, meId, ownList, list, onOpen, onMessage, onRemove, onBlock }) {
  const seed = ownList && list === 'following' ? true : undefined
  const { following, requested, busy, canFollow, toggle } = useFollowState(u.id, meId, seed)
  const [status, setStatus] = React.useState(null)          // SocialStatusResponse, read on first menu open
  const [restricting, setRestricting] = React.useState(null) // null = unknown until status lands

  const isMe = !!meId && String(u.id) === String(meId)
  const followsYou = ownList && list === 'followers'
  const pending = following === null

  const onMenu = (open) => {
    if (!open || status || !canFollow) return
    api.users.socialStatus(u.id)
      .then(s => { setStatus(s || {}); setRestricting(!!s?.isRestricting) })
      .catch(() => setStatus({}))
  }

  const toggleRestrict = () => {
    const was = !!restricting
    setRestricting(!was)
    ;(was ? api.users.unrestrict(u.id) : api.users.restrict(u.id))
      .then(() => showToast(was ? `Restriction removed for @${u.handle}` : `Restricted @${u.handle} — their comments show only to them`))
      .catch(() => { setRestricting(was); showToast('Could not update restriction', 'err') })
  }

  const followLabel = following ? pt('following') : requested ? pt('requested') : followsYou ? pt('followBack') : pt('follow')
  const followClick = async () => {
    if (requested && !await uiConfirm({ title: pt('cancelRequestTitle'), message: pt('cancelRequestMsg', { handle: '@' + u.handle }), confirmLabel: pt('cancelRequest') })) return
    toggle()
  }
  const items = [
    { key: 'profile', icon: 'user', label: 'View profile', run: onOpen },
    canFollow && !status?.isBlockedByThem && { key: 'message', icon: 'chat', label: 'Message', run: () => onMessage(u) },
    canFollow && !pending && { key: 'follow', icon: following ? 'userminus' : requested ? 'clock' : 'follow', label: following ? pt('unfollow') : requested ? pt('cancelRequest') : followLabel, run: followClick },
    canFollow && { key: 'restrict', icon: restricting ? 'eye' : 'eyeoff', label: restricting ? 'Remove restriction' : 'Restrict', run: toggleRestrict,
      hint: restricting == null && status == null ? 'Checking…' : (restricting ? 'Their comments are hidden from others' : 'Hide their comments from others') },
    canFollow && followsYou && { key: 'remove', icon: 'userminus', label: 'Remove follower', run: () => onRemove(u), danger: true },
    canFollow && { key: 'block', icon: 'block', label: 'Block', run: () => onBlock(u), danger: true },
    canFollow && { key: 'report', icon: 'flag', label: 'Report', run: () => openReport({ targetType: 'USER', targetId: u.id, targetLabel: '@' + u.handle }) },
  ].filter(Boolean)

  return (
    <div className="flex min-h-16 items-center gap-2 px-4 py-1.5 hover:bg-muted/60 sm:px-5" data-nb-row>
      <button type="button" className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg py-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={onOpen} title={`Open @${u.handle}`}>
        <Avatar initials={u.initials} color={u.avc} size={48} src={u.profileImage}/>
        <span className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <b dir="auto" className="truncate text-callout font-semibold text-foreground">{u.full}</b>
            {u.badges?.length ? <Badges items={u.badges} max={1}/> : (u.verified && <Verify/>)}
          </span>
          <span className="truncate text-sm text-muted-foreground"><bdi dir="ltr">@{u.handle}</bdi></span>
        </span>
      </button>

      <div className="flex flex-none items-center gap-1">
        {isMe ? (
          <span className="px-3 text-sm text-muted-foreground">You</span>
        ) : canFollow && (
          <Button type="button" size="sm" variant={following || requested ? 'secondary' : 'default'}
            className="h-9 min-w-24 cursor-pointer px-4 font-semibold"
            disabled={busy || pending} aria-busy={busy || pending}
            onClick={followClick}
            title={following ? 'Unfollow' : followLabel}>
            {pending ? '…' : followLabel}
          </Button>
        )}
        {!isMe && (
          <DropdownMenu onOpenChange={onMenu}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon-lg" className="cursor-pointer text-muted-foreground [&_.ico]:size-5" aria-label={`More options for ${u.full}`}>
                <Icon name="more"/>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-60">
              <DropdownMenuLabel className="flex flex-col">
                <b dir="auto" className="truncate font-semibold">{u.full}</b>
                <span className="truncate text-footnote font-normal text-muted-foreground"><bdi dir="ltr">@{u.handle}</bdi></span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator/>
              {items.map(it => (
                <DropdownMenuItem key={it.key} variant={it.danger ? 'destructive' : 'default'} className="cursor-pointer gap-2.5 [&_.ico]:size-4" onSelect={() => it.run()}>
                  <Icon name={it.icon}/>
                  <span className="flex flex-col"><span>{it.label}</span>{it.hint && <span className="text-footnote text-muted-foreground">{it.hint}</span>}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
}

export function FollowListModal({ userId, mode = 'followers', title, onClose }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const meId = user?.id
  const ownList = !!meId && String(userId) === String(meId)

  const [tab, setTab] = React.useState(mode === 'following' ? 'following' : 'followers')
  const [rows, setRows] = React.useState(null)             // null = loading
  const [hasMore, setHasMore] = React.useState(false)
  const [page, setPage] = React.useState(0)
  const [more, setMore] = React.useState(false)            // a page is on its way
  const [q, setQ] = React.useState('')
  const [counts, setCounts] = React.useState({ followers: null, following: null })
  const bodyRef = React.useRef(null)
  const sentinelRef = React.useRef(null)

  const fetchPage = React.useCallback((p) => {
    const get = tab === 'following' ? api.users.following : api.users.followers
    /* followers/following answer the PAGE envelope ({items,total,hasMore}) */
    return get(userId, { page: p, size: PAGE })
  }, [tab, userId])

  React.useEffect(() => {
    let alive = true
    setRows(null); setPage(0); setHasMore(false); setQ('')
    fetchPage(0)
      .then(res => {
        if (!alive) return
        const items = res?.items || []
        setRows(items); setHasMore(!!res?.hasMore)
        setCounts(c => ({ ...c, [tab]: res?.total ?? items.length }))
      })
      .catch(() => { if (alive) { setRows([]); setHasMore(false) } })
    return () => { alive = false }
  }, [fetchPage, tab])

  /* The other tab's count, so both pills read a number before they are opened.
     The list's own total (above) always wins over this — it is the same table. */
  React.useEffect(() => {
    let alive = true
    api.users.stats(userId)
      .then(s => { if (alive && s) setCounts(c => ({ followers: c.followers ?? s.followers, following: c.following ?? s.following })) })
      .catch(() => {})
    return () => { alive = false }
  }, [userId])

  const loadMore = React.useCallback(() => {
    if (more || !hasMore) return
    const next = page + 1
    setMore(true)
    fetchPage(next)
      .then(res => {
        setRows(r => { const seen = new Set((r || []).map(x => String(x.id))); return [...(r || []), ...(res?.items || []).filter(x => !seen.has(String(x.id)))] })
        setHasMore(!!res?.hasMore); setPage(next)
      })
      .catch(() => showToast('Could not load more people', 'err'))
      .finally(() => setMore(false))
  }, [more, hasMore, page, fetchPage])

  // Pages append as the list is scrolled — the button below is the fallback.
  React.useEffect(() => {
    const el = sentinelRef.current
    if (!el || !hasMore || q) return undefined
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) loadMore() }, { root: null, rootMargin: '160px' })
    io.observe(el)
    return () => io.disconnect()
  }, [hasMore, q, loadMore])

  const shown = React.useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return rows || []
    return (rows || []).filter(u => (u.full || '').toLowerCase().includes(s) || (u.handle || '').toLowerCase().includes(s))
  }, [rows, q])

  /* A row leaves the list for good (block / removal). `countsToo` when the
     edge that vanished is one of THIS user's — on someone else's list, a block
     changes nothing about their count. */
  const drop = (id, countsToo) => {
    setRows(r => (r || []).filter(x => String(x.id) !== String(id)))
    if (countsToo) setCounts(c => ({ ...c, [tab]: typeof c[tab] === 'number' ? Math.max(0, c[tab] - 1) : c[tab] }))
  }

  const go = (id) => { onClose(); navigate(`/u/${id}`) }

  /* Open (or reuse) the DM — createDirect is get-or-create on the backend. */
  const message = async (u) => {
    try {
      const convo = await api.chat.conversations.createDirect(u.id)
      if (convo?.id) { onClose(); navigate(`/chat/${convo.id}`) }
    } catch (e) {
      showToast(e?.code === 'BLOCKED' ? 'You can’t message this account.' : (e?.message || 'Could not open the chat'), 'err')
    }
  }

  const block = async (u) => {
    const ok = await uiConfirm({
      title: `Block ${u.full}?`,
      message: `${u.full} will no longer be able to follow you, message you, or see your profile and posts. They won’t be notified. You can unblock them any time from Settings › Blocked accounts.`,
      confirmLabel: 'Block', danger: true, icon: 'block',
    })
    if (!ok) return
    try {
      await api.users.block(u.id)
      drop(u.id, ownList)
      showToast(`Blocked @${u.handle}`)
    } catch (e) {
      showToast(e?.code === 'RESOURCE_DUPLICATE' ? `@${u.handle} is already blocked` : (e?.message || 'Could not block this account'), 'err')
    }
  }

  const removeFollower = async (u) => {
    const ok = await uiConfirm({
      title: `Remove ${u.full} from your followers?`,
      message: `${u.full} will stop following you and won’t be notified. They can follow you again later.`,
      confirmLabel: 'Remove', danger: true, icon: 'userminus',
    })
    if (!ok) return
    /* The real endpoint (docs/privacy/PRIVATE_ACCOUNTS.md §5): DELETE /users/me/followers/{id}, silent. Only an older
       server without it falls through to the block-then-unblock workaround below. */
    try {
      await api.users.removeFollower(u.id)
      drop(u.id, true)
      showToast(pt('removeFollowerDone', { handle: '@' + u.handle }))
      return
    } catch (e) {
      if (!((e?.status === 404 || e?.status === 405) && !e?.code)) { showToast(e?.message || 'Could not remove this follower', 'err'); return }
    }
    // What the block will also clear on OUR side, read now so it can be put back.
    let st = null
    try { st = await api.users.socialStatus(u.id) } catch { /* unknown → nothing is put back */ }
    try { await api.users.block(u.id) }
    catch (e) { showToast(e?.message || 'Could not remove this follower', 'err'); return }
    drop(u.id, true)
    try { await api.users.unblock(u.id) }
    catch {
      showToast(`${u.full} was removed, but the block could not be lifted — unblock them from Settings › Blocked accounts.`, 'warn')
      return
    }
    if (st?.isFollowing) api.users.follow(u.id).catch(() => {})
    if (st?.isRestricting) api.users.restrict(u.id).catch(() => {})
    showToast(`Removed @${u.handle} from your followers`)
  }

  const heading = title || (ownList ? 'Your people' : 'People')
  const emptyTitle = q ? 'No one matches'
    : tab === 'following' ? (ownList ? 'You aren’t following anyone yet' : 'Not following anyone yet')
    : (ownList ? 'No followers yet' : 'No followers yet')
  const emptySub = q ? 'Try a different name or handle.'
    : tab === 'following' && ownList ? 'People you follow will show up here.'
    : ownList ? 'When someone follows you, they will show up here.' : undefined

  const phone = useIsMobile()
  /* A confirm / report raised from a row is the app's own dialog, drawn outside this one. So the surface is non-modal
     (no focus trap, no inert page) with its own scrim: the confirm stays reachable, and Escape closes the top-most only. */
  const keepOpen = (e) => e.preventDefault()
  const onEscape = (e) => { if (document.querySelector('.dlg-overlay')) e.preventDefault() }
  const scrim = <div className="fixed inset-0 z-50 bg-scrim" onClick={onClose} aria-hidden="true"/>
  const hint = tab === 'following' ? 'Search people you follow' : 'Search followers'

  const body = (
    <>
      <div className="flex-none border-b border-separator px-4 pb-3 pt-1 sm:px-5">
        <Pills label="Followers or following" className="px-0 sm:px-0" value={tab} onChange={setTab}
          items={[['followers', 'Followers'], ['following', 'Following']].map(([value, label]) => ({ value, label, count: typeof counts[value] === 'number' ? counts[value] : 0 }))}/>
        <label className="flex h-10 items-center gap-2 rounded-pill bg-muted px-3.5 text-muted-foreground focus-within:ring-2 focus-within:ring-ring [&_.ico]:size-4">
          <Icon name="search"/>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" spellCheck={false}
            className="min-w-0 flex-1 text-callout text-foreground outline-none placeholder:text-placeholder [&::-webkit-search-cancel-button]:hidden"
            placeholder={hint} aria-label="Search this list"/>
          {q && <button type="button" className="grid size-7 cursor-pointer place-items-center rounded-full outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setQ('')} aria-label="Clear search"><Icon name="close"/></button>}
        </label>
      </div>

      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1" role="region" aria-label={tab === 'following' ? 'Following' : 'Followers'}>
        {rows == null ? (
          <div role="status" aria-label="Loading people">
            {SKELETON.map(i => (
              <div key={i} className="flex min-h-16 items-center gap-3 px-4 sm:px-5">
                <Skeleton className="size-12 flex-none rounded-full"/>
                <span className="flex flex-1 flex-col gap-2"><Skeleton className="h-3.5 w-2/5"/><Skeleton className="h-3 w-1/4"/></span>
                <Skeleton className="h-9 w-24 rounded-pill"/>
              </div>
            ))}
          </div>
        ) : !shown.length ? (
          <EmptyState icon={q ? 'search' : 'follow'} title={emptyTitle} text={emptySub} className="py-12"/>
        ) : (
          <div>
            {shown.map(u => (
              <PersonRow key={u.id} u={u} meId={meId} ownList={ownList} list={tab}
                onOpen={() => go(u.id)} onMessage={message} onRemove={removeFollower} onBlock={block}/>
            ))}
          </div>
        )}

        {rows != null && hasMore && (
          <div className="flex flex-col items-center gap-2 px-4 py-4">
            {q && <p className="text-footnote text-muted-foreground">Matching among the {rows.length} loaded so far.</p>}
            <span ref={sentinelRef} className="block h-px w-full" aria-hidden="true"/>
            <Button type="button" variant="secondary" className="cursor-pointer" onClick={loadMore} disabled={more} aria-busy={more}>
              {more ? 'Loading…' : 'Show more'}
            </Button>
          </div>
        )}
      </div>
    </>
  )

  /* Dialog from 600 px, Drawer below (brief §7). */
  if (phone) {
    return (
      <Drawer open modal={false} onOpenChange={(o) => { if (!o) onClose() }}>
        <DrawerPortal>{scrim}</DrawerPortal>
        <DrawerContent className="nb h-[88dvh] max-h-[88dvh] rounded-t-dialog" onEscapeKeyDown={onEscape}>
          <div className="px-4 pb-2 pt-3">
            <DrawerTitle className="text-lg">{heading}</DrawerTitle>
            <DrawerDescription className="sr-only">{hint}</DrawerDescription>
          </div>
          {body}
        </DrawerContent>
      </Drawer>
    )
  }
  return (
    <Dialog open modal={false} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogPortal>{scrim}</DialogPortal>
      <DialogContent className={cn('nb flex h-[min(42rem,calc(100dvh-4rem))] flex-col gap-0 overflow-hidden rounded-dialog p-0 sm:max-w-[30rem]')}
        onInteractOutside={keepOpen} onEscapeKeyDown={onEscape}>
        <div className="flex-none px-5 pb-2 pt-4">
          <DialogTitle className="text-lg">{heading}</DialogTitle>
          <DialogDescription className="sr-only">{hint}</DialogDescription>
        </div>
        {body}
      </DialogContent>
    </Dialog>
  )
}
