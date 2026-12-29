/* =========================================================
   Search building blocks shared by Explore, the search page, tag pages and the people page.
   Tailwind + theme classes (docs/web/PORT_GUIDE.md); the rows follow the mobile app's EngineRows.

   · HighlightedText — a caption with the server's highlight ranges drawn as a soft OXFORD BLUE tint (class .sr-hl).
     Never yellow; never <mark>'s default. A highlight is never the only cue (the row also names the layer that
     matched). Direction is decided per text block (dir="auto"), so Latin inside Arabic stays readable.
   · TagChip — a pill that opens the tag page.
   · ResultCard — one reel/post result row: thumbnail, author, highlighted caption, tag chips, "matched on", social proof.
   · PersonRow, TagCardBlock, SupportCard, ResultSkeleton.
   · SectionTitle, Chip, ChipRow, Note, LoadMore — the small shared pieces of these pages.
   ========================================================= */
import React from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { clsx as cn } from 'clsx'   // plain join: tailwind-merge would read the theme's text sizes (text-footnote …) as colours and drop one
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { FollowButton } from '../FollowButton.jsx'
import { pt } from '../../lib/privacyStrings.js'
import { Icon, Avatar, Verify, fmt } from '../ui.jsx'
import { assetUrl } from '../../api/config.js'
import { segmentHighlights, captionRanges, matchedKeys, contentHref, tagHref, formatCount } from '../../lib/searchText.js'

export const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'
/** The pill look for the shared (old) FollowButton: Tailwind utilities win over its legacy `.btn` rules. */
export const FOLLOW_PILL = 'h-8 min-h-8 flex-none rounded-pill px-4 text-sm font-semibold'

/** Caption text with highlight ranges. `ranges` are [start, end) UTF-16 units of `text`. */
export function HighlightedText({ text, ranges, className = '', as: Tag = 'span' }) {
  const parts = React.useMemo(() => segmentHighlights(text, ranges), [text, ranges])
  return (
    <Tag className={className} dir="auto">
      {parts.map((p, i) => (p.hit
        ? <mark key={i} className="sr-hl">{p.text}</mark>
        : <React.Fragment key={i}>{p.text}</React.Fragment>))}
    </Tag>
  )
}

/* ---------------------------------------------------------- small shared pieces */

/** A section heading inside a results page: quiet, with an optional action at the end. */
export function SectionTitle({ icon, children, action, id, className }) {
  return (
    <div className={cn('flex min-h-11 items-center justify-between gap-3 px-4 pt-4 sm:px-0', className)}>
      <h2 id={id} className="flex min-w-0 items-center gap-2 text-lg font-bold text-foreground [&_.ico]:size-5 [&_.ico]:text-muted-foreground">
        {icon && <Icon name={icon}/>}<span className="truncate">{children}</span>
      </h2>
      {action}
    </div>
  )
}

/** The quiet text button at the end of a section heading ("See all", "Clear"). */
export function TextAction({ className, children, ...rest }) {
  return (
    <button type="button" className={cn('inline-flex min-h-11 flex-none items-center gap-1 rounded-pill px-2 text-sm font-semibold text-link hover:underline sm:min-h-9 [&_.ico]:size-4', FOCUS, className)} {...rest}>
      {children}
    </button>
  )
}

const CHIP = 'inline-flex h-9 max-w-full flex-none items-center gap-1.5 whitespace-nowrap rounded-pill px-4 text-sm font-semibold no-underline transition-colors'
const CHIP_TONE = {
  soft: 'bg-accent text-accent-foreground hover:bg-accent/70',
  quiet: 'bg-muted text-foreground hover:bg-accent',
  ghost: 'bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground',
  on: 'bg-primary text-primary-foreground',
}

/** A pill button (a recent search, a related search, a filter that is not a tab). */
export function Chip({ icon, on = false, tone = 'quiet', className, children, ...rest }) {
  return (
    <button type="button" className={cn(CHIP, CHIP_TONE[on ? 'on' : tone], FOCUS, '[&_.ico]:size-4', className)} {...rest}>
      {icon && <Icon name={icon}/>}{children}
    </button>
  )
}

