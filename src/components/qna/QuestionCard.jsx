/* =========================================================
   QuestionCard — ONE question row for every list (Q&A page, profile, saved).

   Ported to Tailwind + the Nibras theme (docs/web/PORT_GUIDE.md). Same look as the mobile card
   (nibras-mobile/src/features/qna/components/QuestionCard.tsx): a SQUARE row on the page colour, no border, no radius;
   the list paints the slim grey <Seam/> between rows. Top to bottom:
     cover 16:9 (optional; the box is reserved from the ratio, so nothing moves when the picture arrives)
     title (3 lines max) → excerpt (3 lines) → #tags as pills (first 3, +N)
     asker (circle avatar · name · @handle · time · state) → answers · views · saves · [Answer]

   variant="compact" is the dense row (small cover thumbnail at the end side, no excerpt, no call to action).
   variant="tile" is the card of the Q&A page grid (owner, 2026-12-29: no single column, fill the width): a rounded
   bordered card, cover flush at the top, no rule above the footer. A question without a cover shows more of its text,
   so a row of tiles stays level whatever the mix.
   State is Open / Answered / Closed by ANSWER COUNT — there is no "accepted" or "resolved" any more.
   No "Question" kind chip is drawn (owner removed it); `showKind` is still accepted so callers do not break.

   The whole row opens the question; every other control (asker, tag, Answer, menu) is its own link or button.
   ========================================================= */
import React from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Icon, Verify, Avatar, fmt } from '../ui.jsx'
import OptimizedImage from '../OptimizedImage.jsx'
import { authorOf } from '../../lib/userView.js'
import { bodyPreview, questionState, coverStateText, COVER_RATIO } from '../../lib/qnaView.js'
import { useQnaText } from '../../lib/qnaStrings.js'

const MAX_TAGS = 3
const EXCERPT_CHARS = 240
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function QuestionStatePill({ q, className }) {
  const st = questionState(q)
  const { t } = useQnaText()
  return (
    <span className={cn('nb inline-flex h-6 flex-none items-center rounded-pill px-2.5 text-xs font-semibold leading-none',
      st === 'answered' ? 'bg-success-soft text-success' : 'bg-muted text-muted-foreground', className)}>{t('state.' + st)}</span>
  )
}

/** Tags as round pills that open the tag page. One row; a pill may shrink with an ellipsis, the "+N" never does. */
export function QuestionTags({ tags = [], max = 0, wrap = false, className }) {
  if (!tags.length) return null
  const shown = max ? tags.slice(0, max) : tags
  return (
    <div className={cn('flex min-w-0 items-center gap-1.5', wrap ? 'flex-wrap' : 'overflow-hidden', className)}>
      {shown.map(tag => (
        <Link key={tag} to={`/tags/${encodeURIComponent(tag)}`} dir="auto" onClick={e => e.stopPropagation()}
          className={'inline-block h-7 min-w-0 truncate rounded-pill bg-accent px-3 text-footnote font-medium leading-7 text-accent-foreground hover:bg-accent/70 ' + FOCUS}>#{tag}</Link>
      ))}
      {max > 0 && tags.length > max && <span className="flex-none px-1 text-footnote text-muted-foreground"><bdi dir="ltr">+{tags.length - max}</bdi></span>}
    </div>
  )
}

function Cover({ cover, eager = false, small = false, className }) {
  const { t, lang } = useQnaText()
  if (!cover) return null
  const box = cn('relative overflow-hidden bg-muted', small ? 'w-28 flex-none rounded-md' : 'w-full', className)
  if (!cover.url) {                                       // owner-only: still under review / not approved (no url yet)
    const rejected = cover.status === 'REJECTED'
    return (
      <div className={cn(box, 'flex items-center justify-center gap-2 p-3 text-center text-sm font-semibold text-text-secondary')} style={{ aspectRatio: String(COVER_RATIO) }} role="status">
        <Icon name={rejected ? 'close' : 'clock'} className="size-4 flex-none"/>
        {!small && <span>{coverStateText(cover.status, lang)}</span>}
      </div>
    )
  }
  return (
    <div data-qc-cover="" className={cn(box, '[&_.oi-pic]:block [&_.oi-pic]:size-full [&_picture]:block [&_picture]:size-full')} style={{ aspectRatio: String(COVER_RATIO) }}>
      <OptimizedImage media={{ ...cover, width: undefined, height: undefined }} width={undefined} height={undefined}
        use={small ? 'thumb' : 'feed'} alt={cover.alt || ''} loading={eager ? 'eager' : 'lazy'} className="block size-full object-cover"
        sizes={small ? '120px' : '(max-width: 720px) 100vw, 640px'} deadLabel={t('cover.unavailable')}/>
    </div>
  )
}

