/* =========================================================
   QrResolvePage — /qr/:opaque
   ---------------------------------------------------------
   Where a scanned Nibras QR code lands (SETTINGS §6). The code
   itself carries only an opaque token (32 URL-safe base64
   chars); GET /discovery/qr/resolve/{opaque} trades it for the
   person it points at. The token is NOT an id — the owner can
   rotate it from Settings → Discovery, and every earlier code
   then resolves 404. That is the whole point of the
   indirection, so the failure copy says so rather than
   blaming the scan.

   The path segment is run through extractQrToken because this
   route is reached by more than a camera: someone pastes a
   whole `irc://u/<token>` uri, or a link with a tracker
   suffix, or types the token off a printed card. A dead token
   and a dead network are DIFFERENT failures — only the first
   may claim the code is invalid.

   Deliberately no "Message" action: /chat/:id takes a
   CONVERSATION id, not a user id (see App.jsx routes and
   UserProfilePage, which opens a DM through the API first),
   so a button built on the user id here would be a dead link.
   The profile it sends you to carries the real message entry.
   ========================================================= */
import React from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Page, PageHeader, EmptyState } from '@/components/nibras/kit'
import { Icon, Avatar } from '../components/ui.jsx'
import { ErrorState } from '../components/states.jsx'
import { extractQrToken } from '../lib/qrToken.js'
import { api } from '../api/index.js'

export function QrResolvePage() {
  const navigate = useNavigate()
  const { opaque } = useParams()

  const [user, setUser] = React.useState(null)
  const [state, setState] = React.useState('loading')   // loading | ready | invalid | error
  const [tick, setTick] = React.useState(0)

  /* Accept every shape the token can arrive in; a bare token that our parser
     is too strict for still gets one server try (only the server knows what
     it minted), anything with a scheme or a path does not. */
  const token = React.useMemo(() => {
    const raw = String(opaque || '').trim()
    return extractQrToken(raw) || (/^[A-Za-z0-9_-]+$/.test(raw) ? raw : null)
  }, [opaque])

  React.useEffect(() => {
    let alive = true
    setState('loading')
    setUser(null)
    if (!token) { setState('invalid'); return () => { alive = false } }
    api.settings.discovery.resolveQr(token)
      /* userFrom answers null for an empty body — treat that as a dead token
         rather than rendering a card with no one in it. */
      .then(u => { if (!alive) return; if (u?.id) { setUser(u); setState('ready') } else setState('invalid') })
      /* Only a 404 means "this code is dead". A timeout or a 500 is our
         problem, and telling the user their friend's code is invalid would
         send them off to ask for a new one for nothing. */
      .catch(e => { if (alive) setState(e?.status === 404 ? 'invalid' : 'error') })
    return () => { alive = false }
  }, [token, tick])

  const rotationNote = (
    <p className="mt-4 px-4 text-sm text-muted-foreground sm:px-0">
      A QR code can be rotated at any time. That is what makes a printed or
      forwarded code stop working — the old token stops resolving the moment a
      new one is minted.
    </p>
  )

  return (
    <Page width="form">
      <PageHeader title="Scanned code" subtitle="The account this Nibras code points at."/>

      {state === 'loading' && (
        <div className="flex items-center gap-4 px-4 py-4 sm:px-0" role="status" aria-label="Looking up this code…">
          <Skeleton className="size-[4.5rem] flex-none rounded-full"/>
          <div className="flex flex-1 flex-col gap-2"><Skeleton className="h-4 w-1/2"/><Skeleton className="h-3.5 w-1/3"/></div>
        </div>
      )}

      {state === 'error' && (
        <>
          <ErrorState message="Could not look this code up" onRetry={() => setTick(t => t + 1)}/>
          <TryAnother/>
        </>
      )}

      {state === 'invalid' && (
        <>
          <EmptyState
            icon="alert"
            title="This code is no longer valid"
            text="The person may have rotated their QR code. Ask them for a fresh one."
            action={<Button variant="secondary" className="cursor-pointer [&_.ico]:size-4" onClick={() => navigate('/')}><Icon name="home"/>Go home</Button>}
            className="py-10"
          />
          <TryAnother/>
          {rotationNote}
        </>
      )}

      {state === 'ready' && user && (
        <>
          <div className="flex flex-col items-center gap-1 px-4 py-6 text-center">
            <Avatar size={96} initials={user.initials} color={user.avc} src={user.profileImage}/>
            <h2 className="mt-3 text-xl font-bold text-foreground" dir="auto">{user.full}</h2>
            <p className="text-callout text-muted-foreground"><bdi dir="ltr">@{user.handle}</bdi></p>
            <Button className="mt-4 h-11 cursor-pointer px-6 font-semibold [&_.ico]:size-4" onClick={() => navigate(`/u/${user.id}`)}>
              <Icon name="user"/>View profile
            </Button>
          </div>
          {rotationNote}
        </>
      )}
    </Page>
  )
}

/** Second chance without going back to Settings: paste another code — the
 *  same four shapes the route itself accepts. */
function TryAnother() {
  const navigate = useNavigate()
  const [value, setValue] = React.useState('')
  const [bad, setBad] = React.useState(false)

  const submit = (e) => {
    e.preventDefault()
    const t = extractQrToken(value)
    if (!t) { setBad(true); return }
    setValue('')
    navigate(`/qr/${t}`)
  }

  return (
    <form className="mt-2 flex flex-col gap-2 px-4 sm:px-0" onSubmit={submit}>
      <Label htmlFor="qr-another">Try another code</Label>
      <div className="flex flex-wrap gap-2">
        <Input id="qr-another" className="h-11 min-w-0 flex-[1_1_14rem] rounded-pill px-4"
          value={value} placeholder="Paste a code or link…"
          aria-invalid={bad || undefined}
          aria-describedby={bad ? 'qr-another-e' : undefined}
          onChange={e => { setValue(e.target.value); setBad(false) }}/>
        <Button type="submit" variant="secondary" className="h-11 cursor-pointer px-5 [&_.ico]:size-4" disabled={!value.trim()}>
          <Icon name="search"/>Open
        </Button>
      </div>
      {bad && <p className="text-sm text-danger" id="qr-another-e" role="alert">That doesn’t look like a Nibras code.</p>}
    </form>
  )
}
