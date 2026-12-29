/* The four info pages (/about /terms /privacy /help) — small, public, for visitors and members alike (BRIEF 4.2).
   Terms, privacy and the community guidelines are the existing public policy documents (GET /app/policies/{key}); About and Help are
   written here. Help links to the public report form (decision D7, pages/guest/ReportPage.jsx); every info page carries a "Report content" link in its footer. */
import React from 'react'
import { Link } from 'react-router-dom'
import { Page } from '@/components/nibras/kit'
import { Button } from '@/components/ui/button'
import { RichText } from '../../components/RichText.jsx'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '../../api/index.js'
import { useGuestText } from '../../lib/guestStrings.js'

const POLICY_OF = { terms: 'terms', privacy: 'privacy' }

function Policy({ policyKey }) {
  const { t } = useGuestText()
  const [doc, setDoc] = React.useState(null)
  const [state, setState] = React.useState('loading')
  const [nonce, setNonce] = React.useState(0)
  React.useEffect(() => {
    let alive = true
    setState('loading')
    api.settings.app.policy(policyKey)
      .then(d => { if (alive) { setDoc(d); setState(d && (d.title || d.body) ? 'ready' : 'error') } })
      .catch(() => { if (alive) setState('error') })
    return () => { alive = false }
  }, [policyKey, nonce])
  if (state === 'loading') return <div className="flex flex-col gap-2" role="status" aria-busy="true" aria-label={t('info.loading')}><Skeleton className="h-6 w-1/2"/><Skeleton className="h-4 w-full"/><Skeleton className="h-4 w-5/6"/></div>
  if (state === 'error') return <div className="flex flex-col items-start gap-3" role="alert"><p className="text-base text-muted-foreground">{t('info.loadError')}</p><Button type="button" className="h-11 cursor-pointer px-6 font-semibold" onClick={() => setNonce(n => n + 1)}>{t('net.retry')}</Button></div>
  return <article className="flex flex-col gap-3"><h1 className="text-3xl font-bold leading-tight text-foreground">{doc.title}</h1><RichText source={doc.body} className="text-callout leading-relaxed"/></article>
}

function Help() {
  const { t } = useGuestText()
  return (
    <article className="flex flex-col gap-4">
      <h1 className="text-3xl font-bold leading-tight text-foreground">{t('info.help.title')}</h1>
      <p className="text-base leading-relaxed text-foreground">{t('info.help.intro')}</p>
      <section aria-labelledby="help-report" className="flex flex-col gap-2 border border-border bg-card p-4 rounded-card">
        <h2 id="help-report" className="text-lg font-semibold text-foreground">{t('info.help.reportTitle')}</h2>
        <p className="text-sm text-muted-foreground">{t('info.help.reportBody')}</p>
        <Button asChild className="h-11 w-fit cursor-pointer px-6 font-semibold"><Link to="/help/report">{t('info.help.reportCta')}</Link></Button>
      </section>
      <section aria-labelledby="help-more" className="flex flex-col gap-2">
        <h2 id="help-more" className="text-lg font-semibold text-foreground">{t('info.help.links')}</h2>
        <ul className="flex flex-col gap-1 text-base">
          <li><Link className="text-primary underline dark:text-foreground" to="/terms">{t('info.help.terms')}</Link></li>
          <li><Link className="text-primary underline dark:text-foreground" to="/privacy">{t('info.help.privacy')}</Link></li>
          <li><Link className="text-primary underline dark:text-foreground" to="/policies/guidelines">{t('info.help.guidelines')}</Link></li>
        </ul>
      </section>
    </article>
  )
}

export function InfoPage({ page }) {
  const { t } = useGuestText()
  return (
    <Page width="reading" className="flex flex-col gap-6 px-4 py-8">
      {page === 'about' && <article className="flex flex-col gap-3"><h1 className="text-3xl font-bold leading-tight text-foreground">{t('info.about.title')}</h1><p className="text-base leading-relaxed text-foreground">{t('info.about.body')}</p></article>}
      {POLICY_OF[page] && <Policy policyKey={POLICY_OF[page]}/>}
      {page === 'help' && <Help/>}
      <Button asChild variant="secondary" className="h-11 w-fit cursor-pointer font-semibold"><Link to="/reels">{t('info.back')}</Link></Button>
      <footer className="border-t border-border pt-4 text-sm" data-info-footer="">
        <Link className="text-primary underline dark:text-foreground" to="/help/report">{t('info.help.reportCta')}</Link>
      </footer>
    </Page>
  )
}

export default InfoPage
