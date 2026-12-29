/* =========================================================
   Research list page — /research
   Owners (MINE tab) can update each item's status inline
   (publish / unpublish / archive / retract / delete) with the
   card patched in place from the server's authoritative response.

   Publish is the one moderated transition on this page (§6.3):
   it can be refused (400 CONTENT_REJECTED), it can answer "not
   yet" (400 CONTENT_UNDER_REVIEW, when a verdict on this text is
   already in flight — the only retryable refusal), or it can be
   HELD, which looks exactly like success apart from the paper
   still being a DRAFT. Held cards keep a "Checking…" chip and
   re-fetch themselves until the verdict lands, because nothing
   pushes one. See src/lib/moderation.js.
   ========================================================= */
import React from 'react'
import { canEditContent } from '../lib/roles.js'
import { useNavigate, Link } from 'react-router-dom'
import { Icon, Verify, Avatar, fmt, showToast } from '../components/ui.jsx'
import { uiConfirm } from '../components/Dialog.jsx'
import { Page, PageHeader, Pills, EmptyState } from '../components/nibras/kit.jsx'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { ResearchComposeModal } from '../components/ResearchComposeModal.jsx'
import { ModerationAlert, ModerationBadge, useHeldWatch } from '../components/Moderation.jsx'
import { isModerationError, isUnderReview, heldPublish } from '../lib/moderation.js'
import { authorOf } from '../lib/userView.js'
import { useAuth } from '../context/AuthContext.jsx'
import { api, adapters } from '../api/index.js'

// Filter chip metadata (icon + contextual subtitle for the hint card)
const FILTER_META = {
  ALL:       { icon:'list',     label:'All your research',  desc:'Everything you authored, across every status.' },
  DRAFT:     { icon:'doc',      label:'Drafts',             desc:'Private — only you can see these. Publish when ready to get a Nibras code.' },
  PUBLISHED: { icon:'check',    label:'Published work',     desc:'Live in the public feed with its Nibras code.' },
  ARCHIVED:  { icon:'bookmark', label:'Archived papers',    desc:'Hidden from public feeds but still readable by direct link — for superseded works that should remain citable.' },
  RETRACTED: { icon:'flag',     label:'Retracted papers',   desc:'Kept publicly readable with a retraction banner — preserves citation integrity.' },
}
const STATUS_ICON = { DRAFT:'doc', ARCHIVED:'lock', RETRACTED:'flag', PUBLISHED:'check' }
const ACTION_TOAST = { publish:'Published', unpublish:'Moved to drafts', archive:'Archived', retract:'Retracted', unretract:'Retraction lifted' }
const STATUS_TONE = {
  PUBLISHED: 'bg-success-soft text-success',
  DRAFT:     'bg-muted text-muted-foreground',
  ARCHIVED:  'bg-muted text-muted-foreground',
  RETRACTED: 'bg-danger-soft text-danger',
}
const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

/* Presentation pieces. They hold no data logic: the page hands them a mapped paper. */
function StatusPill({ status }) {
  const s = String(status || '')
  return (
    <span className={cn('inline-flex h-6 flex-none items-center gap-1 rounded-pill px-2.5 text-xs font-semibold capitalize [&_.ico]:size-3', STATUS_TONE[s] || STATUS_TONE.DRAFT)}>
      <Icon name={STATUS_ICON[s] || 'doc'}/>{s.toLowerCase()}
    </span>
  )
}

/* The paper's Nibras code. Always left-to-right and mono, so it reads the same inside Arabic or Kurdish text. */
function PaperCode({ code, className }) {
  if (!code) return null
  return <bdi dir="ltr" className={cn('font-mono text-xs text-text-secondary', className)}>{code}</bdi>
}

function Cover({ paper, className, play = true }) {
  return (
    <div className={cn('relative overflow-hidden rounded-card bg-muted', className)} style={{ background: paper.cover }} aria-hidden="true">
      {play && paper.hasVideo && (
        <span className="absolute bottom-2 end-2 grid size-8 place-items-center rounded-full bg-background/85 text-foreground [&_.ico]:size-4"><Icon name="play"/></span>
      )}
    </div>
  )
}