/** Chips that wrap (the default) or scroll sideways on one line (`rail`). */
export function ChipRow({ rail = false, className, children, ...rest }) {
  return (
    <div className={cn('flex gap-2 px-4 sm:px-0', rail ? 'overflow-x-auto [scrollbar-width:none]' : 'flex-wrap', className)} {...rest}>{children}</div>
  )
}

/** A soft, full-width notice (offline, degraded, restricted tag …). */
export function Note({ icon = 'info', tone = 'info', className, children, ...rest }) {
  return (
    <p className={cn('mx-4 flex items-start gap-2 rounded-card px-3 py-2.5 text-sm sm:mx-0 [&_.ico]:mt-0.5 [&_.ico]:size-4 [&_.ico]:flex-none',
      tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-info-soft text-info', className)} {...rest}>
      <Icon name={icon}/><span className="min-w-0">{children}</span>
    </p>
  )
}

/** The "load more" button under a paged list (the sentinel above it loads the page on its own). */
export function LoadMore({ busy, onClick, children }) {
  return (
    <div className="flex justify-center px-4 py-4">
      <Button variant="secondary" size="lg" disabled={busy} onClick={onClick}>{children}</Button>
    </div>
  )
}

/** A tag chip. `tag` is a key string or { key, displayName, postCount }. */
export function TagChip({ tag, count, lang = 'en', onOpen, className = '' }) {
  const navigate = useNavigate()
  const key = typeof tag === 'string' ? tag : tag.key
  const label = typeof tag === 'string' ? `#${tag}` : (tag.displayName || `#${tag.key}`)
  const n = count ?? (typeof tag === 'object' ? tag.postCount : null)
  return (
    <a
      className={cn(CHIP, CHIP_TONE.soft, FOCUS, className)}
      href={tagHref(key)}
      onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); onOpen?.(key); navigate(tagHref(key)) }}
    >
      <bdi dir="auto" className="truncate">{label}</bdi>
      {n > 0 && <span className="text-xs font-medium text-muted-foreground">{formatCount(n, lang)}</span>}
    </a>
  )
}

/** Thumbnail with a graceful dead-image fallback (a moderated/withheld file must never show a broken glyph). */
function Thumb({ src, reel, durationSec }) {
  const [dead, setDead] = React.useState(false)
  React.useEffect(() => { setDead(false) }, [src])
  const url = src ? assetUrl(src) : ''
  return (
    <span className={cn('relative block flex-none overflow-hidden rounded-md bg-sunken', reel ? 'h-28 w-[4.5rem] sm:h-32 sm:w-20' : 'size-[4.5rem] sm:size-24')} aria-hidden="true">
      {url && !dead
        ? <img className="size-full object-cover" src={url} alt="" loading="lazy" decoding="async" onError={() => setDead(true)}/>
        : <span className="grid size-full place-items-center text-muted-foreground [&_.ico]:size-6"><Icon name={reel ? 'reels' : 'image'}/></span>}
      {reel && (
        <span className="absolute bottom-1 start-1 inline-flex items-center gap-1 rounded-sm bg-scrim px-1.5 py-0.5 text-micro font-semibold tabular-nums text-primary-foreground [&_.ico]:size-2.5">
          <Icon name="play"/>{durationSec ? fmtDuration(durationSec) : null}
        </span>
      )}
    </span>
  )
}
const fmtDuration = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/**
 * One result row. `onOpen(item, position)` is called before navigating (feedback CLICK); `observe(el, item, position)`
 * lets the page register the row for impression/dwell tracking.
 */
