/* =========================================================
   PeopleCards — the suggested-account card used by Explore's "People to follow" strip and the /people grid.
   It follows the mobile SuggestionCard: a soft rounded card, a round avatar, name (+ verified), handle, the reason
   line, a full-width pill action, and a quiet dismiss in the corner. Presentation only: the caller passes the
   action (the shared FollowButton, or the page's own follow toggle) and, when it has one, `onDismiss`.
   No topics, madhhab or specialisations are shown anywhere (owner, 2026-12-26).
   ========================================================= */
import { clsx as cn } from 'clsx'   // plain join: tailwind-merge would read the theme's text sizes (text-footnote …) as colours and drop one
import { Skeleton } from '@/components/ui/skeleton'
import { Icon, Avatar, Verify } from '../ui.jsx'

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'
const CARD = 'relative flex h-full min-w-0 flex-col items-center gap-3 rounded-card border border-border bg-card px-3 pb-3 pt-5 text-center'

/**
 * @param person    { full, handle, initials, avc, profileImage, verified }
 * @param reason    the why-line (already worded by the caller; never blank on the /people page)
 * @param onOpen    open the profile
 * @param onDismiss optional — shows the corner ✕ (`dismissLabel` is its accessible name)
 * @param children  the action (a pill button), stretched to the card's width at the bottom
 */
export function PersonCard({ person, reason, onOpen, onDismiss, dismissLabel, className, children }) {
  return (
    <article className={cn(CARD, className)}>
      <button type="button" onClick={onOpen} className={cn('flex w-full min-w-0 flex-col items-center gap-1 rounded-lg', FOCUS)}>
        <Avatar initials={person.initials} color={person.avc} size={72} src={person.profileImage || undefined}/>
        <span className="mt-2 flex max-w-full items-center justify-center gap-1 text-callout font-semibold text-foreground">
          <span className="truncate" dir="auto">{person.full}</span>
          {person.verified && <Verify/>}
        </span>
        {person.handle && <span className="max-w-full truncate text-footnote text-muted-foreground" dir="ltr"><bdi dir="ltr">@{person.handle}</bdi></span>}
        <span className="line-clamp-2 min-h-[2lh] max-w-full text-footnote text-muted-foreground" dir="auto" title={reason || undefined}>{reason}</span>
      </button>
      <div className="mt-auto flex w-full flex-col [&>*]:w-full [&>*]:justify-center">{children}</div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={dismissLabel}
          className={cn('absolute end-1 top-1 grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground [&_.ico]:size-4', FOCUS)}>
          <Icon name="close"/>
        </button>
      )}
    </article>
  )
}

/** Same size as a card, so nothing moves when the list arrives. */
export function PersonCardSkeleton({ className }) {
  return (
    <div className={cn(CARD, className)} aria-hidden="true">
      <Skeleton className="size-[4.5rem] rounded-full"/>
      <div className="mt-2 flex w-full flex-col items-center gap-2">
        <Skeleton className="h-3.5 w-3/4"/>
        <Skeleton className="h-3 w-1/2"/>
        <Skeleton className="h-3 w-4/5"/>
      </div>
      <Skeleton className="mt-auto h-8 w-full rounded-pill"/>
    </div>
  )
}
