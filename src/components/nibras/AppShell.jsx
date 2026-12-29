/* The app shell — the mobile app's navigation, laid out for the window it is in (brief §7):
     < 600 px      slim top bar + bottom tabs (the phone app)
     600–1199 px   icon rail with tooltips
     ≥ 1200 px     full sidebar
   It is presentation only: counts, the user and the handlers come from components/Layout.jsx, which keeps owning
   realtime, compose and the app-wide hosts. Colours and radius come from the generated theme (bg-sidebar, text-primary …). */
import React from 'react'
import { NavLink, Link } from 'react-router-dom'
import { Icon, Avatar, BrandMark } from '../ui.jsx'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { useShellText } from '../../lib/shellStrings.js'

const cap = (n) => (n > 99 ? '99+' : String(n))

function Count({ n, className }) {
  if (!n || n <= 0) return null
  return (
    <span key={n} aria-hidden="true"
      className={cn('grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-[0.6875rem] font-semibold leading-none text-primary-foreground tabular-nums', className)}>
      {cap(n)}
    </span>
  )
}

/* One sidebar row. On the icon rail the label is hidden and a tooltip names the row. */
function RailLink({ item, t }) {
  const label = item.label
  const aria = item.count > 0 ? `${label}, ${t('unreadSuffix', { n: item.count })}` : label
  const rowClass = cn(
    'group relative flex h-12 items-center gap-4 rounded-pill px-3 text-[0.9688rem] font-medium text-sidebar-foreground outline-none transition-colors',
    'hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring max-lg:w-12 max-lg:justify-center max-lg:px-0')
  /* A visitor's account-only entries (Chats, Me) are buttons: they open the sign-up gate and the selected tab does not change. */
  if (item.onSelect) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" onClick={item.onSelect} aria-label={aria} className={cn(rowClass, 'w-full text-start')}>
            <span className="relative grid size-6 flex-none place-items-center [&_.ico]:size-6"><Icon name={item.icon}/></span>
            <span className="min-w-0 flex-1 truncate max-lg:hidden">{label}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" className="lg:hidden">{label}</TooltipContent>
      </Tooltip>
    )
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* A plain string className: Radix's Slot (asChild) joins class names and would stringify NavLink's function form.
            NavLink still sets aria-current="page", which is what the active styles key on. */}
        <NavLink to={item.to} end={item.end} aria-label={aria}
          className={cn(
            'group relative flex h-12 items-center gap-4 rounded-pill px-3 text-[0.9688rem] font-medium text-sidebar-foreground outline-none transition-colors',
            'hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring max-lg:w-12 max-lg:justify-center max-lg:px-0',
            'aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-semibold aria-[current=page]:text-sidebar-accent-foreground')}>
          <span className="relative grid size-6 flex-none place-items-center [&_.ico]:size-6">
            <Icon name={item.icon}/>
            {item.count > 0 && <Count n={item.count} className="absolute -end-2.5 -top-2 h-4 min-w-4 px-1 text-[0.625rem] lg:hidden"/>}
          </span>
          <span className="min-w-0 flex-1 truncate max-lg:hidden">{label}</span>
          {item.count > 0 && <Count n={item.count} className="max-lg:hidden"/>}
        </NavLink>
      </TooltipTrigger>
      <TooltipContent side="right" className="lg:hidden">{label}</TooltipContent>
    </Tooltip>
  )
}

