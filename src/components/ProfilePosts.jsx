/* =========================================================
   ProfilePosts — the building blocks both profile pages share (/profile and /u/:id), on Tailwind + shadcn:

     <ProfileCover>       the cover plate (photo over a quiet band), actions ride on it
     <ProfileStats>       tappable counts — number over label, no boxes (mobile StatRow)
     <ProfileTabs>        shadcn Tabs, line style; the open tab's content is its one panel
     <ProfileViewToggle>  list / grid choice for the Posts tab (remembered per browser)
     <ProfileGrid>        square tiles with tight gaps; a post without a picture gets a quiet text tile
     <ResearchRows>       research papers as square rows with the seam
     <FeedRows>           the same card list the Home feed renders
     <ProfileSkeleton>    the header's own skeleton, same geometry

   The grid is only a crop for the tile: MediaGridTile crops around the author's tile focal point and the post itself is
   never touched; tapping a tile opens the post.
   ========================================================= */
import React from 'react'
import { cn } from '@/lib/utils'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { Skeleton } from '@/components/ui/skeleton'
import { Seam } from '@/components/nibras/kit'
import { Icon, fmt } from './ui.jsx'
import MediaGridTile from './media/MediaGridTile.jsx'
import { useCreateText } from '../lib/createStrings.js'
import { tileMediaOf } from '../lib/profileView.js'
import { GridTileMenu } from './postActions/GridTileMenu.jsx'

/* The column every profile block sits in; the media grid alone may go wider (60rem). */
export const PROFILE_COL = 'mx-auto w-full max-w-[45rem]'
/* The profile header is one card (owner, 2026-12-29): cover flush at the top, the rest padded inside (PROFILE_PAD).
   A bordered rounded card from 600 px; a full-width block with a hairline under it on phones. */
export const PROFILE_HEAD = 'mx-auto w-full max-w-[45rem] overflow-hidden border-b border-border bg-card sm:mt-3 sm:rounded-card sm:border'
export const PROFILE_PAD = 'px-4 pb-5 sm:px-6'

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function ProfileCover({ src, ratio, tint, openProps, children }) {
  /* The plate takes the cover's own shape, held between a banner and a wide photo so a tall upload cannot push the page down. */
  const shape = src ? Math.min(4, Math.max(2.2, ratio || 3)) : null
  return (
    <div className={cn('relative w-full overflow-hidden bg-accent', !src && 'h-28 sm:h-36')}
      style={src ? { aspectRatio: String(shape), backgroundColor: tint || undefined } : undefined}>
      {src && <img src={src} alt="" className="absolute inset-0 size-full object-cover" decoding="async" onError={(e) => { e.currentTarget.style.display = 'none' }}/>}
      {openProps && <div {...openProps} className={cn('absolute inset-0', src && 'cursor-zoom-in', FOCUS)}/>}
      {children}
    </div>
  )
}

export function ProfileStats({ items, className }) {
  return (
    <div className={cn('grid grid-cols-3 gap-x-2 gap-y-1 sm:flex sm:flex-wrap sm:gap-x-7', className)}>
      {items.map(s => (
        <button key={s.key} type="button" onClick={s.onClick} disabled={s.disabled} title={s.title}
          aria-current={s.active ? 'true' : undefined} aria-disabled={s.locked || undefined}
          className={cn('flex min-h-11 flex-col items-start justify-center rounded-md text-start', FOCUS,
            s.disabled ? 'cursor-default' : 'cursor-pointer hover:[&>b]:underline')}>
          <b className="text-lg font-bold leading-tight tabular-nums text-foreground">{fmt(s.value ?? 0)}</b>
          <span className={cn('text-footnote', s.active ? 'font-semibold text-foreground' : 'text-muted-foreground')}>{s.label}</span>
        </button>
      ))}
    </div>
  )
}

