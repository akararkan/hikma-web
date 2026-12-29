/* =========================================================
   Mixed home-feed cards — the RESEARCH and QUESTION
   rows that appear alongside posts in the ranked
   home feed (HOME_FEED_FRONTEND_GUIDE §2). Posts keep rendering
   through <PostCard>; these render everything else.

   The feed snapshot carries NO counters for research/Q&A
   ("the card is an invitation, the detail page is the truth"),
   so the cards show title + author + time + a kind badge + CTA.
   Live counters (guide §4) are fetched LAZILY, once, only when
   the card scrolls into view, and cached so a re-scroll is free.

   MODERATION — deliberately nothing here (contract: src/lib/moderation.js).
   Neither is a create or edit surface: they are read-only rows
   that navigate away, so there is no refusal to catch. And none of them can
   honestly wear a held badge either. A research paper that is waiting on a
   verdict is still `status: "DRAFT"` and the feed only ever carries published
   ones; a question carries NO moderation field on the wire at
   all, so the response of a held one is byte-identical to a clean one. A badge
   here could therefore only be a guess, and guessing wrong marks clean rows as
   "Checking…" in a stranger's feed. Held POSTS are the one row type that does
   say so — `status: "PENDING_REVIEW"` — and they render through <PostCard>,
   which owns the badge, the dimming and the re-check.
   ========================================================= */
import OptimizedImage from './OptimizedImage.jsx'
import React from 'react'
import { Icon, Avatar, Verify, fmt, pressKey } from './ui.jsx'
import { authorOf } from '../lib/userView.js'
import { useQnaText } from '../lib/qnaStrings.js'
import { api, assetUrl } from '../api/index.js'
import { ReactionButton } from './feed/ReactionButton.jsx'
import { LightCardMenu } from './feed/LightCardMenu.jsx'

// id → { a, b, cover } resolved meta, shared across mounts so scrolling back
// up never refires the request.
const counterCache = new Map()

/** Lazy on-screen meta fetch (guide §4). Fires one detail GET the first time the
 *  card is visible: research → reactions + comments + the authoritative COVER
 *  image (the feed-fanout snapshot's mediaUrl is often empty, so we pull the cover
 *  from the detail endpoint here); question → answers + views. Failures (404
 *  removed / 403 went private) are swallowed → no numbers / fall back to gradient. */
function useLiveCounters(item) {
  const ref = React.useRef(null)
  const [counts, setCounts] = React.useState(() => counterCache.get(item.id) || null)

  React.useEffect(() => {
    if (counts) return
    if (counterCache.has(item.id)) { setCounts(counterCache.get(item.id)); return }
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    let done = false
    const io = new IntersectionObserver(entries => {
      if (done || !entries.some(e => e.isIntersecting)) return
      done = true; io.disconnect()
      const req = item.kind === 'RESEARCH'
        ? api.research.get(item.id).then(raw => ({
            a: raw?.reactionCount || 0,
            b: raw?.commentCount || 0,
            v: raw?.viewCount || 0,
            liked: !!(raw?.currentUserReacted ?? raw?.reactedByMe ?? (raw?.myReaction === 'LIKE')),
            cover: raw?.coverImageUrl ? `center/cover no-repeat url("${assetUrl(raw.coverImageUrl)}")` : '',
          }))
        : api.qna.get(item.id).then(q => ({ a: q?.answers || 0, v: q?.views || 0 }))
      req.then(c => { counterCache.set(item.id, c); setCounts(c) }).catch(() => {})
    }, { rootMargin: '300px' })
    io.observe(el)
    return () => io.disconnect()
  }, [item.id, item.kind, counts])

  const patch = React.useCallback((fn) => setCounts(c => {
    const next = fn(c || {})
    counterCache.set(item.id, next)
    return next
  }), [item.id])
  return { ref, counts, patch }
}

/* Research supports a single LIKE (POST/DELETE /researches/{id}/reactions). Optimistic, then reconciled:
   an "already reacted / not reacted" answer is the truth, anything else rolls back. */
function useResearchLike(item, counts, patch) {
  const busy = React.useRef(false)
  return React.useCallback(() => {
    if (busy.current || !counts) return
    const was = !!counts.liked
    busy.current = true
    patch(c => ({ ...c, liked: !was, a: Math.max(0, (c.a || 0) + (was ? -1 : 1)) }))
    ;(was ? api.research.unreact(item.id) : api.research.react(item.id))
      .catch(e => {
        const code = String(e?.code || '')
        if (/ALREADY/.test(code)) { patch(c => ({ ...c, liked: true })); return }
        if (/NOT_(FOUND|REACTED)/.test(code) && was) { patch(c => ({ ...c, liked: false })); return }
        patch(c => ({ ...c, liked: was, a: Math.max(0, (c.a || 0) + (was ? 1 : -1)) }))
      })
      .finally(() => { busy.current = false })
  }, [item.id, counts, patch])
}

/* ---- the shared parts of a light row: who · kind · menu, the title link, the quiet footer ---- */