export function AppShell({ me, nav, tabs, onCreate, onSearch, onSignOut, bare, guestActions, children }) {
  const { t } = useShellText()
  return (
    <TooltipProvider delayDuration={250}>
      <div className={cn('nb-shell min-h-dvh bg-background text-foreground', !bare && 'sm:ps-[4.5rem] lg:ps-[17rem]')}>
        <a href="#nb-main" className="nb sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[200] focus:rounded-pill focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground">{t('skip')}</a>

        {/* ── sidebar / icon rail (≥ 600) ── */}
        <aside className="nb fixed inset-y-0 start-0 z-40 hidden w-[4.5rem] flex-col border-e border-sidebar-border bg-sidebar px-3 pb-3 sm:flex lg:w-[17rem] lg:px-4" aria-label={t('mainNav')}>
          <Link to="/" className="flex h-16 flex-none items-center gap-2 rounded-lg px-3 font-serif text-[1.375rem] font-semibold text-primary outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring max-lg:justify-center max-lg:px-0 dark:text-foreground" aria-label="Nibras">
            <span className="[&_.brand-glyph]:h-[1.5rem] [&_.brand-glyph]:w-auto"><BrandMark/></span>
            <span className="max-lg:hidden">Nibras</span>
          </Link>

          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" onClick={onSearch} aria-label={t('search')} aria-keyshortcuts="Meta+K Control+K"
                className="mb-2 flex h-11 flex-none items-center gap-3 rounded-pill bg-muted px-4 text-start text-[0.9063rem] text-muted-foreground outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring max-lg:w-12 max-lg:justify-center max-lg:px-0">
                <span className="grid size-5 flex-none place-items-center [&_.ico]:size-5"><Icon name="search"/></span>
                <span className="flex-1 truncate max-lg:hidden">{t('searchHint')}</span>
                <kbd className="rounded-sm border border-border bg-background px-1.5 font-sans text-[0.6875rem] font-medium text-muted-foreground max-lg:hidden">⌘K</kbd>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="lg:hidden">{t('search')}</TooltipContent>
          </Tooltip>

          <nav className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1 py-1 [scrollbar-width:none]">
            {nav.map(item => <RailLink key={item.to} item={item} t={t}/>)}
          </nav>

          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" onClick={onCreate} aria-label={t('create')}
                className="mt-3 flex h-12 flex-none items-center justify-center gap-2 rounded-pill bg-primary text-[0.9688rem] font-semibold text-primary-foreground shadow-sm outline-none transition-[filter,transform] hover:brightness-110 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar max-lg:w-12">
                <span className="grid size-5 place-items-center [&_.ico]:size-5"><Icon name="compose"/></span>
                <span className="max-lg:hidden">{t('create')}</span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="lg:hidden">{t('create')}</TooltipContent>
          </Tooltip>

          {!me && guestActions && <div className="mt-3 flex flex-none flex-col gap-2 max-lg:hidden">{guestActions}</div>}
          {me && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label={t('account')}
                  className="mt-3 flex h-14 flex-none items-center gap-3 rounded-pill px-2 text-start outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring max-lg:w-12 max-lg:justify-center max-lg:px-0">
                  <Avatar initials={me.initials} color={me.avc} size={40} src={me.profileImage}/>
                  <span className="min-w-0 flex-1 max-lg:hidden">
                    <span className="block truncate text-[0.9063rem] font-semibold leading-tight text-sidebar-foreground">{me.full}</span>
                    <span className="block truncate text-[0.7813rem] text-muted-foreground"><bdi dir="ltr">@{me.handle}</bdi></span>
                  </span>
                  <span className="grid size-5 place-items-center text-muted-foreground max-lg:hidden [&_.ico]:size-5"><Icon name="more"/></span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-60">
                <DropdownMenuLabel className="truncate"><bdi dir="ltr">@{me.handle}</bdi></DropdownMenuLabel>
                <DropdownMenuSeparator/>
                <DropdownMenuItem asChild><Link to="/profile">{t('profile')}</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/saved">{t('saved')}</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/activity">{t('activity')}</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link to="/settings">{t('settings')}</Link></DropdownMenuItem>
                <DropdownMenuSeparator/>
                <DropdownMenuItem variant="destructive" onSelect={onSignOut}>{t('signOut')}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </aside>

        {/* ── phone top bar (< 600) ── */}
        {!bare && (
          <header className="nb sticky top-0 z-30 flex h-14 items-center gap-1 border-b border-border bg-background/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur sm:hidden">
            <Link to="/" className="me-auto flex items-center gap-2 font-serif text-xl font-semibold text-primary dark:text-foreground" aria-label="Nibras">
              <span className="[&_.brand-glyph]:h-[1.25rem] [&_.brand-glyph]:w-auto"><BrandMark/></span>Nibras
            </Link>
            <TopIcon label={t('search')} icon="search" onClick={onSearch}/>
            {tabs.top.map(i => <TopIcon key={i.to || i.icon} label={i.label} icon={i.icon} to={i.to} onClick={i.onSelect} count={i.count} t={t}/>)}
          </header>
        )}

        <main id="nb-main" tabIndex={-1} className={cn('min-w-0 outline-none', !bare && 'max-sm:pb-[calc(3.75rem+env(safe-area-inset-bottom))]')}>
          {children}
        </main>

        {/* ── phone bottom tabs (< 600) ── */}
        {!bare && (
          <nav style={{ gridTemplateColumns: `repeat(${tabs.bottom.length + 1}, minmax(0, 1fr))` }} className="nb fixed inset-x-0 bottom-0 z-40 grid h-[calc(3.75rem+env(safe-area-inset-bottom))] border-t border-border bg-sidebar pb-[env(safe-area-inset-bottom)] sm:hidden" aria-label={t('mainNav')}>
            {tabs.bottom.map((tab, i) => (
              <React.Fragment key={tab.to}>
                {i === (tabs.createAt ?? 2) && (
                  <button type="button" onClick={onCreate} aria-label={t('create')} className="grid place-items-center outline-none">
                    <span className="grid size-11 place-items-center rounded-full bg-primary text-primary-foreground shadow-sm [&_.ico]:size-5"><Icon name="feather"/></span>
                  </button>
                )}
                {tab.onSelect ? (
                  <button type="button" onClick={tab.onSelect} aria-label={tab.label}
                    className="flex flex-col items-center justify-center gap-0.5 text-[0.6563rem] font-medium text-muted-foreground outline-none focus-visible:bg-accent">
                    <span className="relative grid size-6 place-items-center [&_.ico]:size-6"><Icon name={tab.icon}/></span>
                    <span>{tab.label}</span>
                  </button>
                ) : (
                  <NavLink to={tab.to} end={tab.end}
                    aria-label={tab.count > 0 ? `${tab.label}, ${t('unreadSuffix', { n: tab.count })}` : tab.label}
                    className="flex flex-col items-center justify-center gap-0.5 text-[0.6563rem] font-medium text-muted-foreground outline-none focus-visible:bg-accent aria-[current=page]:text-primary dark:aria-[current=page]:text-foreground">
                    <span className="relative grid size-6 place-items-center [&_.ico]:size-6">
                      <Icon name={tab.icon}/>
                      {tab.count > 0 && <Count n={tab.count} className="absolute -end-2.5 -top-1.5 h-4 min-w-4 px-1 text-[0.625rem]"/>}
                    </span>
                    <span>{tab.label}</span>
                  </NavLink>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}
      </div>
    </TooltipProvider>
  )
}

function TopIcon({ label, icon, to, onClick, count, t }) {
  const cls = 'relative grid size-11 place-items-center rounded-full text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-6'
  const aria = count > 0 && t ? `${label}, ${t('unreadSuffix', { n: count })}` : label
  const inner = <><Icon name={icon}/>{count > 0 && <Count n={count} className="absolute end-0 top-0.5 h-4 min-w-4 px-1 text-[0.625rem]"/>}</>
  return to ? <Link to={to} aria-label={aria} className={cls}>{inner}</Link> : <button type="button" onClick={onClick} aria-label={aria} className={cls}>{inner}</button>
}
