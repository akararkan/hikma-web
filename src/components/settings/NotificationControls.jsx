/* =========================================================
   Settings → Notifications → "Notification controls" (brief §5, contract §3). Server-side, so a change reaches EVERY device at
   once: pause push (1 h · 8 h · until tomorrow · until I turn it back on) · show previews (Always / When unlocked / Never) ·
   badge on the app icon · one switch per category for push and for the inbox (Security is locked on) · people you muted.
   Optimistic with rollback. An older server (404) shows one calm line instead of broken switches. Quiet hours already live in
   the card below this one (the legacy DND schedule) and are not duplicated here.
   ========================================================= */
import React from 'react'
import { Button } from '@/components/ui/button'
import { api } from '../../api/index.js'
import { Loader } from './shared.jsx'
import { Icon, showToast } from '../ui.jsx'
import { SetCard, SubHead, ControlRow, useWriteStatus } from './shared.jsx'
import { useNscText } from '../../lib/nscStrings.js'

const CAT_KEY = { MESSAGES: 'ns.cat.messages', COMMENTS: 'ns.cat.comments', MENTIONS: 'ns.cat.mentions', LIKES: 'ns.cat.likes', FOLLOWERS: 'ns.cat.followers', STORIES: 'ns.cat.stories', SHARES: 'ns.cat.shares', UPLOADS: 'ns.cat.uploads', SUGGESTIONS: 'ns.cat.digest', SECURITY: 'ns.cat.security' }
const PAUSES = [['OFF', 'ns.pause.off'], ['1H', 'ns.pause.1h'], ['8H', 'ns.pause.8h'], ['TOMORROW', 'ns.pause.tomorrow'], ['INDEFINITE', 'ns.pause.forever']]
const PREVIEWS = [['ALWAYS', 'ns.preview.always'], ['WHEN_UNLOCKED', 'ns.preview.unlocked'], ['NEVER', 'ns.preview.never']]
const BADGES = [['MESSAGES', 'ns.badge.messages'], ['ALL', 'ns.badge.all'], ['OFF', 'ns.badge.off']]

function Segmented({ label, value, options, onChange, t }) {
  return (
    <div className="nsc-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, k]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={'nsc-seg-b' + (value === v ? ' on' : '')} onClick={() => onChange(v)}>{t(k)}</button>
      ))}
    </div>
  )
}

