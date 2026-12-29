/* =========================================================
   "This content isn't available" — the one calm screen (brief §9.2 rule 3, §12.2).
   Used when a notification target, a shared card or a short link points at something that was deleted, hidden, made private,
   not approved yet, or that the reader may no longer see. Never a blank page, never a crash, never any title / image / author
   of the thing (the server sends none for these cases either). `openInApp` adds the custom-scheme button for in-app browsers,
   where Universal / App Links can fail.
   ========================================================= */
import { useNavigate } from 'react-router-dom'
import { Icon } from './ui.jsx'
import { useNscText } from '../lib/nscStrings.js'

export function UnavailableCard({ signedIn = true, openInAppHref = null, compact = false }) {
  const navigate = useNavigate()
  const { t } = useNscText()
  const back = () => { if (window.history.length > 1) navigate(-1); else navigate('/') }
  return (
    <div className={'nu-card' + (compact ? ' compact' : '')} role="status">
      <span className="nu-ic" aria-hidden="true"><Icon name="lock"/></span>
      <h1>{t('un.title')}</h1>
      <p>{t('un.sub')}</p>
      <div className="nu-acts">
        <button type="button" className="btn btn-secondary" onClick={back}>{t('un.back')}</button>
        {signedIn
          ? <button type="button" className="btn btn-primary" onClick={() => navigate('/')}>{t('un.home')}</button>
          : <button type="button" className="btn btn-primary" onClick={() => navigate('/login')}>{t('un.signin')}</button>}
        {openInAppHref && <a className="btn btn-secondary" href={openInAppHref}>{t('un.open_in_app')}</a>}
      </div>
      {openInAppHref && <small className="nu-hint">{t('un.in_app_hint')}</small>}
    </div>
  )
}
