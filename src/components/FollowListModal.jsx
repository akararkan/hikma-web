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
import { Icon, Avatar, Badges, Verify, fmt, showToast } from './ui.jsx'
import { EmptyState } from './states.jsx'
import { uiConfirm } from './Dialog.jsx'
import { openReport } from './ReportDialog.jsx'
import { Popover, useMenuRoving } from './chat/Popover.jsx'
import { useModalFocus } from '../lib/useModalFocus.js'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/index.js'
import { useFollowState } from './FollowButton.jsx'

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
  const { following, busy, canFollow, toggle } = useFollowState(u.id, meId, seed)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [status, setStatus] = React.useState(null)          // SocialStatusResponse, read on first menu open
  const [restricting, setRestricting] = React.useState(null) // null = unknown until status lands
  const moreRef = React.useRef(null)
  const { idx: menuIdx, setIdx: setMenuIdx, refs: itemRefs, onKeyDown: onMenuKeys } = useMenuRoving(menuOpen)

  const isMe = !!meId && String(u.id) === String(meId)
  const followsYou = ownList && list === 'followers'
  const pending = following === null

  const openMenu = () => {
    setMenuOpen(o => !o)
    if (status || !canFollow) return
    api.users.socialStatus(u.id)
      .then(s => { setStatus(s || {}); setRestricting(!!s?.isRestricting) })
      .catch(() => setStatus({}))
  }
  const closeMenu = () => { setMenuOpen(false); moreRef.current?.focus() }

  const toggleRestrict = () => {
    const was = !!restricting
    setRestricting(!was)
    ;(was ? api.users.unrestrict(u.id) : api.users.restrict(u.id))
      .then(() => showToast(was ? `Restriction removed for @${u.handle}` : `Restricted @${u.handle} — their comments show only to them`))
      .catch(() => { setRestricting(was); showToast('Could not update restriction', 'err') })
  }

  const followLabel = following ? 'Following' : followsYou ? 'Follow back' : 'Follow'
  const items = [
    { key: 'profile', icon: 'user', label: 'View profile', run: onOpen },
    canFollow && !status?.isBlockedByThem && { key: 'message', icon: 'chat', label: 'Message', run: () => onMessage(u) },
    canFollow && !pending && { key: 'follow', icon: following ? 'userminus' : 'follow', label: following ? 'Unfollow' : followLabel, run: toggle },
    canFollow && { key: 'restrict', icon: restricting ? 'eye' : 'eyeoff', label: restricting ? 'Remove restriction' : 'Restrict', run: toggleRestrict,
      hint: restricting == null && status == null ? 'Checking…' : (restricting ? 'Their comments are hidden from others' : 'Hide their comments from others') },
    canFollow && followsYou && { key: 'remove', icon: 'userminus', label: 'Remove follower', run: () => onRemove(u), danger: true },
    canFollow && { key: 'block', icon: 'block', label: 'Block', run: () => onBlock(u), danger: true },
    canFollow && { key: 'report', icon: 'flag', label: 'Report', run: () => openReport({ targetType: 'USER', targetId: u.id, targetLabel: '@' + u.handle }) },
  ].filter(Boolean)

  return (
    <div className={'fp-row' + (menuOpen ? ' is-open' : '')}>
      <button type="button" className="fp-who" onClick={onOpen} title={`Open @${u.handle}`}>
        <Avatar initials={u.initials} color={u.avc} size={52} src={u.profileImage}/>
        <span className="fp-id">
          <span className="fp-name">
            <b dir="auto">{u.full}</b>
            {u.badges?.length ? <Badges items={u.badges} max={1}/> : (u.verified && <Verify scholar={u.role === 'SCHOLAR'}/>)}
          </span>
          <small className="fp-sub">
            <span className="fp-handle">@{u.handle}</span>
            {u.field ? <span className="fp-field" dir="auto"> · {u.field}</span> : null}
          </small>
        </span>
      </button>

      <div className="fp-act">
        {isMe ? (
          <span className="fp-you">You</span>
        ) : canFollow && (
          <button type="button"
            className={'fp-btn' + (following ? ' is-following' : ' is-primary') + (pending ? ' is-pending' : '')}
            disabled={busy || pending} aria-busy={busy || pending}
            onClick={toggle}
            title={following ? 'Unfollow' : followLabel}>
            <Icon name={following ? 'followed' : 'follow'} className="sm"/>
            <span>{pending ? '…' : followLabel}</span>
          </button>
        )}
        {!isMe && (
          <button type="button" ref={moreRef} className="fp-more" onClick={openMenu}
            aria-label={`More options for ${u.full}`} aria-haspopup="menu" aria-expanded={menuOpen}>
            <Icon name="more" className="sm"/>
          </button>
        )}
      </div>

      <Popover anchorRef={moreRef} open={menuOpen} onClose={closeMenu} className="fp-menu" ariaLabel={`Options for ${u.full}`} align="end">
        <div role="none" className="ch-menu-rove" onKeyDown={onMenuKeys}>
          <div className="fp-menu-head" aria-hidden="true">
            <Avatar initials={u.initials} color={u.avc} size={30} src={u.profileImage}/>
            <span><b dir="auto">{u.full}</b><small>@{u.handle}</small></span>
          </div>
          {items.map((it, i) => (
            <button key={it.key} type="button" role="menuitem"
              tabIndex={i === menuIdx ? 0 : -1}
              ref={(el) => { itemRefs.current[i] = el }}
              className={'ch-menu-item fp-mi' + (it.danger ? ' danger' : '')}
              onClick={(e) => { e.stopPropagation(); closeMenu(); it.run() }}
              onMouseEnter={() => setMenuIdx(i)}>
              <Icon name={it.icon} className="sm"/>
              <span className="fp-mi-t"><span>{it.label}</span>{it.hint && <small>{it.hint}</small>}</span>
            </button>
          ))}
        </div>
      </Popover>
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
  const shellRef = React.useRef(null)
  const bodyRef = React.useRef(null)
  const sentinelRef = React.useRef(null)
  useModalFocus(shellRef, '.fp-tab[aria-selected="true"]')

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
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) loadMore() }, { root: bodyRef.current, rootMargin: '160px' })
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

  return (
    <div className="dlg-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={shellRef} className="dlg follow-list" role="dialog" aria-modal="true" aria-labelledby="fp-title"
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>

        <div className="fp-head">
          <div className="fp-head-row">
            <h3 id="fp-title">{heading}</h3>
            <button type="button" className="dlg-x" onClick={onClose} aria-label="Close"><Icon name="close" className="sm"/></button>
          </div>

          <div className="fp-tabs" role="tablist" aria-label="Followers or following">
            {[['followers', 'Followers'], ['following', 'Following']].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} aria-controls="fp-list"
                className={'fp-tab' + (tab === key ? ' on' : '')} onClick={() => setTab(key)}>
                <span>{label}</span>
                {typeof counts[key] === 'number' && <span className="fp-n">{fmt(counts[key])}</span>}
              </button>
            ))}
          </div>

          <label className="fp-search">
            <Icon name="search" className="sm"/>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" spellCheck={false}
              placeholder={tab === 'following' ? 'Search people you follow' : 'Search followers'} aria-label="Search this list"/>
            {q && <button type="button" className="fp-search-x" onClick={() => setQ('')} aria-label="Clear search"><Icon name="close" className="xs"/></button>}
          </label>
        </div>

        <div id="fp-list" ref={bodyRef} className="dlg-body fp-body" role="tabpanel">
          {rows == null ? (
            <div className="fp-skel" role="status" aria-label="Loading people">
              {SKELETON.map(i => (
                <div key={i} className="fp-skel-row" style={{ '--i': i }}>
                  <span className="fp-skel-av"/><span className="fp-skel-l"><i/><i/></span><span className="fp-skel-b"/>
                </div>
              ))}
            </div>
          ) : !shown.length ? (
            <EmptyState icon={q ? 'search' : 'follow'} title={emptyTitle} sub={emptySub}/>
          ) : (
            <div className="fp-list">
              {shown.map(u => (
                <PersonRow key={u.id} u={u} meId={meId} ownList={ownList} list={tab}
                  onOpen={() => go(u.id)} onMessage={message} onRemove={removeFollower} onBlock={block}/>
              ))}
            </div>
          )}

          {rows != null && hasMore && (
            <div className="fp-foot">
              {q && <p className="fp-hint">Matching among the {rows.length} loaded so far.</p>}
              <span ref={sentinelRef} className="fp-sentinel" aria-hidden="true"/>
              <button type="button" className="fp-load" onClick={loadMore} disabled={more} aria-busy={more}>
                {more ? 'Loading…' : 'Show more'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
