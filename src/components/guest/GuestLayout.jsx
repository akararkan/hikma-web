/* =========================================================
   GuestLayout — the shell for a visitor who has no session (docs/guest/BRIEF.md 4.2, recon_web finding 1).

   It is the member shell's twin without anything that needs an account: NO ChatProvider, NO realtime socket, NO notification or chat
   calls, NO composer, NO publisher. It mounts the same presentational AppShell with the guest tab bar (Reels · Home · Explore · Chats · Me
   and the Create button) and only these hosts: ToastHost, DialogHost, ShareHost, ReportHost, FeedDialogHost, VersionGate, MockBadge,
   plus GateHost (the sign-up gate and nudge) and the settings sheet. Chats, Me and Create never change the selected tab: they open the gate.
   On first mount it also: cleans the 14-day-old device data, lets a visitor with no saved language follow the browser's (`auto`),
   paints the saved theme, and (token expired mid-session) opens the gate for the action that was in flight, without an error toast.
   ========================================================= */
import React from 'react'
import { Link, Outlet, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { AppShell } from '../nibras/AppShell.jsx'
import { ToastHost, Loader } from '../states.jsx'
import { DialogHost } from '../Dialog.jsx'
import { GuestShareHost } from './GuestShare.jsx'
import { ReportHost } from '../ReportDialog.jsx'
import { FeedDialogHost } from '../feed/FeedDialogs.jsx'
import { VersionGate } from '../VersionGate.jsx'
import { MockBadge } from '../MockBadge.jsx'
import { GateHost } from './GateHost.jsx'
import { AppBanner } from './AppBanner.jsx'
import { GuestSettingsSheet } from './GuestSettingsSheet.jsx'
import { applyGuestTheme } from '../../lib/guest/guestTheme.js'
import { useGuestText } from '../../lib/guestStrings.js'
import { guestStore } from '../../lib/guest/guestStore.js'
import { gateForPath, requireAccount } from '../../lib/guest/requireAccount.js'
import { takeExpired } from '../../lib/guest/expiredAction.js'
import { hasUiLangChoice, setUiLangPref } from '../../lib/uiLang.js'

export function GuestLayout() {
  const { t } = useGuestText()
  const navigate = useNavigate()
  const [settingsOpen, setSettingsOpen] = React.useState(false)

  React.useEffect(() => {
    guestStore.cleanup()
    /* A visitor with no saved language uses the browser's (`auto`); the member settings can change it later. */
    if (!hasUiLangChoice()) setUiLangPref('auto')
    applyGuestTheme()
    /* Token expired while the person was acting: they are a visitor now, on the same page, with that action remembered. */
    const waiting = takeExpired()
    if (waiting) requireAccount(waiting.action, waiting.target)
  }, [])

  const nav = [
    { to: '/reels', icon: 'reels', label: t('nav.reels') },
    { to: '/', icon: 'home', label: t('nav.home'), end: true },
    { to: '/explore', icon: 'search', label: t('nav.explore') },
    { icon: 'chat', label: t('nav.chats'), onSelect: () => gateForPath('/chats') },
    { icon: 'user', label: t('nav.me'), onSelect: () => gateForPath('/me') },
  ]
  const tabs = {
    bottom: nav.map(n => ({ ...n, count: 0 })),
    createAt: 3,
    top: [{ icon: 'settings', label: t('nav.settings'), onSelect: () => setSettingsOpen(true), count: 0 }],
  }
  const guestActions = (
    <>
      <Button asChild className="h-11 cursor-pointer font-semibold"><Link to="/signup">{t('nav.signup')}</Link></Button>
      <Button asChild variant="secondary" className="h-11 cursor-pointer font-semibold"><Link to="/login">{t('nav.login')}</Link></Button>
      <Button type="button" variant="ghost" className="h-11 cursor-pointer font-medium" onClick={() => setSettingsOpen(true)}>{t('nav.settings')}</Button>
    </>
  )
  return (
    <AppShell me={null} nav={nav} tabs={tabs} bare={false} guestActions={guestActions}
      onCreate={() => { requireAccount('create', null) }} onSearch={() => navigate('/search')} onSignOut={() => {}}>
      <AppBanner/>
      <React.Suspense fallback={<div className="main center"><div className="col-main"><Loader label={t('info.loading')}/></div></div>}>
        <Outlet/>
      </React.Suspense>
      <GuestSettingsSheet open={settingsOpen} onOpenChange={setSettingsOpen}/>
      <ToastHost/>
      <DialogHost/>
      <GateHost/>
      <GuestShareHost/>
      <ReportHost/>
      <FeedDialogHost/>
      <VersionGate/>
      <MockBadge/>
    </AppShell>
  )
}

export default GuestLayout