export function NotificationControls() {
  const { t, lang } = useNscText()
  const { statusOf, track } = useWriteStatus()
  const [doc, setDoc] = React.useState(null)
  const [state, setState] = React.useState('loading')      // loading | ready | unavailable | error
  const [muted, setMuted] = React.useState([])

  React.useEffect(() => {
    let alive = true
    api.notificationsV2.getSettings().then(d => { if (alive) { setDoc(d); setState('ready') } })
      .catch(e => { if (alive) setState(e?.status === 404 ? 'unavailable' : 'error') })
    api.notificationsV2.mutedActors().then(m => alive && setMuted(m)).catch(() => {})
    return () => { alive = false }
  }, [])

  const save = async (key, patch, optimistic) => {
    const prev = doc
    setDoc(optimistic)
    try { setDoc(await track(key, api.notificationsV2.putSettings(patch))) }
    catch (e) { setDoc(prev); showToast(e?.status === 422 ? t('ns.cat.locked') : t('ns.save_failed'), 'err') }
  }
  const setCat = (c, field, value) => save(`cat-${c.category}-${field}`, { categories: [{ category: c.category, [field]: value }] },
    { ...doc, categories: doc.categories.map(x => (x.category === c.category ? { ...x, [field]: value } : x)) })
  const setPref = (key, value) => save(`pref-${key}`, { prefs: { [key]: value } }, { ...doc, prefs: { ...doc.prefs, [key]: value } })
  const pause = async (duration) => {
    const prev = doc
    try { const r = await track('pause', api.notificationsV2.pause(duration)); setDoc({ ...doc, prefs: { ...doc.prefs, pausedUntil: r?.pausedUntil || null } }) }
    catch { setDoc(prev); showToast(t('ns.save_failed'), 'err') }
  }
  const unmute = async (m) => {
    setMuted(list => list.filter(x => x.userId !== m.userId))
    try { await api.notificationsV2.unmuteActor(m.userId) } catch { setMuted(list => [m, ...list]); showToast(t('ns.save_failed'), 'err') }
  }

  const pausedUntil = doc?.prefs?.pausedUntil
  const pauseValue = !pausedUntil ? 'OFF' : (String(pausedUntil).startsWith('9999') ? 'INDEFINITE' : 'ACTIVE')
  const when = pausedUntil && pauseValue === 'ACTIVE'
    ? (() => { try { return new Intl.DateTimeFormat(lang === 'kmr' ? 'ku' : lang, { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(pausedUntil)) } catch { return '' } })()
    : ''

  return (
    <SetCard id="notification-controls" icon="bell" title={t('ns.title')} sub={t('ns.sub')}>
      {state === 'loading' && <Loader/>}
      {state === 'unavailable' && <p className="text-muted-foreground" role="status">{t('ns.unavailable')}</p>}
      {state === 'error' && <p className="text-muted-foreground" role="alert">{t('ns.save_failed')}</p>}
      {state === 'ready' && doc && (
        <>
          <ControlRow title={t('ns.pause')} desc={pauseValue === 'ACTIVE' ? t('ns.paused_until', { when }) : undefined} status={statusOf('pause')}>
            <div className="nsc-seg" role="radiogroup" aria-label={t('ns.pause')}>
              {PAUSES.map(([v, k]) => (
                <button key={v} type="button" role="radio" aria-checked={pauseValue === v} className={'nsc-seg-b' + (pauseValue === v ? ' on' : '')} onClick={() => pause(v)}>{t(k)}</button>
              ))}
            </div>
          </ControlRow>
          <ControlRow title={t('ns.preview')} desc={doc.prefs.previewMode === 'NEVER' ? t('ns.preview.never_note') : undefined} status={statusOf('pref-previewMode')}>
            <Segmented label={t('ns.preview')} value={doc.prefs.previewMode} options={PREVIEWS} onChange={(v) => setPref('previewMode', v)} t={t}/>
          </ControlRow>
          <ControlRow title={t('ns.badge')} status={statusOf('pref-appIconBadge')}>
            <Segmented label={t('ns.badge')} value={doc.prefs.appIconBadge} options={BADGES} onChange={(v) => setPref('appIconBadge', v)} t={t}/>
          </ControlRow>

          <SubHead>{t('ns.categories')}</SubHead>
          <div className="nsc-cats" role="table" aria-label={t('ns.title')}>
            <div className="nsc-cat head" role="row"><span role="columnheader"/><span role="columnheader">{t('ns.col.push')}</span><span role="columnheader">{t('ns.col.inbox')}</span></div>
            {doc.categories.map(c => (
              <div key={c.category} className="nsc-cat" role="row">
                <span role="cell" className="nsc-cat-name"><b>{t(CAT_KEY[c.category] || 'ns.cat.messages')}</b>{c.locked && <small><Icon name="lock" className="xs"/>{t('ns.cat.locked')}</small>}</span>
                {['push', 'inbox'].map(f => (
                  <span role="cell" key={f}>
                    <button type="button" className={'sw ' + (c[f] ? 'on' : '')} role="switch" aria-checked={!!c[f]} disabled={c.locked}
                      aria-label={`${t(CAT_KEY[c.category] || 'ns.cat.messages')} — ${t(f === 'push' ? 'ns.col.push' : 'ns.col.inbox')}`}
                      onClick={() => setCat(c, f, !c[f])}/>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      {muted.length > 0 && (
        <>
          <SubHead>{t('ns.muted')}</SubHead>
          <ul className="nsc-muted">
            {muted.map(m => (
              <li key={m.userId}><span dir="auto">{m.fullName || m.username}</span><Button type="button" variant="outline" size="sm" onClick={() => unmute(m)}>{t('ns.unmute')}</Button></li>
            ))}
          </ul>
        </>
      )}
    </SetCard>
  )
}