function Counts({ m, className }) {
  const cell = 'inline-flex items-center gap-1 [&_.ico]:size-3.5'
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-footnote tabular-nums text-muted-foreground', className)}>
      <span className={cell} title="Reads"><Icon name="eye"/>{fmt(m.views)}<span className="sr-only"> reads</span></span>
      <span className={cell} title="Downloads"><Icon name="download"/>{fmt(m.downloads)}<span className="sr-only"> downloads</span></span>
      <span className={cell} title="Reactions"><Icon name="heart"/>{fmt(m.reactions)}<span className="sr-only"> reactions</span></span>
      <span className={cell} title="Comments"><Icon name="comment"/>{fmt(m.comments)}<span className="sr-only"> comments</span></span>
      <span className={cn(cell, 'font-semibold text-foreground')}><Icon name="cite"/>{fmt(m.citations)} cited</span>
    </div>
  )
}

function RowSkeleton() {
  return (
    <div className="grid gap-4 px-4 pt-2 sm:grid-cols-2 sm:px-0 lg:grid-cols-3" aria-busy="true">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex flex-col overflow-hidden rounded-card border border-border bg-card">
          <Skeleton className="aspect-video w-full rounded-none"/>
          <div className="flex flex-col gap-2.5 p-4"><Skeleton className="h-4 w-11/12"/><Skeleton className="h-4 w-3/5"/><Skeleton className="h-3 w-2/5"/></div>
        </div>
      ))}
    </div>
  )
}

