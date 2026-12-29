/* People lists for visitors (popular people, search): avatar, name, @handle, a Follow button that opens the gate. Square rows, the avatar is round. */
import { Link } from 'react-router-dom'
import { Avatar, Verify } from '../ui.jsx'
import { FollowButton } from '../FollowButton.jsx'

export function PersonRows({ people }) {
  return (
    <ul className="flex flex-col divide-y divide-border border-y border-border bg-background">
      {people.map(p => (
        <li key={p.id} className="flex items-center gap-3 px-4 py-3 sm:px-3">
          <Link to={`/u/${encodeURIComponent(p.username)}`} className="flex min-w-0 flex-1 items-center gap-3 outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Avatar initials={p.initials} color={p.avc} size={44} src={p.profileImage}/>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5"><b className="truncate text-base font-semibold text-foreground" dir="auto">{p.full}</b>{p.verified && <Verify/>}</span>
              <span className="block truncate text-sm text-muted-foreground"><bdi dir="ltr">@{p.username}</bdi></span>
            </span>
          </Link>
          <FollowButton userId={p.id} meId={null} size="sm"/>
        </li>
      ))}
    </ul>
  )
}
