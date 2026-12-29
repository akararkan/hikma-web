/* =========================================================
   Admin — search-index maintenance
   POST /api/v1/admin/search/{corpus}/reindex   (ROLE_ADMIN)
   (SEARCH: indexing-and-reindex.md — mirrored in src/api/admin.js)
   ---------------------------------------------------------
   An operator page, so it is written to be HONEST rather than
   reassuring. Three facts shape every decision below:

   1. A reindex is SYNCHRONOUS. The counts in the response are
      the only receipt that the walk finished, and they arrive
      on the request this page is holding open — which is why a
      run gets a live elapsed clock, why the tab is guarded on
      unload, and why nothing here pretends to be a background
      job with a progress bar it cannot actually observe.
   2. `drop=true` (the default, and the mode that actually
      repairs anything) DELETES the index first. For the length
      of the walk that corpus is missing from search. The
      confirm says exactly that, in those words.
   3. The endpoint is ROLE_ADMIN-only. The route gate lives
      outside this page, so the one failure that gets bespoke
      copy is 401/403: it is about WHO is signed in, never
      about the corpus or the cluster.

   Every other failure keeps the server's own message — the
   person reading it is debugging Elasticsearch and wants the
   real text, not a euphemism.

   There is deliberately no chat-messages corpus; the page says
   so out loud at the bottom rather than leaving a gap someone
   files a bug about.
   ========================================================= */
import React from 'react'
import { Icon, showToast } from '../components/ui.jsx'
import { ToggleRow } from '../components/settings/shared.jsx'
/* Same promise contract as components/Dialog.jsx, drawn as a shadcn AlertDialog; its host is mounted below. */
import { uiConfirm, SettingsDialogHost, useMinWidth } from '../components/settings/dialogs.jsx'
import { api, REINDEX_CORPORA } from '../api/index.js'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Page, PageHeader, EmptyState } from '../components/nibras/kit.jsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/admin/table.jsx'
import { Panel, Chip, Note, Hint, RefusedCard } from '../components/admin/kit.jsx'

/* One glyph per corpus so a row is identifiable before it is read.
   Falls back to `doc` — a corpus added to REINDEX_CORPORA must still render. */
const CORPUS_ICON = {
  posts: 'feed', questions: 'qna', answers: 'comment', research: 'research',
  users: 'users', sounds: 'music',
}

/* Exact counts, never abbreviated. `fmt()` from ui.jsx would turn 12,431 into
   "12.4k", and the entire point of the response is that the operator can
   compare it against what the canonical store is known to hold. */
const count = (n) => Number(n || 0).toLocaleString()

/** ms → the coarsest unit that still reads precisely. A real corpus walk is
 *  measured in minutes; "184032 ms" is a number nobody can parse at a glance. */
function fmtMs(ms) {
  const n = Math.max(0, Math.round(Number(ms) || 0))
  if (n < 1000) return `${n} ms`
  const secs = n / 1000
  if (secs < 60) return `${secs.toFixed(secs < 10 ? 2 : 1)} s`
  const total = Math.round(secs)
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60
  const pad = (v) => String(v).padStart(2, '0')
  return h ? `${h}h ${pad(m)}m ${pad(s)}s` : `${m}m ${pad(s)}s`
}

/** Wall-clock for a run still in flight — ticks once a second, so seconds
 *  precision only (fmtMs's 2-decimal form would jitter for no information). */
function fmtElapsed(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

const DENIED_COPY = 'This account is not a platform administrator — the reindex endpoints are ROLE_ADMIN only.'

/* ApiError carries `.status` / `.code` / `.message` (see src/api/http.js).
   401 and 403 are one situation to the reader: the signed-in account cannot
   do this. Note 401 reaches us only AFTER the http layer's refresh-and-retry
   has already failed, so it is never a merely-expired token. */
const isDenied = (e) => e?.status === 401 || e?.status === 403
const errorCopy = (e) => (isDenied(e) ? DENIED_COPY : (e?.message || e?.code || 'The reindex failed.'))

/* ---------------------------------------------------------
   One corpus: what it walks, what it costs, and the run.
   The parts are shared by the two layouts (table cells from
   900 px, a stacked row below it).
   --------------------------------------------------------- */
function CorpusName({ row }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="grid size-9 flex-none place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-[1.125rem]">
        <Icon name={CORPUS_ICON[row.key] || 'doc'}/>
      </span>
      <span className="min-w-0">
        <b className="block text-callout font-semibold text-foreground">{row.label}</b>
        <span className="block font-mono text-footnote text-muted-foreground">{row.key}</span>
      </span>
    </span>
  )
}