export function ResearchPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  // Every signed-in user can publish research — there are no account types (lib/roles.js).
  const canPublish = !!user
  const [tab, setTab] = React.useState('DISCOVER')
  const [filter, setFilter] = React.useState('ALL')
  const [items, setItems] = React.useState([])
  const [loading, setLoading] = React.useState(true)
  const [composing, setComposing] = React.useState(false)
  const [editing, setEditing] = React.useState(null)
  const [modErr, setModErr] = React.useState(null)     // { id, action, error } — a refused lifecycle call, kept on screen
  const [heldIds, setHeldIds] = React.useState([])     // papers whose publish came back held (200, still DRAFT)

  React.useEffect(() => {
    let alive = true
    setLoading(true); setFilter('ALL')
    const req = tab === 'FOLLOWING' ? api.research.following() : tab === 'MINE' ? api.research.myAll() : api.research.feed()
    req.then(list => { if (alive) setItems(list || []) }).catch(() => { if (alive) setItems([]) }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [tab])

  // Reflect in-place edits from the detail page (title / abstract / tags etc.)
  // without a full reload. The detail page broadcasts the canonical fetch.
  React.useEffect(() => {
    const onUpdated = (e) => {
      const dto = e.detail
      if (!dto?.id) return
      const fresh = adapters.researchFrom(dto)
      setItems(prev => prev.map(it => it.id === dto.id ? { ...it, ...fresh, metrics: it.metrics } : it))
    }
    window.addEventListener('ika:research-updated', onUpdated)
    return () => window.removeEventListener('ika:research-updated', onUpdated)
  }, [])

  // status filter only applies on the "My research" dashboard (§13.2 returns all statuses)
  const list = tab === 'MINE' && filter !== 'ALL' ? items.filter(r => r.status === filter) : items

  // Lifecycle — patch the card from the server response (no refetch). Confirm
  // before retract / delete; show a friendly error toast if the transition is
  // rejected (e.g. INVALID_STATE_TRANSITION) so the UI never goes silent.
  const lifecycle = async (id, action, confirmMsg) => {
    if (confirmMsg) {
      const ok = await uiConfirm({ title:'Retract this research?', message:confirmMsg, confirmLabel:'Retract', danger:true, icon:'flag' })
      if (!ok) return
    }
    const fn = api.research[action]
    if (!fn) return
    try {
      const updated = await fn(id)
      if (updated?.id) {
        const fresh = adapters.researchFrom(updated)
        setItems(prev => prev.map(it => it.id === id ? { ...it, ...fresh, metrics: it.metrics } : it))
      }
      /* Publish is the only scored transition, and its HOLD is a 200 whose paper
         is still a DRAFT — no error, no marker, just a status that didn't move.
         Every other action here returns the status it promises, so this test can
         only fire where it means something. */
      const wasHeld = action === 'publish' && heldPublish(updated)
      setHeldIds(prev => wasHeld ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter(x => x !== id))
      setModErr(null)
      showToast(wasHeld ? 'Sent for checking' : (ACTION_TOAST[action] || 'Updated'))
    } catch (e) {
      /* The refusal's wording is the server's and it is the only explanation the
         author will get, so it is rendered in the page (with the appeal link)
         rather than flashed for two seconds in a toast. */
      if (isModerationError(e)) { setModErr({ id, action, error: e }); return }
      showToast(e?.message || 'Action failed')
    }
  }

  /* Held papers clear on their own and nothing pushes a verdict, so the ones we
     know about re-fetch themselves on the shared back-off until their status
     stops being DRAFT. `heldIds` only ever holds ids whose publish response told
     us it was held — a draft nobody tried to publish is just a draft. */
  const recheckHeld = React.useCallback(async () => {
    if (!heldIds.length) return
    const fresh = await Promise.all(heldIds.map(rid => api.research.get(rid).catch(() => null)))
    const cleared = []
    fresh.forEach(dto => {
      if (!dto?.id) return
      const mapped = adapters.researchFrom(dto)
      setItems(prev => prev.map(it => it.id === dto.id ? { ...it, ...mapped, metrics: it.metrics } : it))
      if (String(dto.status || '').toUpperCase() !== 'DRAFT') cleared.push(dto.id)
    })
    if (cleared.length) {
      setHeldIds(prev => prev.filter(x => !cleared.includes(x)))
      // The only announcement there is: verdicts are never pushed, and the
      // bell stays silent unless a human actually held it.
      showToast(cleared.length === 1
        ? 'Your research is published — everyone can see it now.'
        : 'Your held research papers are published now.')
    }
  }, [heldIds])
  useHeldWatch(heldIds.length > 0, 'RESEARCH', recheckHeld, heldIds.join(','))

  const removeR = async (id) => {
    const ok = await uiConfirm({ title:'Delete this research permanently?', message:'This cannot be undone. Drafts, sources, contributors, media and comments will all be removed.', confirmLabel:'Delete forever', danger:true, icon:'close' })
    if (!ok) return
    const prevList = items
    setItems(prev => prev.filter(it => it.id !== id))                       // optimistic
    try { await api.research.remove(id); showToast('Deleted') }
    catch (e) { setItems(prevList); showToast(e?.message || 'Could not delete') }
  }

  // Editing from the list — fetch full detail so the composer has every field
  // (sources, contributors, cover, video) populated and doesn't lose data.
  const openEdit = async (r) => {
    try { const full = await api.research.get(r.id); setEditing(adapters.researchDetailFrom(full)) }
    catch (e) { showToast(e?.message || 'Could not open editor') }
  }
  const closeEdit = () => setEditing(null)
  const onEdited = (updated) => {
    closeEdit()
    if (!updated?.id) return
    // refetch once to capture the cover/video/contributor uploads done after the PATCH
    api.research.get(updated.id).then(full => {
      const fresh = adapters.researchFrom(full)
      setItems(prev => prev.map(it => it.id === updated.id ? fresh : it))
    }).catch(() => {})
  }

  const onCreated = (created) => {
    // a freshly-saved draft shows up at the top of "All / Drafts" immediately
    if (created?.id) {
      const fresh = adapters.researchFrom(created)
      setItems(prev => prev.some(it => it.id === created.id) ? prev : [fresh, ...prev])
    }
  }

  const hint = tab === 'MINE' && filter !== 'ALL' && FILTER_META[filter]

  const open = (r) => navigate(`/research/${r.id}`)
  /* The whole row opens the paper (as on the phone), and it is an <article> so J/K lands on it; Enter on a
     focused row opens it. Inner buttons and links stop the click themselves. */
  const rowProps = (r) => ({
    onClick: () => open(r),
    onKeyDown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(r) },
  })
  const stop = (e) => e.stopPropagation()

  // Owner lifecycle bar — shared by every layout.
  const ownerBar = (r) => (
    <div className="mt-3 flex flex-wrap items-center gap-2" onClick={stop}>
      <Button size="sm" variant="secondary" onClick={() => openEdit(r)}><Icon name="compose"/>Edit</Button>
      {r.status === 'DRAFT'     && <Button size="sm" onClick={() => lifecycle(r.id, 'publish')}><Icon name="upload"/>Publish</Button>}
      {r.status === 'PUBLISHED' && <Button size="sm" variant="secondary" onClick={() => lifecycle(r.id, 'unpublish')}><Icon name="download"/>To draft</Button>}
      {r.status === 'ARCHIVED'  && <Button size="sm" onClick={() => lifecycle(r.id, 'publish')}><Icon name="check"/>Restore</Button>}
      {r.status !== 'ARCHIVED' && r.status !== 'RETRACTED' && <Button size="sm" variant="secondary" onClick={() => lifecycle(r.id, 'archive')}><Icon name="bookmark"/>Archive</Button>}
      {r.status !== 'RETRACTED' && <Button size="sm" variant="secondary" className="text-danger" onClick={() => lifecycle(r.id, 'retract', 'It stays publicly readable with a retraction banner — citations to it remain valid.')}><Icon name="flag"/>Retract</Button>}
      {r.status === 'RETRACTED' && <Button size="sm" onClick={() => lifecycle(r.id, 'unretract')}><Icon name="check"/>Unretract</Button>}
      <span className="flex-1"/>
      <Button size="icon-sm" variant="ghost" className="text-danger" title="Delete permanently" aria-label="Delete permanently" onClick={() => removeR(r.id)}><Icon name="trash"/></Button>
    </div>
  )

  const byline = (r) => {
    const u = authorOf(r)
    const inner = (<>
      <Avatar initials={u.initials} color={u.avc} size={22} src={u.profileImage}/>
      <span className="truncate font-semibold text-foreground">{u.full}</span>
      {u.verified && <Verify/>}
    </>)
    return (
      <div className="flex min-w-0 items-center gap-1.5 text-footnote text-muted-foreground">
        {r.author
          ? <Link to={`/u/${r.author}`} onClick={stop} className={cn('flex min-w-0 items-center gap-1.5 rounded-pill hover:underline', FOCUS)}>{inner}</Link>
          : <span className="flex min-w-0 items-center gap-1.5">{inner}</span>}
        <span className="flex-none">· {r.time}</span>
      </div>
    )
  }
  const tagRow = (r) => !!r.tags?.length && (
    <div className="flex flex-wrap items-center gap-1.5">
      {r.tags.slice(0, 4).map(t => (
        <Link key={t} to={`/tags/${encodeURIComponent(t)}`} onClick={stop}
          className={cn('inline-flex h-6 items-center rounded-pill bg-scholar-soft px-2.5 text-xs font-medium text-foreground hover:bg-accent', FOCUS)}>#{t}</Link>
      ))}
      {r.tags.length > 4 && <span className="text-xs text-muted-foreground">+{r.tags.length - 4}</span>}
    </div>
  )
  const titleLink = (r, cls) => (
    <h3 dir="auto" className={cn('font-serif font-semibold text-foreground', cls)}>
      <Link to={`/research/${r.id}`} onClick={stop} className={cn('rounded-sm hover:underline', FOCUS)}>{r.title || 'Untitled paper'}</Link>
    </h3>
  )
  const badges = (r, always) => {
    const isHeld = heldIds.includes(r.id)
    if (!always && r.status === 'PUBLISHED' && !isHeld) return null
    return (
      <span className="flex flex-none flex-wrap items-center gap-1.5">
        <StatusPill status={r.status}/>
        {/* Author-only by construction: the chip is driven by a publish response only this viewer received. */}
        {isHeld && <ModerationBadge state="checking"/>}
      </span>
    )
  }
  const ROW = cn('group relative scroll-mt-36 cursor-pointer bg-background', FOCUS)

  // Grid card — cover first.
  const RTile = (r) => {
    const isOwner = tab === 'MINE' && canEditContent(user, r)
    return (
      <article key={r.id} {...rowProps(r)} className={cn(ROW, 'flex flex-col overflow-hidden rounded-card border border-border bg-card transition-shadow hover:shadow-md')}>
        <Cover paper={r} className="aspect-video w-full rounded-none"/>
        <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-4">
        <div className="flex items-center justify-between gap-2">
          <PaperCode code={r.irc}/>
          {badges(r, tab === 'MINE')}
        </div>
        {titleLink(r, 'line-clamp-3 text-lg leading-snug')}
        {r.abstract && <p dir="auto" className="line-clamp-2 text-sm leading-relaxed text-text-secondary">{r.abstract}</p>}
        {tagRow(r)}
        {byline(r)}
        <Counts m={r.metrics} className="mt-auto pt-1"/>
        {isOwner && ownerBar(r)}
        </div>
      </article>
    )
  }

  const tabs = [
    { value:'DISCOVER', label:'Discover' },
    { value:'FOLLOWING', label:'Following' },
    ...(canPublish ? [{ value:'MINE', label:'My research' }] : []),
  ]
  const statusPills = Object.entries(FILTER_META).map(([key, meta]) => ({
    value: key, icon: meta.icon, label: key === 'ALL' ? 'All' : key[0] + key.slice(1).toLowerCase(),
  }))

  return (
    <>
    <Page width="wide">
      <PageHeader
        title="Research"
        subtitle="Papers with a Nibras code, sources and tracked citations."
        actions={canPublish && (
          <Button className="h-11 sm:h-9" onClick={() => setComposing(true)}>
            <Icon name="upload"/><span className="sm:hidden">Publish</span><span className="hidden sm:inline">Publish research</span>
          </Button>
        )}>
        <div className="flex flex-col sm:flex-row sm:items-start sm:gap-2">
          {/* The header already pads the phone layout; the pills bleed back to the edge so they scroll under it. */}
          <Pills label="Research lists" items={tabs} value={tab} onChange={setTab} className="-mx-4 min-w-0 sm:mx-0 sm:flex-1"/>
        </div>
        {tab === 'MINE' && <Pills label="Status" items={statusPills} value={filter} onChange={setFilter} className="-mx-4 sm:mx-0"/>}
      </PageHeader>

      {hint && (
        <div className="mx-4 mb-3 flex items-start gap-3 rounded-card bg-muted p-3 sm:mx-0">
          <span className="grid size-9 flex-none place-items-center rounded-full bg-background text-foreground [&_.ico]:size-4"><Icon name={hint.icon}/></span>
          <div className="min-w-0">
            <b className="block text-sm font-semibold text-foreground">{hint.label}</b>
            <p className="text-footnote text-muted-foreground">{hint.desc}</p>
          </div>
        </div>
      )}

      {/* CONTENT_UNDER_REVIEW is the one refusal a retry can resolve — the
          verdict may simply have landed since. A block gets no button: the
          same text can only be refused the same way, so the way out is the
          editor. */}
      {modErr && (
        <div className="px-4 pb-3">
          <ModerationAlert
            error={modErr.error}
            onRetry={isUnderReview(modErr.error) ? () => lifecycle(modErr.id, modErr.action) : undefined}
            onDismiss={() => setModErr(null)}/>
        </div>
      )}

      {loading ? <RowSkeleton/>
        : !list.length ? (
          <EmptyState
            icon={(hint?.icon) || 'research'}
            title={tab==='MINE' ? (filter === 'ALL' ? 'No research here yet' : `No ${filter.toLowerCase()} research`) : 'No research published yet'}
            text={tab==='MINE' && filter === 'ALL' ? 'Publish your first paper — it starts as a draft.' : undefined}
            action={tab==='MINE' && filter === 'ALL' ? <Button onClick={() => setComposing(true)}><Icon name="upload"/>Publish research</Button> : undefined}
          />
        ) : (
          <div className="grid gap-4 px-4 pt-2 sm:grid-cols-2 sm:px-0 lg:grid-cols-3">{list.map(RTile)}</div>
        )}
    </Page>
    {/* Outside <Page>: the composer still wears its old sheet and must not inherit the .nb reset. */}
    {composing && <ResearchComposeModal onClose={() => setComposing(false)} onCreated={onCreated}/>}
    {editing && <ResearchComposeModal editResearch={editing} onClose={closeEdit} onEdited={onEdited}/>}
    </>
  )
}
