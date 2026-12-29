/* =========================================================
   Reels viewer — the info block on the START side (spec §2, §3, §4, §5.4, §8).

     [Reposted by @friend] · [Remix with @original]
     (avatar) @handle [badge] · 3d   [Follow]
     A friend liked this · featured comment
     Caption with #tags and @mentions … more
     ♪ Original sound · @sara.k

   · @handle is one isolated left-to-right run (<bdi dir="ltr">), so the @ never jumps on a right-to-left page; a
     display name (only when there is no handle) is an auto-direction <bdi>. The name truncates FIRST; badge, date and
     the Follow pill never shrink. The badge comes from the server's `verified` flag only.
   · The date is the short label from the server-corrected clock, refreshed by ONE shared minute timer; tapping it
     shows the full date in the viewer's zone and language. Screen readers always get the full form.
   · THE CAPTION OPENS IN PLACE (owner's standing rule; mobile ReelCard does the same): closed it is one line ending in
     "… more"; open it is the whole text, scrolling inside the block if it is long, ending in "less". Never a sheet,
     never a separate button under the text.
   Everything here is drawn over video: white ink from the theme's overlay role, a soft shade behind the letters.
   ========================================================= */
import React from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Avatar, Verify, linkify, Icon } from '../ui.jsx'
import { shortDateLabel, fullDateLabel, reelText, publishedAtOf } from '../../lib/reelFormat.js'
import { cleanHandle } from '../../lib/reelNames.js'
import { followPill, creatorLabel, creatorA11y, splitTemplate } from '../../lib/reelView.js'
import { captionBlocks, captionDir } from '../../lib/reelCaption.js'
import { LimitedText } from '../textmod/LimitedText.jsx'

const QUIET = 'nbr-shadow text-footnote text-overlay-foreground/85'
const INLINE_BTN = 'nbr-shadow flex-none rounded-sm font-bold text-overlay-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-overlay-foreground'

function Caption({ text, lang, translated, onShowOriginal, reelId }) {
  const [open, setOpen] = React.useState(false)
  React.useEffect(() => { setOpen(false) }, [reelId])
  /* "more" shows only when the one-line view really cuts the caption (measured), or the text has several lines. */
  const lineRef = React.useRef(null)
  const multi = /\n/.test(text.trim())
  /* The row follows the caption's own direction, so "more" sits where the cut text ends (left for Arabic script). */
  const dir = captionDir(text)
  const [cut, setCut] = React.useState(multi)
  React.useLayoutEffect(() => {
    const el = lineRef.current
    if (!el) return undefined
    const check = () => setCut(multi || el.scrollWidth > el.clientWidth + 1)
    check()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text, multi, open])
  const blocks = React.useMemo(() => (open ? captionBlocks(text) : []), [open, text])
  const original = translated && onShowOriginal
    ? <button type="button" data-reel-original className={cn(INLINE_BTN, 'ms-2 text-footnote')} onClick={onShowOriginal}>{reelText('showOriginal', lang)}</button>
    : null

  if (!open) {
    return (
      <div className="nbr-caption flex min-w-0 items-baseline gap-1 text-callout leading-relaxed text-overlay-foreground" data-reel-caption data-open="false"
        dir={dir === 'auto' ? undefined : dir}>
        <p ref={lineRef} dir="auto" lang={translated ? lang : undefined}
          className={cn('nbr-shadow min-w-0 flex-1 truncate', cut && 'cursor-pointer')}
          onClick={cut ? (e) => { if (!e.target.closest('a')) setOpen(true) } : undefined}>{linkify(text)}</p>
        {cut && (
          <button type="button" data-reel-more aria-expanded="false" className={INLINE_BTN} onClick={() => setOpen(true)}>
            {reelText('showMore', lang)}
          </button>
        )}
        {original}
      </div>
    )
  }
  return (
    <div className="nbr-caption max-h-[38dvh] overflow-y-auto overscroll-contain text-callout leading-relaxed text-overlay-foreground [scrollbar-width:thin]"
      data-reel-caption data-open="true" lang={translated ? lang : undefined}>
      {blocks.map((b, i) => {
        const last = i === blocks.length - 1
        return b.blank
          ? <div key={i} className="h-2" aria-hidden="true"/>
          : (
            <p key={i} dir="auto" className="nbr-shadow whitespace-pre-wrap [overflow-wrap:anywhere]">
              {linkify(b.text)}
              {last && <>{' '}<button type="button" data-reel-less aria-expanded="true" className={INLINE_BTN} onClick={() => setOpen(false)}>{reelText('showLess', lang)}</button>{original}</>}
            </p>
          )
      })}
    </div>
  )
}