function RunChip({ run, now }) {
  if (!run) return <Chip>Idle</Chip>
  if (run.phase === 'running') return <Chip tone="info" icon="refresh">Running {fmtElapsed(now - run.startedAt)}</Chip>
  if (run.phase === 'done') return <Chip tone="ok" icon="check">Done</Chip>
  return <Chip tone="err" icon="alert">Failed</Chip>
}

/* Disabled for the length of the walk: the run is one long request, and
   a second one for the same corpus would fight the first over the same
   index. Other corpora stay clickable — those are independent walks. */
function RunButton({ row, run, onRun, className }) {
  const running = run?.phase === 'running'
  return (
    <Button type="button" variant={running ? 'secondary' : 'default'} className={cn('max-md:h-11', className)}
      disabled={running} onClick={() => onRun(row)} aria-label={`Reindex ${row.label}`}>
      <Icon name="refresh"/>{running ? 'Reindexing…' : 'Reindex'}
    </Button>
  )
}

/** The receipt of a run: live while it walks, the counts when it reports back, the server's words when it fails. */
function RunReport({ row, run, now }) {
  if (!run) return null
  const running = run.phase === 'running'
  const res = run.phase === 'done' ? run.result : null
  const err = run.phase === 'error' ? run.error : null
  return (
    <div aria-live="polite" className="flex flex-col gap-1.5 text-sm text-foreground">
      {running && (
        <p className="text-muted-foreground">
          Walking {row.store} — {fmtElapsed(now - run.startedAt)} elapsed.{' '}
          {run.drop
            ? <b className="font-semibold text-danger">This corpus is missing from search until it finishes.</b>
            : 'Search stays available; document values are refreshed in place.'}
        </p>
      )}

      {res && (
        <>
          <p className="flex flex-wrap gap-x-5 gap-y-1 [&_b]:font-semibold [&_b]:tabular-nums">
            <span><b>{count(res.documentsIndexed)}</b> <span className="text-muted-foreground">documents</span></span>
            <span><b>{count(res.pages)}</b> <span className="text-muted-foreground">pages</span></span>
            <span><b>{fmtMs(res.durationMs)}</b> <span className="text-muted-foreground">on the server</span></span>
            <span className="text-muted-foreground">{res.indexDropped ? 'Index dropped and recreated from the mapping' : 'Mapping untouched'}</span>
          </p>
          {/* Per-page failures are logged and SKIPPED server-side — a partial
              reindex beats zero — so a low or empty count is the only signal
              the caller ever gets that something went wrong mid-walk. */}
          {res.documentsIndexed === 0 && (
            <p className="text-footnote text-danger">
              Nothing was indexed. Either the store holds no eligible rows, or every page failed and was skipped — check the server log before trusting search on this corpus.
            </p>
          )}
          {run.drop && !res.indexDropped && (
            <p className="text-footnote text-danger">
              A drop was requested but the server reports the index was not dropped — the mapping was NOT recreated, so a mapping repair did not happen.
            </p>
          )}
          {/* Inline notes are part of the API contract (error guide §3). */}
          {res.note && <Note tone="info">{res.note}</Note>}
        </>
      )}

      {err && (
        <>
          <p className="text-danger [overflow-wrap:anywhere]">{errorCopy(err)}</p>
          {/* Raw status + code stay visible even for the friendly 403 copy:
              this reader is the one person who wants them. */}
          <p className="text-xs text-muted-foreground">
            {err?.status ? `HTTP ${err.status}` : 'No response'}{err?.code ? ` · ${err.code}` : ''}
          </p>
        </>
      )}
    </div>
  )
}