function Stat({ icon, n, label, strong, className }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', className)} title={label}>
      <Icon name={icon} className="size-4"/>
      <span aria-hidden="true" className={cn('tabular-nums', strong && 'font-semibold text-text-secondary')}>{fmt(n)}</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}

export function QuestionCard({
  q, variant = 'card', eager = false, showAuthor = true, className = '', asker: askerOverride, timeLabel,
  counts, menu, cardRef,
}) {
  const navigate = useNavigate()
  const { t } = useQnaText()
  const u = askerOverride || authorOf(q)
  const st = questionState(q)
  const open = () => navigate(`/qna/${q.id}`)
  const answer = e => { e.stopPropagation(); navigate(`/qna/${q.id}#answer`) }
  const prev = React.useMemo(() => bodyPreview(q.body, EXCERPT_CHARS), [q.body])
  const tags = q.tags || []
  const canAnswer = st !== 'closed' && !q.answersLocked && q.acceptsNewAnswers !== false
  const nAnswers = counts ? counts.a : q.answers || 0
  const nViews = counts ? counts.v : q.views || 0
  const nSaves = counts && counts.s != null ? counts.s : q.saves || 0
  const compact = variant === 'compact'
  const stop = e => e.stopPropagation()
  const Who = q.author ? Link : 'span'
  const whoProps = q.author ? { to: `/u/${q.author}`, onClick: stop } : {}

  const title = (
    <h3 dir="auto" className={cn('font-bold text-foreground break-words', compact ? 'line-clamp-2 text-lg leading-snug' : 'line-clamp-3 text-xl leading-snug')}>
      <Link to={`/qna/${q.id}`} onClick={stop} className={cn('rounded-sm text-inherit hover:underline', FOCUS)}>{q.title}</Link>
    </h3>
  )
  const asker = showAuthor && (
    <div className="flex min-w-0 items-center gap-2.5">
      <Who {...whoProps} aria-hidden="true" tabIndex={-1} className="flex-none rounded-full"><Avatar initials={u.initials} color={u.avc} size={compact ? 28 : 32} src={u.profileImage}/></Who>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1 text-sm leading-tight text-foreground">
          <Who {...whoProps} className={cn('truncate rounded-sm font-semibold text-inherit', q.author && 'hover:underline', FOCUS)}><bdi dir="auto">{u.full}</bdi></Who>
          {u.verified && <Verify/>}
        </div>
        <div className="truncate text-footnote leading-tight text-muted-foreground"><bdi dir="ltr">@{u.handle}</bdi> · {timeLabel || q.time}{q.topic ? <> · <span dir="auto">{q.topic}</span></> : null}</div>
      </div>
      <QuestionStatePill q={q}/>
      {menu && <span className="inline-flex flex-none" onClick={stop}>{menu}</span>}
    </div>
  )
  const stats = (
    <div className="flex min-w-0 items-center gap-4 text-footnote text-muted-foreground">
      <Stat icon="comment" n={nAnswers} strong label={t('card.a11y.answers', { count: nAnswers })}/>
      <Stat icon="eye" n={nViews} label={t('card.a11y.views', { count: nViews })}/>
      <Stat icon="bookmark" n={nSaves} label={t('card.a11y.saves', { count: nSaves })} className="max-[22.5rem]:hidden"/>
    </div>
  )

  if (compact) {
    return (
      <article ref={cardRef} data-qid={q.id} data-qc="compact" onClick={open}
        className={cn('nb flex cursor-pointer items-start gap-3 bg-background px-4 py-3', className)}>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {title}
          {asker}
          {stats}
        </div>
        {q.cover && <Cover cover={q.cover} small/>}
      </article>
    )
  }

  if (variant === 'tile') {
    return (
      <article ref={cardRef} data-qid={q.id} data-qc="tile" onClick={open}
        className={cn('nb flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-card border border-border bg-card transition-shadow hover:shadow-md', className)}>
        {q.cover && <Cover cover={q.cover} eager={eager}/>}
        <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-4">
          <h3 dir="auto" className="line-clamp-3 text-lg font-bold leading-snug text-foreground break-words">
            <Link to={`/qna/${q.id}`} onClick={stop} className={cn('rounded-sm text-inherit hover:underline', FOCUS)}>{q.title}</Link>
          </h3>
          {prev.text && <p dir="auto" className={cn('text-callout leading-normal text-text-secondary break-words', q.cover ? 'line-clamp-2' : 'line-clamp-6')}>{prev.text}</p>}
          <QuestionTags tags={tags} max={MAX_TAGS}/>
          <div className="mt-auto flex flex-col gap-3 pt-2">
            {asker}
            <footer className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-2">
              {stats}
              {canAnswer
                ? <Button type="button" size="sm" onClick={answer} className="h-11 px-5 sm:h-8 sm:px-3.5"><Icon name="compose" className="size-4"/>{t('card.answer')}</Button>
                : <span className="inline-flex items-center gap-1.5 text-footnote text-muted-foreground"><Icon name="lock" className="size-4"/>{st === 'closed' ? t('state.closed') : t('card.locked')}</span>}
            </footer>
          </div>
        </div>
      </article>
    )
  }

  return (
    <article ref={cardRef} data-qid={q.id} data-qc="card" onClick={open}
      className={cn('nb flex min-w-0 cursor-pointer flex-col overflow-hidden bg-background pb-3', q.cover ? '' : 'pt-4', className)}>
      {q.cover && <Cover cover={q.cover} eager={eager}/>}
      <div className={cn('flex min-w-0 flex-1 flex-col gap-2.5 px-4', q.cover && 'pt-3')}>
        {title}
        {prev.text && <p dir="auto" className="line-clamp-3 text-base leading-normal text-text-secondary break-words">{prev.text}</p>}
        <QuestionTags tags={tags} max={MAX_TAGS}/>
        {asker && <div className="pt-1">{asker}</div>}
        <footer className="mt-auto flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-separator pt-2">
          {stats}
          {canAnswer
            ? <Button type="button" size="sm" onClick={answer} className="h-11 px-5 sm:h-8 sm:px-3.5"><Icon name="compose" className="size-4"/>{t('card.answer')}</Button>
            : <span className="inline-flex items-center gap-1.5 text-footnote text-muted-foreground"><Icon name="lock" className="size-4"/>{st === 'closed' ? t('state.closed') : t('card.locked')}</span>}
        </footer>
      </div>
    </article>
  )
}