export function ReelInfo({
  reel, lang, digits, now, timeZone,
  isSelf, followState, justFollowed, onFollow,
  onProfile, onOpenComments,
  soundLabel, onSound, overlaySpoken, headline, translated, onShowOriginal,
  statusSlot,
}) {
  const [showFull, setShowFull] = React.useState(false)
  React.useEffect(() => { setShowFull(false) }, [reel?.id])
  const { handle, name } = creatorLabel(reel)
  const a = reel?._author || {}
  const at = publishedAtOf(reel)
  const state = reel?.ownerStatus?.state
  const hideDate = state === 'PROCESSING' || state === 'UNDER_REVIEW' || state === 'SCHEDULED'
  const short = at && !hideDate ? shortDateLabel(at, { now, lang, timeZone, digits }) : ''
  const full = at ? fullDateLabel(at, { lang, timeZone, digits }) : ''
  const pill = followPill(followState, { isSelf, justFollowed })
  const label = creatorA11y(reel, { lang, now })
  const caption = translated || reel?.body || ''
  const featured = reel?.featuredComment
  const social = reel?._reel?.social?.headline && headline ? headline(reel._reel.social.headline) : null
  const friendCount = reel?.social?.count

  return (
    <div className="flex flex-col gap-2 text-start">
      {statusSlot}
      {reel?.repostedBy && (
        <div className={cn(QUIET, 'inline-flex items-center gap-1.5 font-semibold [&_.ico]:size-3.5')}>
          <Icon name="repost"/>
          {splitTemplate(reelText('repostedBy', lang, { handle: '%%H%%' }), '%%H%%').map((part, i) => (part === null
            ? <bdi key={i} dir="ltr">@{cleanHandle(reel.repostedBy.handle)}</bdi>
            : <span key={i}>{part}</span>))}
        </div>
      )}
      {reel?.remixOf && (
        <div className={cn(QUIET, 'inline-flex items-center gap-1.5 font-semibold [&_.ico]:size-3.5')}>
          <Icon name="remix"/>
          {!reel.remixOf.authorHandle ? <span>{reelText('remixWithUnavailable', lang)}</span>
            : splitTemplate(reelText('remixWith', lang, { handle: '%%H%%' }), '%%H%%').map((part, i) => (part === null
              ? (reel.remixOf.available && reel.remixOf.reelId
                  ? <Link key={i} to={`/reels/${encodeURIComponent(reel.remixOf.reelId)}`} className="underline underline-offset-2"><bdi dir="ltr">@{cleanHandle(reel.remixOf.authorHandle)}</bdi></Link>
                  : <bdi key={i} dir="ltr">@{cleanHandle(reel.remixOf.authorHandle)}</bdi>)
              : <span key={i}>{part}</span>))}
        </div>
      )}

      <div className="flex min-w-0 items-center gap-2.5" role="group" aria-label={label}>
        <button type="button" onClick={onProfile} tabIndex={-1} aria-hidden="true"
          className={cn('flex-none rounded-full p-0.5 leading-none', a.hasActiveStory && 'bg-story-ring')}>
          <Avatar initials={a.initials} color={a.avc} size={38} src={a.profileImage}/>
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {/* A handle is Latin and reads left to right: when it has to be cut, it is cut at ITS end ("@ayesha_sid…"),
              also on a right-to-left page, where the box would otherwise drop the "@" and the first letters. */}
          <button type="button" onClick={onProfile} aria-label={label} dir={handle ? 'ltr' : undefined}
            className="nbr-shadow min-h-11 min-w-0 max-w-[min(55%,16rem)] flex-initial truncate rounded-sm text-start text-callout font-bold text-overlay-foreground outline-none focus-visible:ring-2 focus-visible:ring-overlay-foreground sm:min-h-8">
            {handle ? <bdi dir="ltr">@{handle}</bdi> : <bdi>{name || reelText('deletedAccount', lang)}</bdi>}
          </button>
          {a.verified && <span className="inline-flex flex-none"><Verify/></span>}
          {short && (
            <>
              <span className="flex-none text-overlay-foreground/70" aria-hidden="true">·</span>
              <button type="button" onClick={() => setShowFull(v => !v)} aria-expanded={showFull} aria-label={full} title={full}
                className={cn(QUIET, 'min-h-11 flex-none rounded-sm px-0.5 tabular-nums outline-none hover:underline focus-visible:ring-2 focus-visible:ring-overlay-foreground sm:min-h-8')}>
                <time dateTime={at}>{short}</time>
              </button>
            </>
          )}
          {pill && (
            <button type="button" data-reel-follow={pill} onClick={pill === 'done' ? undefined : onFollow} disabled={pill === 'done'}
              aria-pressed={pill === 'requested' || undefined}
              aria-label={pill === 'done' ? reelText('following', lang) : reelText(pill, lang)}
              className={cn('ms-1 inline-flex min-h-8 flex-none items-center rounded-pill px-3.5 text-footnote font-bold text-overlay-foreground outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-overlay-foreground [&_.ico]:size-3.5',
                pill === 'requested' || pill === 'done' ? 'border border-overlay-foreground/55 bg-scrim' : 'border border-overlay-foreground/90 bg-overlay-foreground/15 backdrop-blur-md hover:bg-overlay-foreground/30',
                pill === 'done' && 'nbr-follow-done')}>
              {pill === 'done' ? <Icon name="check"/> : reelText(pill, lang)}
            </button>
          )}
        </div>
      </div>
      {showFull && full && <div role="status" className="self-start rounded-md border border-overlay-foreground/25 bg-scrim px-2.5 py-1.5 text-footnote text-overlay-foreground">{full}</div>}

      {(social || friendCount > 0) && (
        <div className={cn(QUIET, 'inline-flex items-center gap-1.5')} dir="auto">
          {(reel._reel?.social?.actors || []).slice(0, 2).map((x, i) => (
            <span key={x.id || i} className="-me-2 inline-flex last-of-type:me-0.5" aria-hidden="true"><Avatar initials={(x.name || '?').slice(0, 1)} src={x.avatar} size={18}/></span>
          ))}
          <span>{social || reelText('friendLiked', lang, { n: friendCount }, friendCount)}</span>
        </div>
      )}
      {featured?.text && (
        <button type="button" onClick={onOpenComments}
          className={cn(QUIET, 'flex max-w-full items-baseline gap-1.5 overflow-hidden whitespace-nowrap rounded-sm text-start outline-none focus-visible:ring-2 focus-visible:ring-overlay-foreground')}>
          <bdi dir="ltr" className="flex-none font-bold">@{cleanHandle(featured.handle)}</bdi>
          <bdi dir="auto" className="truncate">{featured.text}</bdi>
        </button>
      )}
      {/* Text moderation v2: a caption behind a warning is one inline line with Show, in the same slot as "… more" (never a bottom sheet). */}
      {caption && (reel?.limited
        ? <LimitedText limited own={!!isSelf || reel?.limitedNote === true} decisionId={reel?.decisionId || null} className="text-overlay-foreground [&_*]:text-overlay-foreground">
            <Caption text={caption} lang={lang} translated={!!translated} onShowOriginal={onShowOriginal} reelId={reel?.id}/>
          </LimitedText>
        : <Caption text={caption} lang={lang} translated={!!translated} onShowOriginal={onShowOriginal} reelId={reel?.id}/>)}
      {overlaySpoken && <p className="sr-only">{overlaySpoken}</p>}
      {soundLabel && (
        <button type="button" onClick={onSound} disabled={!onSound}
          className="inline-flex max-w-[15rem] items-center gap-2 self-start overflow-hidden rounded-pill bg-scrim px-3 py-1.5 text-footnote font-medium text-overlay-foreground outline-none backdrop-blur-sm focus-visible:ring-2 focus-visible:ring-overlay-foreground disabled:cursor-default [&_.ico]:size-3.5 [&_.ico]:flex-none">
          <Icon name="music"/>
          <span className="truncate" dir="auto">{soundLabel}</span>
        </button>
      )}
    </div>
  )
}