export const ResultCard = React.memo(function ResultCard({ item, position, t, onOpen, observe }) {
  const navigate = useNavigate()
  const ref = React.useRef(null)
  React.useEffect(() => { if (observe && ref.current) return observe(ref.current, item, position) }, [observe, item, position])

  const href = contentHref(item)
  const ranges = React.useMemo(() => captionRanges(item.highlights), [item.highlights])
  const layers = matchedKeys(item.matchedOn)
  const author = item.author || {}
  const counters = item.item || {}
  const open = (e) => {
    if (e.target.closest?.('a,button')) return
    onOpen?.(item, position)
    navigate(href)
  }
  const reel = item.contentType === 'REEL'
  const meta = 'inline-flex items-center gap-1 [&_.ico]:size-3.5'

  return (
    <article ref={ref} data-nb-row tabIndex={-1} onClick={open}
      className={cn('flex cursor-pointer gap-3 px-4 py-3 transition-colors hover:bg-muted/60 sm:-mx-3 sm:rounded-lg sm:px-3', FOCUS)}
      aria-label={author.displayName ? `${author.displayName}: ${(item.caption || '').slice(0, 80)}` : undefined}>
      <Thumb src={item.thumbnailUrl} reel={reel} durationSec={item.durationSec}/>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <header className="flex min-w-0 items-center gap-2">
          <Avatar size={22} src={author.avatarUrl ? assetUrl(author.avatarUrl) : undefined} initials={(author.displayName || author.handle || '?').slice(0, 1).toUpperCase()}/>
          <span className="truncate text-sm font-semibold text-foreground" dir="auto">{author.displayName || author.handle}</span>
          {author.handle && <span className="flex-none text-footnote text-muted-foreground" dir="ltr"><bdi dir="ltr">@{author.handle}</bdi></span>}
        </header>
        {item.caption
          ? (
            <Link to={href} className={cn('rounded-sm text-callout leading-normal text-foreground no-underline', FOCUS)} onClick={() => onOpen?.(item, position)}>
              <HighlightedText text={item.caption} ranges={ranges} className="line-clamp-3 [unicode-bidi:plaintext]"/>
            </Link>
          )
          : <Link to={href} className={cn('rounded-sm text-callout text-muted-foreground no-underline', FOCUS)} onClick={() => onOpen?.(item, position)}>{reel ? t('search.tab.reels') : t('search.tab.posts')}</Link>}
        {item.tags?.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {item.tags.slice(0, 6).map(k => <TagLink key={k} tag={k}/>)}
          </div>
        )}
        <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 text-footnote text-muted-foreground">
          {layers.map(k => <span key={k} className={meta}><Icon name="check"/>{t(k)}</span>)}
          {item.social?.label === 'FRIEND_LIKED' && (
            <span className={cn(meta, 'font-semibold text-link')}><Icon name="users"/>
              {item.social.count > 1 ? t('search.friend_liked_many', { count: item.social.count }) : t('search.friend_liked')}
            </span>
          )}
          {counters.reactionCount > 0 && <span className={meta} title="Likes"><Icon name="heart"/>{fmt(counters.reactionCount)}</span>}
          {counters.commentCount > 0 && <span className={meta} title="Comments"><Icon name="comment"/>{fmt(counters.commentCount)}</span>}
        </footer>
      </div>
    </article>
  )
})

/** A tag inside a result row: plain accent text, like the mobile row (the pill form is TagChip). */
function TagLink({ tag }) {
  const navigate = useNavigate()
  return (
    <a href={tagHref(tag)} className={cn('rounded-sm text-footnote font-semibold text-link no-underline hover:underline', FOCUS)}
      onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); e.stopPropagation(); navigate(tagHref(tag)) }}>
      <bdi dir="auto">#{tag}</bdi>
    </a>
  )
}

/** A person: round avatar, name, handle, pill Follow. */
export function PersonRow({ person, t, meId, followState, isPrivate }) {
  const navigate = useNavigate()
  const open = () => navigate(`/u/${person.id}`)
  return (
    <div data-nb-row className="flex items-center gap-3 px-4 py-2 sm:px-0">
      <button type="button" onClick={open} className={cn('flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg text-start', FOCUS)}>
        <Avatar size={44} src={person.avatarUrl ? assetUrl(person.avatarUrl) : undefined} initials={(person.displayName || person.handle || '?').slice(0, 1).toUpperCase()}/>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1 text-base font-semibold text-foreground">
            <span className="truncate" dir="auto">{person.displayName || person.handle}</span>
            {person.verified && <Verify/>}
            {isPrivate && <span className="flex-none text-muted-foreground [&_.ico]:size-3.5"><Icon name="lock" aria-label={pt('privateLock')}/></span>}
          </span>
          <span className="truncate text-footnote text-muted-foreground" dir="ltr"><bdi dir="ltr">@{person.handle}</bdi></span>
        </span>
        {person.matchedOn === 'handle' && <span className="hidden flex-none text-footnote text-muted-foreground sm:inline">{t('search.people_match.handle')}</span>}
      </button>
      {meId && String(meId) !== String(person.id) && (
        <FollowButton userId={person.id} meId={meId} seed={followState || person.followState || undefined} seedPrivate={isPrivate} className={FOLLOW_PILL}/>
      )}
    </div>
  )
}