/** Same footprint as QuestionCard so a loading list does not jump when the data arrives. */
export function QuestionCardSkeleton({ withCover = true, tile = false }) {
  return (
    <div className={cn('nb flex flex-col pb-3', tile ? 'overflow-hidden rounded-card border border-border bg-card' : 'bg-background', tile ? !withCover && 'pt-4' : withCover ? 'sm:pt-4' : 'pt-4')} data-qc-skel="" aria-hidden="true">
      {withCover && <Skeleton className={cn('w-full rounded-none', !tile && 'sm:rounded-card')} style={{ aspectRatio: String(COVER_RATIO) }}/>}
      <div className={cn('flex flex-col gap-3 px-4', withCover && 'pt-3')}>
        <Skeleton className="h-5 w-11/12"/>
        <Skeleton className="h-5 w-3/5"/>
        <Skeleton className="h-3.5 w-full"/>
        <Skeleton className="h-3.5 w-4/5"/>
        <div className="flex gap-1.5"><Skeleton className="h-7 w-20 rounded-pill"/><Skeleton className="h-7 w-16 rounded-pill"/><Skeleton className="h-7 w-12 rounded-pill"/></div>
        <div className="flex items-center gap-2.5 pt-1"><Skeleton className="size-8 flex-none rounded-full"/><div className="flex flex-1 flex-col gap-1.5"><Skeleton className="h-3 w-2/5"/><Skeleton className="h-3 w-1/4"/></div></div>
        <div className="flex h-11 items-center justify-between border-t border-separator pt-2"><Skeleton className="h-3.5 w-1/3"/><Skeleton className="h-8 w-24 rounded-pill"/></div>
      </div>
    </div>
  )
}