export function AdminSearchPage() {
  /* drop defaults to TRUE — it matches the API default and it is the only mode
     that lands new fields or repairs a mapping. The value is captured into the
     run record at click time, so toggling it mid-run never relabels a run that
     is already in flight. */
  const [drop, setDrop] = React.useState(true)
  const [runs, setRuns] = React.useState({})            // corpus key → { phase, drop, startedAt, result?, error? }
  const [, setTick] = React.useState(0)                 // drives the live elapsed clocks
  const asTable = useMinWidth(900)

  /* The overlap guard is a REF, not the runs state: the confirm dialog is
     awaited, so two fast clicks can both pass the state check before either
     re-render lands. The ref is written synchronously and is the real lock. */
  const inFlight = React.useRef(new Set())

  const anyRunning = Object.values(runs).some(r => r.phase === 'running')
  const denied = Object.values(runs).some(r => r.phase === 'error' && isDenied(r.error))
  const runningCount = Object.values(runs).filter(r => r.phase === 'running').length
  const now = Date.now()

  // Only tick while something is actually running — no idle re-render loop.
  React.useEffect(() => {
    if (!anyRunning) return undefined
    const t = setInterval(() => setTick(n => n + 1), 1000)
    return () => clearInterval(t)
  }, [anyRunning])

  /* Closing the tab does not stop the server, but it DOES throw away the
     response — and the counts are the only confirmation the walk completed.
     Worse, on a drop-run the operator would leave not knowing whether the
     index was ever refilled. So: ask before leaving. */
  React.useEffect(() => {
    if (!anyRunning) return undefined
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [anyRunning])

  const start = async (row) => {
    if (inFlight.current.has(row.key)) return
    const dropping = drop
    if (dropping) {
      const ok = await uiConfirm({
        title: `Drop and rebuild “${row.label}”?`,
        message: `The ${row.key} index is deleted first, so ${row.label.toLowerCase()} will be MISSING from search until the walk finishes. ${row.note} The run is synchronous — keep this tab open until it reports back.`,
        confirmLabel: 'Drop and rebuild',
        danger: true,
        icon: 'trash',
      })
      if (!ok) return
      if (inFlight.current.has(row.key)) return          // someone started it while the dialog was open
    }

    inFlight.current.add(row.key)
    const startedAt = Date.now()
    setRuns(r => ({ ...r, [row.key]: { phase: 'running', drop: dropping, startedAt } }))
    try {
      const result = await api.admin.reindex(row.key, { drop: dropping })
      setRuns(r => ({ ...r, [row.key]: { phase: 'done', drop: dropping, startedAt, result } }))
      showToast(`${row.label}: ${count(result.documentsIndexed)} documents indexed`)
    } catch (e) {
      setRuns(r => ({ ...r, [row.key]: { phase: 'error', drop: dropping, startedAt, error: e } }))
      showToast(isDenied(e) ? 'Not a platform administrator' : `${row.label}: reindex failed`)
    } finally {
      inFlight.current.delete(row.key)
    }
  }

  return (
    <Page width="wide">
      <PageHeader title="Search index"
        subtitle="Rebuild a search corpus from its canonical store. Administrators only — every run is synchronous and can take a long time."/>

      <div className="flex flex-col gap-4 px-4 pt-1 sm:px-0">
        {/* The unmistakable "you are not an admin" state. It replaces nothing —
            the rows stay usable, because the fix may be signing in elsewhere
            and retrying — but it is impossible to miss. */}
        {denied && (
          <RefusedCard title="Not a platform administrator">
            <p>
              The server refused with <b>401/403</b>. These endpoints require <b>ROLE_ADMIN</b>; nothing on this page will run for the account currently signed in.
            </p>
            <p>Sign in with an administrator account and run it again. No index was touched.</p>
          </RefusedCard>
        )}

        {anyRunning && (
          <Note tone="info" icon="refresh" role="status">
            Reindexing {runningCount} {runningCount === 1 ? 'corpus' : 'corpora'} — keep this tab open
          </Note>
        )}

        {/* ---------- the drop control ---------- */}
        <Panel icon="settings" title="Rebuild mode" bodyClassName="gap-2">
          <ToggleRow
            title="Drop and recreate the index"
            desc={<><b className="font-semibold text-foreground">drop = true</b> — deletes the index, then explicitly recreates it from the entity mapping before re-emitting every document. This is the mode that lands new fields.</>}
            on={drop} onToggle={() => setDrop(v => !v)}/>
          <Hint>
            <b>drop = false</b> — refreshes document values in place without touching the mapping. Search keeps working throughout; a broken mapping stays broken.
          </Hint>

          {drop ? (
            <Note tone="err">
              While a drop-reindex runs, <b className="font-semibold">that corpus is missing from search entirely</b> — the index is deleted before the first document is written back. Nothing else is at risk: every index is a rebuildable projection of Postgres or Cassandra, and the canonical rows are never touched.
            </Note>
          ) : (
            <Note tone="warn" icon="info">
              Values only. Use this to catch an index up after a bad deploy or a dropped event — not to fix a field that is typed wrong.
            </Note>
          )}

          {/* The reason drop=true exists at all — worth stating where the toggle
              is, because the symptom (a filter that silently stops filtering)
              never looks like an indexing problem from the outside. */}
          <Hint className="text-xs">
            <b>The dynamic-mapping trap:</b> an index auto-created by its first document write maps every string as <b>text</b>, including the lifecycle keywords <b>visibility</b>, <b>status</b> and <b>postType</b>. An exact <b>term</b> filter never matches analysed text, so privacy and status filters quietly stop filtering instead of failing. If a filter is mysteriously letting everything through, check <b>GET {'{index}'}/_mapping</b> for keyword fields typed <b>text</b>, then reindex that corpus with drop = true.
          </Hint>
        </Panel>

        {/* ---------- the six corpora ---------- */}
        <section aria-labelledby="adm-corpora" className="min-w-0 overflow-hidden rounded-card border border-border bg-card text-card-foreground">
          <div className="border-b border-separator p-4 sm:px-5">
            <h3 id="adm-corpora" className="flex items-center gap-2 text-callout font-semibold text-foreground">
              <span className="grid size-5 flex-none place-items-center text-muted-foreground [&_.ico]:size-[1.125rem]"><Icon name="search"/></span>
              Corpora
            </h3>
            <Hint className="mt-1">
              Each row walks its canonical store and re-emits every eligible document. Runs of <i>different</i> corpora can overlap; a corpus already running is locked until it reports back. Pages that fail are logged and skipped server-side — a partial reindex beats none.
            </Hint>
          </div>

          {!REINDEX_CORPORA.length ? (
            <EmptyState icon="search" title="No corpora defined" text="REINDEX_CORPORA is empty — nothing on this build can be reindexed."/>
          ) : asTable ? (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="ps-5">Corpus</TableHead>
                  <TableHead>Canonical store</TableHead>
                  <TableHead className="w-36">Last run</TableHead>
                  <TableHead className="w-40 pe-5 text-end"><span className="sr-only">Action</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {REINDEX_CORPORA.map(row => {
                  const run = runs[row.key]
                  return (
                    <React.Fragment key={row.key}>
                      <TableRow data-nb-row="" className={cn(run && 'border-b-0')}>
                        <TableCell className="ps-5"><CorpusName row={row}/></TableCell>
                        <TableCell>
                          <span className="block text-sm text-foreground">{row.store}</span>
                          <span className="block text-footnote text-muted-foreground">{row.note}</span>
                        </TableCell>
                        <TableCell><RunChip run={run} now={now}/></TableCell>
                        <TableCell className="pe-5 text-end"><RunButton row={row} run={run} onRun={start}/></TableCell>
                      </TableRow>
                      {run && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell colSpan={4} className="px-5 pt-0 pb-3.5"><RunReport row={row} run={run} now={now}/></TableCell>
                        </TableRow>
                      )}
                    </React.Fragment>
                  )
                })}
              </TableBody>
            </Table>
          ) : (
            <ul>
              {REINDEX_CORPORA.map(row => {
                const run = runs[row.key]
                return (
                  <li key={row.key} data-nb-row="" className="flex flex-col gap-2.5 border-b border-separator p-4 last:border-b-0">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0 flex-1"><CorpusName row={row}/></div>
                      <RunChip run={run} now={now}/>
                    </div>
                    <p className="text-footnote text-muted-foreground">{row.store} · {row.note}</p>
                    <RunReport row={row} run={run} now={now}/>
                    <RunButton row={row} run={run} onRun={start} className="w-full"/>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* ---------- the deliberate omission ---------- */}
        <Panel icon="chat" title="Chat messages are not here — on purpose">
          <Hint>
            There is deliberately <b>no chat-messages reindex</b>. That store is partitioned per conversation, so there is no efficient full scan to walk — and none is needed: the message index self-heals per message on send, edit and delete. An absent corpus here is the design, not a missing feature.
          </Hint>
        </Panel>
      </div>

      {/* The drop confirmation, as an alert dialog. */}
      <SettingsDialogHost/>
    </Page>
  )
}
