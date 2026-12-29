/* =========================================================
   /p/{token} · /r/{token} — a copied share link (brief §12). PUBLIC (no session needed).
   Resolves server-side (`GET /links/{token}`): the app route when the viewer may see it — signed in → straight to the content;
   signed out → the public summary the server allows (author + caption + thumbnail, only for public approved content) with a
   sign-in prompt and "Open in the app". Anything else (unknown, deleted, revoked, not approved, not visible) → the generic card:
   NO title, NO image, NO author. The server renders the crawler-facing OG page; this is the SPA the browser lands on.
   ========================================================= */
import React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../api/index.js'
import { session } from '../api/config.js'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Icon } from '../components/ui.jsx'
import { UnavailableCard } from '../components/Unavailable.jsx'
import { destinationOf, openInAppUrl, isLinkToken } from '../lib/notify/links.js'
import { useNscText } from '../lib/nscStrings.js'

export function LinkPage({ kind }) {
  const { token } = useParams()
  const navigate = useNavigate()
  const { t } = useNscText()
  const signedIn = !!session.getToken()
  const [state, setState] = React.useState({ phase: 'loading' })

  React.useEffect(() => {
    let alive = true
    if (!isLinkToken(token)) { setState({ phase: 'gone' }); return undefined }
    api.share.resolve(token).then((r) => {
      if (!alive) return
      if (!r.available) { setState({ phase: 'gone' }); return }
      api.share.event('link_opened', r.contentType, r.contentId, undefined, 'web')
      const to = destinationOf(r) || r.appRoute
      if (signedIn && to) { navigate(to, { replace: true }); return }
      setState({ phase: 'public', r })
    }).catch(() => alive && setState({ phase: 'gone' }))
    return () => { alive = false }
  }, [token, signedIn, navigate])

  const app = openInAppUrl(kind, token)
  return (
    <div className="nb mx-auto grid min-h-dvh w-full max-w-[28rem] place-items-center bg-background px-4 py-10">
      {state.phase === 'loading' && (
        <div className="flex w-full flex-col gap-3" role="status" aria-label={t('sh.loading')}>
          <Skeleton className="aspect-video w-full rounded-card"/><Skeleton className="h-5 w-1/2"/><Skeleton className="h-3.5 w-11/12"/>
        </div>
      )}
      {state.phase === 'gone' && <UnavailableCard signedIn={signedIn} openInAppHref={app}/>}
      {state.phase === 'public' && (
        <div className="flex w-full flex-col gap-3" role="status">
          {state.r.summary?.thumbnailUrl && <img className="w-full rounded-card bg-sunken object-cover" src={state.r.summary.thumbnailUrl} alt="" style={state.r.summary.aspectRatio ? { aspectRatio: state.r.summary.aspectRatio } : undefined}/>}
          {state.r.summary?.authorFullName && <h1 className="text-xl font-bold text-foreground" dir="auto">{state.r.summary.authorFullName}</h1>}
          {state.r.summary?.caption && <p className="line-clamp-6 text-base leading-relaxed text-foreground" dir="auto">{state.r.summary.caption}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" className="h-11 flex-1 cursor-pointer font-semibold [&_.ico]:size-4" onClick={() => navigate('/login', { state: { from: destinationOf(state.r) } })}><Icon name="lock"/>{t('un.signin')}</Button>
            <Button asChild variant="secondary" className="h-11 flex-1 font-semibold"><a href={app}>{t('un.open_in_app')}</a></Button>
          </div>
          <p className="text-footnote text-muted-foreground">{t('un.in_app_hint')}</p>
        </div>
      )}
    </div>
  )
}
