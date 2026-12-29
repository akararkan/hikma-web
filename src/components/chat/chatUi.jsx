/* Small presentation pieces shared by the ported chat screens (list, thread header, dialogs).
   Presentation only: colours and radius come from the generated theme, sizes are rem, sides are logical. */
import React from 'react'
import { cn } from '@/lib/utils'
import { Icon, Avatar } from '../ui.jsx'

/** A round icon button: 44px on phones, 40px from 600px. `tone="primary"` is the filled one. */
export const IconBtn = React.forwardRef(function IconBtn({ icon, label, tone, className, children, ...rest }, ref) {
  return (
    <button ref={ref} type="button" aria-label={label} title={label}
      className={cn(
        'relative grid size-11 flex-none place-items-center rounded-full outline-none transition-colors sm:size-10',
        'focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_.ico]:size-5',
        tone === 'primary'
          ? 'bg-primary text-primary-foreground hover:bg-primary/90'
          : 'text-foreground hover:bg-accent hover:text-accent-foreground aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-expanded:bg-accent',
        className)}
      {...rest}>
      {icon ? <Icon name={icon}/> : children}
    </button>
  )
})

/** The circle that stands for a conversation: a person, a group or Saved messages. Presence dot when `online`. */
export function ChatAvatar({ convo, peer, size = 48, online, className }) {
  const box = { width: `${size / 16}rem`, height: `${size / 16}rem` }
  return (
    <span className={cn('relative block flex-none', className)} style={box}>
      {convo?.isSaved ? (
        <span aria-hidden="true" className="grid size-full place-items-center rounded-full bg-primary text-primary-foreground [&_.ico]:size-[45%]"><Icon name="bookmark"/></span>
      ) : convo?.isGroup ? (
        <span aria-hidden="true" className="grid size-full place-items-center overflow-hidden rounded-full bg-accent text-accent-foreground [&_.ico]:size-[45%]">
          {convo.avatarUrl ? <img className="size-full object-cover" src={convo.avatarUrl} alt=""/> : <Icon name="users"/>}
        </span>
      ) : (
        <Avatar size={size} src={peer?.profileImage || null} initials={peer?.initials || '·'} color={peer?.avc}/>
      )}
      {online && (
        <>
          <span aria-hidden="true" className="absolute bottom-0 end-0 size-3.5 rounded-full border-2 border-background bg-online"/>
          <span className="sr-only">Online</span>
        </>
      )}
    </span>
  )
}

/** Unread count pill. */
export function CountPill({ n, muted, className }) {
  return (
    <span className={cn('grid h-5 min-w-5 flex-none place-items-center rounded-full px-1.5 text-micro font-bold leading-none tabular-nums text-primary-foreground',
      muted ? 'bg-muted-foreground' : 'bg-primary', className)}>
      {n}
    </span>
  )
}
