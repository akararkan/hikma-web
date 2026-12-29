/* =========================================================
   Private account — Settings → Privacy (backend docs/privacy/PRIVATE_ACCOUNTS.md §3).

   · Private account: new followers must be approved; posts, reels, stories, reposts and your follower lists are
     visible only to approved followers. Research papers and Q&A stay public. Existing followers are kept.
   · Approve pending requests when switching back to public (default on).
   · Pending requests count → the Follow requests page.
   Hidden entirely when the server has not deployed the setting (older backend).
   ========================================================= */
import React from 'react'
import { Button } from '@/components/ui/button'
import { useNavigate } from 'react-router-dom'
import { api, errorText } from '../../api/index.js'
import { showToast } from '../ui.jsx'
import { uiConfirm } from './dialogs.jsx'
import { SetCard, ToggleRow, ControlRow, Skeleton, useWriteStatus } from './shared.jsx'
import { usePrivacyText } from '../../lib/privacyStrings.js'
import { followRequestsChanged } from '../../lib/followRequestsBadge.js'

export function AccountPrivacyCard() {
  const navigate = useNavigate()
  const [data, setData] = React.useState(undefined)          // undefined loading · null not deployed
  const { statusOf, track } = useWriteStatus()
  const { t } = usePrivacyText()

  React.useEffect(() => {
    let alive = true
    api.users.accountPrivacy().then(d => { if (alive) setData(d || null) }).catch(() => { if (alive) setData(null) })
    return () => { alive = false }
  }, [])

  if (data === null) return null
  const isPrivate = data?.accountPrivacy === 'PRIVATE'

  const write = async (key, patch, { confirm } = {}) => {
    if (confirm && !await uiConfirm(confirm)) return
    const previous = data
    setData(d => ({ ...d, ...patch }))
    try {
      const merged = await track(key, api.users.setAccountPrivacy({ accountPrivacy: (patch.accountPrivacy ?? data.accountPrivacy), autoApproveOnPublic: (patch.autoApproveOnPublic ?? data.autoApproveOnPublic) }))
      if (merged) setData(merged)
      if (merged?.approvedOnSwitch) showToast(t('approvedOnSwitch', { n: merged.approvedOnSwitch }, merged.approvedOnSwitch))
      followRequestsChanged()
    } catch (e) {
      setData(previous)
      showToast(errorText(e), 'err')
    }
  }

  const togglePrivate = () => write('accountPrivacy', { accountPrivacy: isPrivate ? 'PUBLIC' : 'PRIVATE' }, {
    confirm: isPrivate
      ? { title: t('goPublicTitle'), message: data.autoApproveOnPublic !== false && data.pendingRequests ? t('goPublicMsgPending', { n: data.pendingRequests }, data.pendingRequests) : t('goPublicMsg'), confirmLabel: t('goPublicConfirm') }
      : { title: t('goPrivateTitle'), message: t('goPrivateMsg'), confirmLabel: t('goPrivateConfirm') },
  })

  return (
    <SetCard id="account-privacy" icon="lock" title={t('privateAccount')} sub={t('cardSub')}>
      {data === undefined ? <Skeleton rows={3}/> : (
        <>
          <ToggleRow title={t('privateAccount')}
            desc={t('privateToggleDesc')}
            on={isPrivate} status={statusOf('accountPrivacy')} onToggle={togglePrivate}/>
          <ToggleRow title={t('autoApprove')}
            desc={t('autoApproveDesc')}
            on={data.autoApproveOnPublic !== false} status={statusOf('autoApproveOnPublic')}
            onToggle={() => write('autoApproveOnPublic', { autoApproveOnPublic: data.autoApproveOnPublic === false })}/>
          <ControlRow title={t('requestsRow')} desc={t('waiting', { n: data.pendingRequests || 0 }, data.pendingRequests || 0)}>
            <Button type="button" size="sm" variant="outline" onClick={() => navigate('/follow-requests')}>{t('open')}</Button>
          </ControlRow>
        </>
      )}
    </SetCard>
  )
}
