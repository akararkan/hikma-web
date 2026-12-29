/* =========================================================
   People page — /people
   ---------------------------------------------------------
   The full "People you may know" surface, plus a way to find a friend you have the number of.

   The web cannot read an address book and no longer uploads one. What it offers instead is the one-number lookup
   (components/nibras/onboarding/ContactLookup.jsx, POST /me/contacts/lookup: one number at a time, 20 a day), and
   "Who can find me by my phone number" lives in Settings > Discovery.

   Look (docs/web/PORT_GUIDE.md): the mobile "Suggested for you" screen on a wide page — a responsive grid of
   round-avatar cards (name, handle, the reason line, a pill Follow, a quiet ✕ to dismiss). No topics, madhhab or
   specialisations are shown.
   ========================================================= */
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Page, PageHeader, EmptyState } from '../components/nibras/kit.jsx'
import { Icon, fmt, showToast } from '../components/ui.jsx'
import { PersonCard, PersonCardSkeleton } from '../components/search/PeopleCards.jsx'
import { ContactLookup } from '../components/nibras/onboarding/ContactLookup.jsx'
import { useOnboardText } from '../lib/onboardStrings.js'
import { api } from '../api/index.js'

function FindByNumber() {
  const { t } = useOnboardText()
  const [open, setOpen] = React.useState(false)
  return (
    <section className="mx-4 rounded-card border border-border bg-card p-4 sm:mx-0">
      <header className="flex flex-wrap items-center gap-3">
        <span className="grid size-11 flex-none place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-5"><Icon name="users"/></span>
        <div className="min-w-[14rem] flex-1">
          <h2 className="text-base font-semibold text-foreground">{t('conTitle')}</h2>
          <p className="mt-0.5 max-w-[65ch] text-footnote leading-normal text-muted-foreground">{t('conLede')}</p>
        </div>
        <Button variant="secondary" className="max-sm:h-11" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-controls="people-lookup">
          {open ? t('close') : t('conLookupTitle')}
        </Button>
      </header>
      {open && (
        <div id="people-lookup" className="mt-4 grid gap-3">
          <ContactLookup idPrefix="people-lookup" showTitle={false}/>
          <p className="max-w-[65ch] text-xs leading-normal text-muted-foreground">{t('conPoint1')} {t('conPoint2')}</p>
        </div>
      )}
    </section>
  )
}

/* ---------------------------------------------------------
   Suggestions — the same data, calls and rules as components/PeopleYouMayKnow.jsx (which still serves the feed strip
   and the right rail): the detailed endpoint, the who-to-follow fallback for a cold graph, an optimistic follow that
   does NOT remove the card, and a permanent dismiss that is put back if the request fails.
   --------------------------------------------------------- */
function usePeopleSuggestions(limit) {
  const [people, setPeople] = React.useState(null)   // null = loading
  const [error, setError] = React.useState(false)

  const load = React.useCallback(() => {
    let alive = true
    setError(false)
    api.posts.suggestionsDetailed({ limit })
      .then(async rows => {
        if (!alive) return
        if (rows.length) { setPeople(rows); return }
        const fallback = await api.users.whoToFollow({ limit }).catch(() => [])
        if (!alive) return
        setPeople((fallback || []).map(u => ({ ...u, candidateId: u.id, reason: u.reason || '', reasons: u.reason ? [u.reason] : [], score: 0, _fallback: true })))
      })
      .catch(() => { if (alive) { setError(true); setPeople([]) } })
    return () => { alive = false }
  }, [limit])
  React.useEffect(() => load(), [load])

  const toggleFollow = React.useCallback((id) => {
    let next = null
    setPeople(ps => (ps || []).map(p => {
      if (p.candidateId !== id) return p
      next = !p.isFollowing
      return { ...p, isFollowing: next, _busy: true }
    }))
    if (next === null) return
    const req = next ? api.users.follow(id) : api.users.unfollow(id)
    req
      .catch(() => {
        setPeople(ps => (ps || []).map(p => p.candidateId === id ? { ...p, isFollowing: !next } : p))
        showToast('Could not update following')
      })
      .finally(() => setPeople(ps => (ps || []).map(p => p.candidateId === id ? { ...p, _busy: false } : p)))
  }, [])

  const dismiss = React.useCallback((id) => {
    let removed = null
    let at = -1
    setPeople(ps => {
      const list = ps || []
      at = list.findIndex(p => p.candidateId === id)
      removed = at >= 0 ? list[at] : null
      return list.filter(p => p.candidateId !== id)
    })
    api.posts.dismissSuggestion(id).catch(() => {
      if (removed) setPeople(ps => { const l = [...(ps || [])]; l.splice(Math.max(0, at), 0, removed); return l })
    })
  }, [])

  return { people, error, loading: people === null, toggleFollow, dismiss, reload: load }
}

