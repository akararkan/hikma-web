/* The one-time card for signed-in people (docs/guest/BRIEF.md 5.2, AC20): "People who aren't signed in can now see your public profile
   and posts. Change this in Settings." Two buttons: "Open settings" (goes to the switches) and "Got it". Both close it for good: the
   server is told (POST /me/guest-notice/ack) but a failed call never blocks closing and never shows an error: it fails quiet, and the
   card simply asks again next session.

   It sits in the normal flow under the header (not over the content), square like the other cards. The decision to show it is the
   pure noticeVisible() of lib/guest/guestNotice.js (server says `needed`, not during the sign-up steps, never on a sign-up page).
   Mounted once, in Layout. Nothing here logs. */
import React from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { api } from '../api/index.js'
import { Icon } from './ui.jsx'
import { useOwnerGuestText } from '../lib/ownerGuestStrings.js'
import { closeNotice, getNotice, noticeHiddenPath, noticeVisible, resetNotice, subscribeNotice } from '../lib/guest/guestNotice.js'

export const GUEST_NOTICE_TARGET = '/settings/privacy#guest-visibility'

export function GuestNoticeHost() {
  const { t } = useOwnerGuestText()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const state = React.useSyncExternalStore(subscribeNotice, getNotice, getNotice)

  /* Another person signing in on this page must not inherit this one's answer. */
  React.useEffect(() => () => resetNotice(), [])

  if (!noticeVisible({ ...state, pathname, hiddenPath: noticeHiddenPath(pathname) })) return null

  const done = (open) => {
    closeNotice()
    api.settings.guestNotice.ack().catch(() => { /* fail quiet: asked again next session */ })
    if (open) navigate(GUEST_NOTICE_TARGET)
  }

  return (
    <aside aria-label={t('notice.label')} className="mx-auto my-3 flex w-full max-w-[45rem] flex-wrap items-center gap-3 rounded-card border border-border bg-card px-4 py-3 text-sm text-card-foreground">
      <span className="grid size-5 flex-none place-items-center text-muted-foreground [&_.ico]:size-[1.125rem]" aria-hidden="true"><Icon name="globe"/></span>
      <p className="min-w-0 flex-[1_1_16rem] leading-snug" dir="auto">{t('notice.text')}</p>
      <div className="flex flex-none items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => done(true)}>{t('notice.open')}</Button>
        <Button type="button" size="sm" onClick={() => done(false)}>{t('notice.gotIt')}</Button>
      </div>
    </aside>
  )
}