export function ProfileTabs({ tabs, value, onChange, children, wide }) {
  return (
    <Tabs value={value} onValueChange={onChange} className="gap-0 sm:mt-3">
      <div className={cn(PROFILE_COL, 'overflow-hidden border-b border-border bg-card sm:rounded-card sm:border')}>
        <TabsList variant="line" className="h-12 w-full justify-start gap-0 overflow-x-auto overflow-y-hidden p-0 [scrollbar-width:none]">
          {tabs.map(t => (
            <TabsTrigger key={t.key} value={t.key}
              className="h-12 flex-none cursor-pointer gap-2 rounded-none px-4 text-sm after:bg-primary data-[state=active]:font-semibold group-data-[orientation=horizontal]/tabs:after:bottom-0 sm:flex-1 [&_.ico]:size-4">
              {t.icon && <Icon name={t.icon}/>}{t.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <TabsContent value={value} className={cn('mx-auto w-full sm:pt-3', wide ? 'max-w-[60rem]' : 'max-w-[45rem]')}>
        {children}
      </TabsContent>
    </Tabs>
  )
}

export function ProfileViewToggle({ view, onChange }) {
  const { t } = useCreateText()
  const btn = (key, icon, label) => (
    <button type="button" aria-pressed={view === key} aria-label={label} title={label} onClick={() => onChange(key)}
      className={cn('grid size-11 cursor-pointer place-items-center rounded-full transition-colors sm:size-9 [&_.ico]:size-5', FOCUS,
        view === key ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
      <Icon name={icon}/>
    </button>
  )
  return (
    <div className="flex items-center justify-end gap-1 px-2 py-1.5 sm:px-0" role="group" aria-label={t('profileViewLabel')}>
      {btn('LIST', 'list', t('profileViewList'))}
      {btn('GRID', 'grid', t('profileViewGrid'))}
    </div>
  )
}

export function ProfileGrid({ posts, onOpen }) {
  const { t } = useCreateText()
  return (
    <ul className="grid grid-cols-3 gap-0.5 sm:gap-1">
      {posts.map(p => {
        const m = tileMediaOf(p)
        const full = (p.body || p.text || p.caption || '').trim()
        const label = full.slice(0, 80) || t('profileOpenPost')
        const badge = 'pointer-events-none absolute end-1.5 grid size-6 place-items-center rounded-sm bg-background/80 text-foreground [&_.ico]:size-3.5'
        return (
          <li key={p.id} className="pg-cell group/tile relative min-w-0">
            {m
              ? <MediaGridTile item={m} label={label} onClick={() => onOpen(p)}/>
              : (
                <button type="button" aria-label={label} onClick={() => onOpen(p)}
                  className={cn('flex aspect-square w-full cursor-pointer items-center justify-center overflow-hidden bg-muted p-3 text-start text-sm leading-normal text-foreground hover:bg-accent', FOCUS)}>
                  <span dir="auto" className="line-clamp-6 [overflow-wrap:anywhere]">{full.slice(0, 400) || label}</span>
                </button>
              )}
            <GridTileMenu post={p}/>
            {(p.media || []).filter(x => x.type === 'IMAGE' || x.type === 'VIDEO').length > 1 && <span className={cn(badge, 'top-1.5')} aria-hidden="true"><Icon name="grid"/></span>}
            {m?.type === 'VIDEO' && <span className={cn(badge, 'bottom-1.5')} aria-hidden="true"><Icon name="play"/></span>}
          </li>
        )
      })}
    </ul>
  )
}

/* Research papers: a square row per paper (cover, title, abstract, code), the seam between — the Home feed's rhythm. */
export function ResearchRows({ items, onOpen }) {
  return (
    <div>
      {items.map((r, i) => (
        <React.Fragment key={r.id}>
          {i > 0 && <Seam/>}
          <article data-nb-row>
            <button type="button" onClick={() => onOpen(r)}
              className={cn('flex w-full cursor-pointer items-start gap-4 bg-background px-4 py-4 text-start hover:bg-muted/60 sm:px-2', FOCUS)}>
              <span className="relative block h-24 w-[4.5rem] flex-none overflow-hidden rounded-md bg-accent" style={r.cover ? { background: r.cover } : undefined} aria-hidden="true"/>
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <b className="line-clamp-2 text-base font-semibold leading-snug text-foreground" dir="auto">{r.title}</b>
                {r.abstract && <span className="line-clamp-3 text-sm text-muted-foreground" dir="auto">{r.abstract}</span>}
                {r.irc && <span className="mt-1 font-mono text-xs text-muted-foreground"><bdi dir="ltr">{r.irc}</bdi></span>}
              </span>
            </button>
          </article>
        </React.Fragment>
      ))}
    </div>
  )
}

/* The Home feed's own list wrapper, so a profile's cards are the feed's cards. */
export function FeedRows({ children }) {
  return <div className="feed-list nbp-feed">{children}</div>
}

export function ProfileSkeleton() {
  return (
    <div aria-busy="true">
      <Skeleton className="h-28 w-full rounded-none sm:h-36 sm:rounded-card"/>
      <div className="px-4 sm:px-2">
        <div className="-mt-14 flex items-end justify-between gap-3">
          <Skeleton className="size-28 rounded-full ring-4 ring-background"/>
          <div className="flex gap-2 pb-1"><Skeleton className="h-10 w-28 rounded-pill"/><Skeleton className="size-10 rounded-full"/></div>
        </div>
        <div className="mt-4 flex flex-col gap-2.5">
          <Skeleton className="h-5 w-1/2"/><Skeleton className="h-3.5 w-1/3"/><Skeleton className="h-3.5 w-11/12"/><Skeleton className="h-3.5 w-2/3"/>
        </div>
        <div className="mt-6 flex gap-7">
          {[0, 1, 2, 3].map(i => <div key={i} className="flex flex-col gap-1.5"><Skeleton className="h-4 w-9"/><Skeleton className="h-2.5 w-12"/></div>)}
        </div>
      </div>
    </div>
  )
}
