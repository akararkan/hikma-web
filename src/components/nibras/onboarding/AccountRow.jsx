/* One suggested account in a list: round avatar, name, @handle, a reason line and a follow pill.
   The pill is the app's follow model (useFollowState: GET social-status unless seeded, optimistic with rollback, a private account
   becomes "Requested"), drawn with the shadcn button. It reports its state upward so a page can count follows. Nothing here is
   a "Follow all": every follow is one tap on one person. */
import React from 'react'
import { Link } from 'react-router-dom'
import { Avatar, Verify } from '../../ui.jsx'
import { Button } from '@/components/ui/button'
import { useFollowState } from '../../useFollowState.js'
import { followButton, isFollowingState } from '@/lib/followState'
import { usePrivacyText } from '@/lib/privacyStrings'

const FOCUS = 'rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function FollowPill({ userId, meId, seed, seedPrivate, onState, name }) {
  const { state, busy, canFollow, toggle } = useFollowState(userId, meId, seed, seedPrivate)
  const { t } = usePrivacyText()
  React.useEffect(() => { onState?.(String(userId), state === null ? null : (isFollowingState(state) || state === 'REQUESTED')) }, [userId, state, onState])
  if (!canFollow) return null
  const pending = state === null
  const view = followButton(state || 'NONE')
  const on = view.action === 'unfollow' || view.action === 'cancel'
  return (
    <Button type="button" size="sm" variant={on ? 'outline' : 'default'} className="h-11 min-w-24 flex-none rounded-pill px-4 sm:h-9"
      disabled={busy || pending} aria-busy={busy || pending} aria-pressed={on} onClick={toggle}
      aria-label={name ? `${pending ? '' : t(view.label)} ${name}`.trim() : undefined}>
      {pending ? '…' : t(view.label)}
    </Button>
  )
}

/** person: { id, full, handle, initials, avc, profileImage, verified } · reason: already worded · isPrivate: the account asks first */
export function AccountRow({ person, reason, isPrivate, meId, seed, onState, privateLabel }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <Avatar initials={person.initials} color={person.avc} size={44} src={person.profileImage || undefined}/>
      <div className="grid min-w-0 flex-1 gap-0.5">
        <Link to={`/u/${person.id}`} target="_blank" rel="noopener noreferrer" className={`flex min-w-0 items-center gap-1 text-callout font-semibold text-foreground ${FOCUS}`}>
          <span className="truncate" dir="auto">{person.full}</span>
          {person.verified ? <Verify/> : null}
        </Link>
        {person.handle ? <span className="truncate text-footnote text-muted-foreground"><bdi dir="ltr">@{person.handle}</bdi></span> : null}
        {reason ? <span className="truncate text-footnote text-muted-foreground" dir="auto">{reason}{isPrivate && privateLabel ? ` · ${privateLabel}` : ''}</span> : null}
      </div>
      <FollowPill userId={person.id} meId={meId} seed={seed} seedPrivate={isPrivate} onState={onState} name={person.full}/>
    </li>
  )
}
