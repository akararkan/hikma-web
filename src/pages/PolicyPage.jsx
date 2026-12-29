/* =========================================================
   PolicyPage — /policies/:key  ·  PUBLIC (no session needed)
   ---------------------------------------------------------
   GET /api/v1/app/policies/{key} is permitAll precisely so a
   signed-out visitor — someone still filling in the signup
   form, or a build the version gate has retired — can read the
   document they are being asked to accept. Until this page
   existed the only renderer was /settings/about, behind
   RequireAuth.

   Wire truths (PolicyService):
     · keys are exactly privacy | terms | guidelines; anything
       else throws ResourceNotFoundException → 404. A wrong key
       is a wrong URL, not an outage, so it gets its own copy
       and no retry button;
     · `effectiveDate` mirrors `version` on the wire, so only
       the version is rendered (same choice as AboutPanel);
     · `body` is a short in-app SUMMARY — the authoritative
       long-form document is hosted on the web, and the copy
       below says so rather than implying this is the contract.

   Accepting is authenticated (POST …/accept), so this page
   only reads; signed-in visitors get a pointer to
   /settings/about, which owns the accept action.
   ========================================================= */
import React from 'react'
import { Link, useParams } from 'react-router-dom'
import { Icon, BrandMark } from '../components/ui.jsx'
import { RichText } from '../components/RichText.jsx'
import { Page, EmptyState } from '../components/nibras/kit.jsx'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { api, session, POLICY_KEYS } from '../api/index.js'

export function PolicyPage() {
  const { key = '' } = useParams()
  const wanted = String(key).trim().toLowerCase()
  const known = POLICY_KEYS.some(([k]) => k === wanted)

  const [doc, setDoc] = React.useState(null)
  const [state, setState] = React.useState('loading')   // loading | ready | missing | error
  const [retry, setRetry] = React.useState(0)

  React.useEffect(() => {
    /* Don't spend a request on a key the backend's switch cannot serve. */
    if (!known) { setDoc(null); setState('missing'); return undefined }
    let alive = true
    setState('loading')
    /* permitAll gets you past @PreAuthorize, not past the filter chain:
       JwtAuthenticationFilter 401s an expired token BEFORE the request reaches
       the controller, so a lapsed session left in localStorage would make a
       public document look like an outage. http.js has already tried a refresh
       and cleared the dead session by the time it throws, so one retry now
       goes out unauthenticated and succeeds. */
    const read = () => api.settings.app.policy(wanted)
    read()
      .catch(e => (e?.status === 401 && !session.isAuthed() ? read() : Promise.reject(e)))
      .then(d => {
        if (!alive) return
        /* Tag with the key we ASKED for — the response echoes one, but the
           request is the authoritative key (it is what /accept would hit). */
        if (d && (d.title || d.body)) { setDoc({ ...d, key: wanted }); setState('ready') }
        else setState('missing')
      })
      .catch(e => { if (alive) setState(e?.status === 404 ? 'missing' : 'error') })
    return () => { alive = false }
  }, [wanted, known, retry])

  const others = POLICY_KEYS.filter(([k]) => k !== wanted)

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <Page width="reading" className="flex flex-col gap-6 px-4 py-8 sm:py-12">
        <Link to="/" className="flex w-fit items-center gap-2.5 rounded-sm font-serif text-2xl font-bold text-primary outline-none dark:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_.brand-glyph]:h-7 [&_.brand-glyph]:w-auto">
          <BrandMark/>Nibras
        </Link>

        <header className="grid gap-1">
          <h1 className="text-3xl font-bold leading-tight text-foreground">{state === 'ready' ? doc.title : 'Policies'}</h1>
          <p className="text-sm text-muted-foreground">
            {state === 'ready'
              ? `Version ${doc.version}`
              : 'Privacy, terms and the community guidelines for the archive.'}
          </p>
        </header>

        {state === 'loading' && (
          <div role="status" aria-label="Loading this document…" className="grid gap-3 rounded-card border border-border bg-card p-5 sm:p-8">
            <Skeleton className="h-4 w-11/12"/><Skeleton className="h-4 w-full"/><Skeleton className="h-4 w-4/5"/>
            <Skeleton className="h-4 w-full"/><Skeleton className="h-4 w-3/5"/>
          </div>
        )}

        {state === 'missing' && (
          <EmptyState
            icon="doc"
            title="We don’t publish a document at that address"
            text="Pick one of the policies below."
            className="rounded-card border border-border bg-card py-12"
          />
        )}

        {state === 'error' && (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-card border border-border bg-card p-5 sm:p-8">
            <p className="flex items-start gap-2 text-sm text-danger [&_.ico]:mt-0.5 [&_.ico]:size-4 [&_.ico]:flex-none">
              <Icon name="alert"/>This document could not be loaded right now.
            </p>
            <Button type="button" variant="outline" size="sm" className="[&_.ico]:size-4" onClick={() => setRetry(n => n + 1)}>
              <Icon name="refresh"/>Try again
            </Button>
          </div>
        )}

        {state === 'ready' && (
          <article className="rounded-card border border-border bg-card p-5 text-card-foreground sm:p-8">
            {/* The body carries no format flag; <RichText> escapes plain text and
                sanitises anything richer, so a summary that later ships Markdown
                or HTML renders instead of leaking its markup. */}
            <RichText source={doc.body} className="text-callout leading-relaxed"/>
            <p className="mt-4 text-footnote text-muted-foreground">
              This is the in-app summary. The full document is published on the web.
            </p>
            {session.isAuthed() && (
              <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-separator pt-4">
                <Button asChild variant="secondary" size="sm" className="[&_.ico]:size-4">
                  <Link to="/settings/about"><Icon name="check"/>Review &amp; accept in Settings</Link>
                </Button>
              </div>
            )}
          </article>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <nav className="flex flex-wrap gap-2" aria-label="Other policies">
            {others.map(([k, label]) => (
              <Button key={k} asChild variant="outline" size="sm" className="max-sm:h-11">
                <Link to={`/policies/${k}`}>{label}</Link>
              </Button>
            ))}
          </nav>
          <Button asChild variant="outline" size="sm" className="max-sm:h-11 [&_.ico]:size-4">
            <Link to="/login"><Icon name="user"/>Sign in</Link>
          </Button>
        </div>
      </Page>
    </div>
  )
}
