/* =========================================================
   People who aren't signed in — Settings → Privacy.   (docs/guest/BRIEF.md 5.2, AC20)

   · "Show my profile and posts to people who aren't signed in" → guestVisible.
   · "Let search engines show my profile and posts"             → searchIndexable (greyed while the first is off).
   · A private account is never shown to people who aren't signed in: both rows are off and disabled, with one line that says so.
   Optimistic like the other privacy switches: the switch moves now, the server's merged answer becomes the truth, a failed write
   puts it back and says so. Both read and write go through /api/v1/settings/discovery (PUT is partial: one key per tap).
   The rules (what is disabled, what is sent) are the pure functions of lib/guest/ownerSwitches.js. Nothing here logs.
   ========================================================= */
import React from 'react'
import { api, errorText } from '../../api/index.js'
import { showToast } from '../ui.jsx'
import { SetCard, ToggleRow, Skeleton, ErrorState, useWriteStatus } from './shared.jsx'
import { useOwnerGuestText } from '../../lib/ownerGuestStrings.js'
import { applyOptimistic, ownerSwitchView, switchPatch, tapIgnored } from '../../lib/guest/ownerSwitches.js'

export function GuestVisibilityCard() {
  const { t } = useOwnerGuestText()
  const [data, setData] = React.useState(null)
  const [privateAccount, setPrivate] = React.useState(undefined)   // undefined: not known yet · true / false
  const [error, setError] = React.useState(false)
  const [tick, setTick] = React.useState(0)
  const { statusOf, track } = useWriteStatus()

  React.useEffect(() => {
    let alive = true
    setError(false)
    api.settings.discovery.get().then(d => { if (alive) setData(d || {}) }).catch(() => { if (alive) setError(true) })
    /* The account's private state: an older server without the setting answers an error, which simply reads as "not private". */
    api.users.accountPrivacy().then(p => { if (alive) setPrivate(p?.accountPrivacy === 'PRIVATE') }).catch(() => { if (alive) setPrivate(false) })
    return () => { alive = false }
  }, [tick])

  const view = ownerSwitchView({ data, privateAccount })

  const write = async (key) => {
    if (!data || tapIgnored(key, view)) return
    const patch = switchPatch(key, !(key === 'guestVisible' ? view.guestOn : view.searchOn))
    const previous = data
    setData(applyOptimistic(data, patch))
    try {
      const send = key === 'guestVisible' ? api.settings.discovery.setGuestVisible(patch.guestVisible) : api.settings.discovery.setSearchIndexable(patch.searchIndexable)
      const merged = await track(key, send)
      if (merged) setData(merged)
    } catch (e) {
      setData(previous)
      showToast(errorText(e) || t('saveError'), 'err')
    }
  }

  return (
    <SetCard id="guest-visibility" icon="globe" title={t('card.title')} sub={t('card.sub')}>
      {error ? <ErrorState message={t('loadError')} onRetry={() => setTick(n => n + 1)}/>
        : !data || privateAccount === undefined ? <Skeleton rows={2}/>
          : (
            <>
              <ToggleRow title={t('guest.title')} desc={t('guest.desc')} on={view.guestOn} disabled={view.guestDisabled}
                status={statusOf('guestVisible')} onToggle={() => write('guestVisible')}/>
              <ToggleRow title={t('search.title')} desc={t('search.desc')} on={view.searchOn} disabled={view.searchDisabled}
                status={statusOf('searchIndexable')} onToggle={() => write('searchIndexable')}/>
              <p className="py-3 text-footnote leading-snug text-muted-foreground" role="note">
                {view.note === 'private' ? t('private.note') : view.note === 'needsGuest' ? t('search.needsGuest') : t('timing')}
              </p>
            </>
          )}
    </SetCard>
  )
}