/** The why-line. Falls back to something true rather than to nothing. */
const reasonOf = (p) => p.reason
  || (p.mutual > 0 ? `${fmt(p.mutual)} mutual ${p.mutual === 1 ? 'connection' : 'connections'}` : '')
  || (p._fallback ? 'Popular on Nibras' : '')

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(10.25rem,1fr))] gap-3 px-4 sm:px-0'

function SuggestionGrid({ limit }) {
  const navigate = useNavigate()
  const { people, loading, error, toggleFollow, dismiss, reload } = usePeopleSuggestions(limit)

  if (loading) return <div className={GRID} aria-busy="true">{Array.from({ length: 12 }, (_, i) => <PersonCardSkeleton key={i} className="min-h-60"/>)}</div>
  if (error) {
    return (
      <div role="alert">
        <EmptyState icon="alert" title="Couldn’t load suggestions" action={<Button onClick={reload}><Icon name="refresh"/>Try again</Button>}/>
      </div>
    )
  }
  if (!people.length) {
    return <EmptyState icon="users" title="No suggestions yet" text="Follow a few people, join a group, or sync your contacts — suggestions are built from the connections you already have."/>
  }
  return (
    <ul className={GRID}>
      {people.map(p => (
        <li key={p.candidateId} className="min-w-0">
          <PersonCard person={p} reason={reasonOf(p)} className="min-h-60"
            onOpen={() => navigate(`/u/${p.candidateId}`)}
            onDismiss={() => dismiss(p.candidateId)} dismissLabel={`Remove ${p.full} from suggestions`}>
            <Button size="sm" variant={p.isFollowing ? 'secondary' : 'default'} className="max-sm:h-10" disabled={p._busy}
              aria-pressed={!!p.isFollowing} onClick={() => toggleFollow(p.candidateId)}>
              <Icon name={p.isFollowing ? 'followed' : 'follow'}/>
              {p.isFollowing ? 'Following' : 'Follow'}
            </Button>
          </PersonCard>
        </li>
      ))}
    </ul>
  )
}

export function PeoplePage() {
  const navigate = useNavigate()
  /* Remounts the grid after a contact sync or a manual recompute — both are
     async server-side, so this is a re-READ, not a promise the caller awaited. */
  const [epoch, setEpoch] = React.useState(0)
  const [recomputing, setRecomputing] = React.useState(false)

  const recompute = () => {
    setRecomputing(true)
    api.posts.recomputeSuggestions()
      .then(() => { showToast('Rebuilding your suggestions…'); setTimeout(() => setEpoch(n => n + 1), 2000) })
      .catch(() => showToast('Could not rebuild suggestions'))
      .finally(() => setTimeout(() => setRecomputing(false), 2000))
  }

  /* `wide`: this page has no right rail, and a card grid squeezed into the timeline column would leave most of a big
     screen empty beside it. The grid fills the width with as many round-avatar cards as fit (two on a phone). */
  return (
    <Page width="wide">
      <PageHeader title="People you may know"
        subtitle="Built from mutual follows, shared groups, people you message, accounts you engage with, your institution and your contacts."
        actions={(
          <Button variant="secondary" className="max-sm:size-11 max-sm:px-0" disabled={recomputing} onClick={recompute} aria-label={recomputing ? 'Rebuilding…' : 'Refresh'}>
            <Icon name="refresh"/><span className="max-sm:hidden">{recomputing ? 'Rebuilding…' : 'Refresh'}</span>
          </Button>
        )}/>

      <div className="flex flex-col gap-4 pt-1">
        <FindByNumber/>
        <SuggestionGrid key={epoch} limit={40}/>
        <div className="flex justify-center px-4 pt-2">
          <Button variant="ghost" size="lg" onClick={() => navigate('/explore')}><Icon name="search"/>Back to Explore</Button>
        </div>
      </div>
    </Page>
  )
}

export default PeoplePage