/** The tag card shown first for tag-intent queries. */
export function TagCardBlock({ tag, lang, t }) {
  const navigate = useNavigate()
  if (!tag) return null
  const desc = tag.description?.[lang] || tag.description?.en
  return (
    <div className="px-4 py-2 sm:px-0">
      <button type="button" onClick={() => navigate(tagHref(tag.key))}
        className={cn('flex w-full items-center gap-3 rounded-card bg-accent p-4 text-start transition-colors hover:bg-accent/70', FOCUS)}>
        <span className="grid size-10 flex-none place-items-center rounded-full bg-card text-accent-foreground [&_.ico]:size-5"><Icon name="hash"/></span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b className="truncate text-lg font-bold text-foreground" dir="auto">{tag.displayName}</b>
          <span className="text-footnote text-muted-foreground">{t('tag.page.posts', { count: tag.postCount, countText: formatCount(tag.postCount, lang) })}{tag.trending ? ` · ${t('search.trending')}` : ''}</span>
          {desc && <span className="line-clamp-2 text-footnote text-text-secondary" dir="auto">{desc}</span>}
        </span>
        <span className="flex-none text-muted-foreground rtl:-scale-x-100 [&_.ico]:size-4"><Icon name="chevright"/></span>
      </button>
    </div>
  )
}

/** Support-resource card for sensitive queries. The server sends only a key; the wording is an owner decision. */
/* The owner's own wording wins when the server carries it (BF2: `title`, `body`, `linkUrl`, `linkLabel`, already in
   the query's language or English); otherwise the localized key, then the generic line. The link is only ever
   https:// or tel: (the server validates it) — checked again here before it becomes an href. */
const SAFE_SUPPORT_LINK = /^(https:\/\/|tel:)/i
export function SupportCard({ card, t }) {
  if (!card) return null
  const keyed = t(card.messageKey) === card.messageKey ? t('search.support.generic') : t(card.messageKey)
  const title = card.title || t('search.support.title')
  const text = card.body || keyed
  const link = card.linkUrl && SAFE_SUPPORT_LINK.test(card.linkUrl) ? card.linkUrl : null
  return (
    <aside className="mx-4 flex gap-3 rounded-card bg-accent p-4 sm:mx-0" role="note" lang={card.language || undefined}>
      <span className="flex-none text-accent-foreground [&_.ico]:size-5"><Icon name="info"/></span>
      <div className="flex min-w-0 flex-col gap-1">
        <b className="text-callout font-bold text-foreground" dir="auto">{title}</b>
        <p className="text-callout text-foreground" dir="auto">{text}</p>
        {link && (
          <a href={link} target={link.startsWith('tel:') ? undefined : '_blank'} rel="noopener noreferrer" dir="auto"
            className={cn('mt-1 self-start rounded-sm text-sm font-semibold text-link underline underline-offset-2', FOCUS)}>
            {card.linkLabel || link}
          </a>
        )}
      </div>
    </aside>
  )
}

/** Loading rows with the shape of a result row (thumbnail + three lines). */
export function ResultSkeleton({ rows = 4 }) {
  return (
    <div className="flex flex-col" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex gap-3 px-4 py-3 sm:px-0">
          <Skeleton className="size-[4.5rem] flex-none rounded-md sm:size-24"/>
          <div className="flex min-w-0 flex-1 flex-col gap-2.5 pt-1">
            <Skeleton className="h-3.5 w-2/5"/>
            <Skeleton className="h-3.5 w-11/12"/>
            <Skeleton className="h-3.5 w-3/5"/>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Loading rows with the shape of a person row. */
export function PeopleSkeleton({ rows = 4 }) {
  return (
    <div className="flex flex-col" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-2.5 sm:px-0">
          <Skeleton className="size-11 flex-none rounded-full"/>
          <div className="flex min-w-0 flex-1 flex-col gap-2"><Skeleton className="h-3.5 w-2/5"/><Skeleton className="h-3 w-1/4"/></div>
          <Skeleton className="h-8 w-20 flex-none rounded-pill"/>
        </div>
      ))}
    </div>
  )
}