function RowHead({ u, sub, kindIcon, kindLabel, onAuthor, menu }) {
  return (
    <header className="flex items-center gap-3 px-4 pt-3">
      <button type="button" tabIndex={-1} aria-hidden="true" onClick={onAuthor} className="flex-none cursor-pointer rounded-full">
        <Avatar initials={u.initials} color={u.avc} size={40} src={u.profileImage}/>
      </button>
      <div className="min-w-0 flex-1">
        <div role="button" tabIndex={0} onKeyDown={pressKey} onClick={onAuthor}
          className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded-sm text-callout font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <b className="truncate font-semibold" dir="auto" title={u.full}>{u.full}</b>
          {u.verified && <Verify/>}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-footnote text-muted-foreground">{sub}</div>
      </div>
      <span className="inline-flex h-6 flex-none items-center gap-1 rounded-pill bg-accent px-2.5 text-xs font-medium text-accent-foreground">
        <Icon name={kindIcon} className="xs"/>{kindLabel}
      </span>
      {menu}
    </header>
  )
}

function RowTitle({ href, onOpen, children }) {
  return (
    <h3 className="px-4 pt-2.5 text-lg font-semibold leading-snug text-foreground" dir="auto">
      <a href={href} onClick={e => { e.preventDefault(); e.stopPropagation(); onOpen() }}
        className="rounded-sm text-foreground outline-none [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:ring-ring">{children}</a>
    </h3>
  )
}

const STAT = 'inline-flex h-11 flex-none items-center gap-1.5 px-2 text-sm text-muted-foreground'
const CTA = 'ms-auto inline-flex h-11 flex-none cursor-pointer items-center gap-1 rounded-pill px-3 text-sm font-semibold text-link outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring'
const ROW = 'nb cursor-pointer bg-background'

/** RESEARCH feed row → opens /research/:id. Square, borderless; the cover keeps its radius inside the row. */
export function FeedResearchCard({ item, navigate, onHide, owner }) {
  const u = authorOf(item)
  const { ref, counts, patch } = useLiveCounters(item)
  const like = useResearchLike(item, counts, patch)
  const href = `/research/${item.id}`
  const open = () => navigate(href)
  const goAuthor = e => { e.stopPropagation(); if (item.author) navigate(`/u/${item.author}`) }
  return (
    <article ref={ref} className={ROW} onClick={open}>
      <RowHead u={u} onAuthor={goAuthor} kindIcon="research" kindLabel="Research"
        sub={<span dir="auto" className="truncate">{item.time}</span>}
        menu={<LightCardMenu kind="RESEARCH" id={item.id} path={href} onHide={onHide} owner={owner}/>}/>
      <RowTitle href={href} onOpen={open}>{item.title}</RowTitle>
      <div className="mx-4 mt-3 aspect-[16/9] overflow-hidden rounded-card bg-sunken" style={{ background: (counts && counts.cover) || item.cover }} role="img" aria-label="Publication cover"/>
      <footer className="flex flex-wrap items-center gap-x-1 px-2 py-1">
        {counts && <>
          <span className="inline-flex" onClick={e => e.stopPropagation()}>
            <ReactionButton post={{ id: item.id, liked: !!counts.liked, likes: counts.a || 0 }} onLike={like}/>
          </span>
          <span className={STAT}><Icon name="comment" className="sm"/>{fmt(counts.b)}</span>
          <span className={STAT} title={`${fmt(counts.v)} views`}><Icon name="eye" className="sm"/>{fmt(counts.v)}</span>
        </>}
        <a href={href} className={CTA} onClick={e => { e.preventDefault(); e.stopPropagation(); open() }}>Open paper<Icon name="chevright" className="xs rtl:-scale-x-100"/></a>
      </footer>
    </article>
  )
}

/** QUESTION feed row → opens /qna/:id. */
export function FeedQuestionCard({ item, navigate, onHide, owner }) {
  const { t } = useQnaText()
  const u = authorOf(item)
  const { ref, counts } = useLiveCounters(item)
  const href = `/qna/${item.id}`
  const open = () => navigate(href)
  const goAuthor = e => { e.stopPropagation(); if (item.author) navigate(`/u/${item.author}`) }
  return (
    <article ref={ref} className={ROW} onClick={open}>
      <RowHead u={u} onAuthor={goAuthor} kindIcon="qna" kindLabel={t('card.kind')}
        sub={<><bdi dir="ltr" className="truncate">@{u.handle}</bdi><span aria-hidden="true">·</span><span className="flex-none" dir="auto">{item.time}</span></>}
        menu={<LightCardMenu kind="QUESTION" id={item.id} path={href} onHide={onHide} owner={owner}/>}/>
      <RowTitle href={href} onOpen={open}>{item.title}</RowTitle>
      {item.cover?.url && (
        <div className="mx-4 mt-3 aspect-[16/9] overflow-hidden rounded-card bg-sunken [&_picture]:block [&_picture]:size-full">
          <OptimizedImage media={{ ...item.cover, width: undefined, height: undefined }} use="feed" alt={item.cover.alt || ''} className="size-full object-cover" deadLabel={t('cover.unavailable')}/>
        </div>
      )}
      <footer className="flex flex-wrap items-center gap-x-1 px-2 py-1">
        {counts ? (
          <>
            <span className={STAT}><Icon name="comment" className="sm"/>{t('card.a11y.answers', { count: counts.a, countText: fmt(counts.a) })}</span>
            <span className={STAT} title={t('card.a11y.views', { count: counts.v })}><Icon name="eye" className="sm"/>{t('card.a11y.views', { count: counts.v, countText: fmt(counts.v) })}</span>
          </>
        ) : <span className={STAT}>{t('card.feed.open_q')}</span>}
        <a href={href} className={CTA} onClick={e => { e.preventDefault(); e.stopPropagation(); open() }}>{t('card.feed.answer_this')}<Icon name="chevright" className="xs rtl:-scale-x-100"/></a>
      </footer>
    </article>
  )
}
