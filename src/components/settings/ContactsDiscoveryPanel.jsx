/* Settings > Discovery — "Contacts and discoverability" and the one-number lookup. Replaces the old phone switch ("Find me by
   phone number", which sat on the settings/discovery endpoint) and the old contact-matching card that uploaded SHA-256 hashes
   of an address book: the web never uploads an address book now.
     · who can find me by my phone number: everyone / mutual contacts / nobody → GET/PUT /me/contacts/status|consent
       (the web sends back the account's own syncEnabled and notifyJoined unchanged: it never switches contact sync on or off);
     · "Disconnect and delete contacts" → DELETE /me/contacts, after a confirm, with the count that was removed.
   The old byPhone value on /settings/discovery is left as it is (nothing is deleted); it is simply no longer shown. */
import React from 'react'
import { Button } from '@/components/ui/button'
import { Icon, showToast } from '../ui.jsx'
import { uiConfirm } from './dialogs.jsx'
import { ControlRow, DANGER_OUTLINE, SetCard } from './shared.jsx'
import { ContactLookup } from '../nibras/onboarding/ContactLookup.jsx'
import { DiscoverabilityChoice } from '../nibras/onboarding/DiscoverabilityChoice.jsx'
import { useContactsStatus } from '../nibras/onboarding/useContactsStatus.js'
import { api } from '../../api/index.js'
import { removedText, useOnboardText } from '../../lib/onboardStrings.js'

export function ContactsDiscoveryPanel() {
  const { t } = useOnboardText()
  const view = useContactsStatus()
  const [busy, setBusy] = React.useState(false)
  const [result, setResult] = React.useState({ kind: '', text: '' })

  const wipe = async () => {
    const ok = await uiConfirm({ title: t('setConConfirmTitle'), message: t('setConConfirmMsg'), confirmLabel: t('setConConfirmAction'), danger: true, icon: 'trash' })
    if (!ok) return
    setBusy(true); setResult({ kind: '', text: '' })
    try {
      const res = await api.onboarding.deleteContacts()
      const text = removedText(res?.edgesDeleted, t)
      setResult({ kind: 'ok', text }); showToast(text)
      view.retry()
    } catch {
      setResult({ kind: 'err', text: t('setConDeleteFailed') }); showToast(t('setConDeleteFailed'), 'err')
    } finally { setBusy(false) }
  }

  return (
    <>
      <SetCard id="contacts-discoverability" icon="users" title={t('setConTitle')} sub={t('setConSub')}>
        <div className="py-4"><DiscoverabilityChoice view={view} idPrefix="settings-disc"/></div>
        <ControlRow title={t('setConDeleteTitle')} desc={t('setConDeleteDesc')}>
          <Button type="button" variant="outline" size="sm" className={DANGER_OUTLINE} disabled={busy} onClick={wipe}>
            <Icon name="trash"/>{busy ? t('setConDeleteWorking') : t('setConDeleteAction')}
          </Button>
        </ControlRow>
        <p role="status" aria-live="polite" className={`min-h-5 pb-2 text-footnote ${result.kind === 'err' ? 'text-danger' : 'text-muted-foreground'}`}>{result.text}</p>
      </SetCard>
      <SetCard id="contact-lookup" icon="search" title={t('setConLookupTitle')}>
        <div className="py-4"><ContactLookup idPrefix="settings-lookup" showTitle={false}/></div>
      </SetCard>
    </>
  )
}
