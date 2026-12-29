/* =========================================================
   Saved page — /saved
   Saved posts (cursor-paginated by savedAt, grouped by collection),
   plus saved research and questions. (POST_ENGAGEMENT §3.4)
   ========================================================= */
import { QuestionCard } from '../components/qna/QuestionCard.jsx'
import React from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Page, PageHeader, Pills, EmptyState, ListSkeleton } from '@/components/nibras/kit'
import { ResearchRows, FeedRows } from '../components/ProfilePosts.jsx'
import { Icon, showToast } from '../components/ui.jsx'
import { uiPrompt, uiConfirm } from '../components/Dialog.jsx'
import { PostCard } from '../components/PostCard.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { api } from '../api/index.js'
import { setPostLike, setPostReaction, withReaction } from '../lib/postLikes.js'
import { postFromResponse } from '../api/adapters.js'
import { normalizeCollections, cleanCollectionName } from '../lib/reelExtras.js'
import { reelText, reelErrorText } from '../lib/reelFormat.js'
import { uiLang } from '../lib/uiLang.js'
import { useListSync } from '../lib/postActions/useListSync.js'
import { UnavailablePostCard } from '../components/postActions/UnavailablePostCard.jsx'

const collOf = (p) => p.savedCollectionName || 'Default'

export function SavedPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [tab, setTab] = React.useState('POSTS')
  const [posts, setPosts] = React.useState([])
  const [researches, setResearches] = React.useState([])
  const [questions, setQuestions] = React.useState([])
  const [loading, setLoading] = React.useState(true)
  const [coll, setColl] = React.useState('ALL')
  const [cursor, setCursor] = React.useState(null)
  const [more, setMore] = React.useState(false)
  const [end, setEnd] = React.useState(false)
  const [qColls, setQColls] = React.useState([])   // saved-question collection names (§18.5)
  const [qColl, setQColl] = React.useState('ALL')
  /* Server collections (GET /me/collections, REELS_VIEWER.md v2 extras §B). null = not deployed → the tabs derived
     from savedCollectionName below stay in charge. */
  const [sColls, setSColls] = React.useState(null)
  const [sColl, setSColl] = React.useState(null)            // null = All saved
  const [sItems, setSItems] = React.useState(null)          // items of the open named collection
  const [sCursor, setSCursor] = React.useState(null)
  const lang = uiLang()

  React.useEffect(() => {
    let alive = true
    Promise.allSettled([
      user?.id ? api.posts.savedPosts(user.id) : Promise.resolve([]),
      api.research.mySaved(),
      api.qna.mySaved(),
      api.qna.savedCollections(),
      api.savedCollections.list(),
    ]).then(([p, r, q, qc, sc]) => {
      if (!alive) return
      if (p.status === 'fulfilled') {
        const list = p.value || []
        setPosts(list); setCursor(list[list.length - 1]?.savedAt || null); setEnd(list.length === 0)
      }
      if (r.status === 'fulfilled') setResearches(r.value || [])
      if (q.status === 'fulfilled') setQuestions(q.value || [])
      if (qc.status === 'fulfilled') setQColls(qc.value || [])
      if (sc.status === 'fulfilled' && Array.isArray(sc.value)) setSColls(normalizeCollections(sc.value))
    }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [user?.id])

  /* ---- Server collections ---------------------------------------------------------------------------------- */
  const refreshColls = () => api.savedCollections.list().then(l => { if (Array.isArray(l)) setSColls(normalizeCollections(l)) }).catch(() => {})
  const itemRow = (it) => {
    if (it?.post) return { kind: 'POST', post: { ...postFromResponse(it.post), savedAt: it.savedAt } }
    if (it?.reel || it?.type === 'REEL') {
      const r = it.reel || {}
      return { kind: 'REEL', id: it.id || r.id, poster: r.media?.posterUrl || null, caption: r.caption || '', handle: r.author?.handle || '' }
    }
    return null
  }
  const openSColl = (name) => {
    setSColl(name); setSItems(name == null ? null : undefined); setSCursor(null)
    if (name == null) return
    api.savedCollections.items(name).then(r => {
      setSItems((r?.items || []).map(itemRow).filter(Boolean)); setSCursor(r?.nextCursor || null)
    }).catch(() => setSItems([]))
  }
  const moreSItems = () => {
    if (!sColl || !sCursor) return
    api.savedCollections.items(sColl, { cursor: sCursor }).then(r => {
      setSItems(xs => [...(xs || []), ...(r?.items || []).map(itemRow).filter(Boolean)]); setSCursor(r?.nextCursor || null)
    }).catch(() => {})
  }
  const newSColl = async () => {
    const raw = await uiPrompt({ title: reelText('newCollection', lang), label: reelText('collectionName', lang), icon: 'bookmark', confirmLabel: reelText('create', lang) })
    const name = cleanCollectionName(raw)
    if (!name) return
    api.savedCollections.create(name).then(() => { refreshColls(); showToast(reelText('create', lang) + ': ' + name) })
      .catch(e => showToast(reelErrorText(e, lang, 'Could not create the collection'), 'err'))
  }
  const renameSColl = async (name) => {
    const raw = await uiPrompt({ title: reelText('rename', lang), label: reelText('collectionName', lang), initial: name, icon: 'bookmark', confirmLabel: reelText('rename', lang) })
    const next = cleanCollectionName(raw)
    if (!next || next === name) return
    api.savedCollections.rename(name, next).then(() => { refreshColls(); if (sColl === name) setSColl(next); showToast('Collection renamed') })
      .catch(e => showToast(reelErrorText(e, lang, 'Could not rename'), 'err'))
  }
  const deleteSColl = async (name) => {
    if (!await uiConfirm({ title: reelText('deleteCollection', lang), message: reelText('collectionDeleteConfirm', lang, { name }), confirmLabel: reelText('deleteCollection', lang), danger: true })) return
    api.savedCollections.remove(name).then(() => { refreshColls(); if (sColl === name) openSColl(null) })
      .catch(e => showToast(reelErrorText(e, lang, 'Could not delete'), 'err'))
  }

  // §18.4 filter saved questions by collection / §18.6 rename a collection
  const pickQColl = (name) => {
    setQColl(name)
    const req = name === 'ALL' ? api.qna.mySaved() : api.qna.mySavedCollection(name)
    req.then(list => setQuestions(list || [])).catch(() => {})
  }
  const renameQColl = async (name) => {
    const next = await uiPrompt({ title:`Rename "${name}"`, label:'New collection name', initial:name, icon:'bookmark', confirmLabel:'Rename' })
    if (!next || !next.trim() || next.trim() === name) return
    api.qna.renameCollection(name, next.trim()).then(() => {
      setQColls(cs => cs.map(c => c === name ? next.trim() : c)); if (qColl === name) setQColl(next.trim())
      showToast('Collection renamed')
    }).catch(() => showToast('Could not rename'))
  }

  // §3.4 — paginate by the last item's savedAt; only stop on a 0-length page
  // (deleted posts are silently dropped, so a short page can still have more).
  const loadMore = () => {
    if (!user?.id || more || end || !cursor) return
    setMore(true)
    api.posts.savedPosts(user.id, { cursor })
      .then(list => {
        const arr = list || []
        setPosts(ps => [...ps, ...arr])
        setCursor(arr[arr.length - 1]?.savedAt || cursor)
        if (!arr.length) setEnd(true)
      })
      .catch(() => {}).finally(() => setMore(false))
  }

  const collections = React.useMemo(() => ['ALL', ...Array.from(new Set(posts.map(collOf)))], [posts])
  const shown = coll === 'ALL' ? posts : posts.filter(p => collOf(p) === coll)

  /* Delete / Undo by the owner come through the shared bus. A post somebody else deleted (a server tombstone, or the bus
     saying it was not me) stays in the list as a calm "no longer available" card with "Remove from saved" (BRIEF 4.4). */
  const markGone = React.useCallback((id) => setPosts(ps => ps.map(p => (String(p.id) === String(id) ? { ...p, unavailable: true } : p))), [])
  useListSync(setPosts, { onGone: markGone })
  // On the Saved screen the bookmark acts as "Remove" — explicit unsave (§3.3)
  const removeSaved = (id) => { setPosts(ps => ps.filter(p => p.id !== id)); api.posts.unsave(id).then(() => showToast('Removed from saved')).catch(() => {}) }
  /* Idempotent like / reaction (lib/postLikes.js): the server's answer is the truth, a failure rolls back. */
  const setRow = (id, liked, type) => setPosts(ps => ps.map(p => (p.id === id ? withReaction(p, liked, type) : p)))
  const like = (id) => {
    const row = posts.find(p => p.id === id); if (!row) return
    const was = !!row.liked, prev = row.myReaction
    setRow(id, !was)
    setPostLike(id, !was).then(t => { if (t !== !was) setRow(id, t) }).catch(() => setRow(id, was, prev))
  }
  const react = (id, type) => {
    const row = posts.find(p => p.id === id); if (!row) return
    if (row.liked && row.myReaction === type) { like(id); return }
    const was = !!row.liked, prev = row.myReaction
    setRow(id, true, type)
    setPostReaction(id, type).catch(() => setRow(id, was, prev))
  }
  const share = (id) => { setPosts(ps => ps.map(p => p.id === id ? { ...p, shares:p.shares + 1 } : p)); showToast('Share link copied'); api.posts.share(id).catch(() => {}) }

  const ALL = '#all'
  const tools = 'flex flex-wrap items-center gap-2 px-4 pb-3 sm:px-0'
  const moreBtn = (props, label) => <div className="mt-4 flex justify-center"><Button type="button" variant="secondary" className="cursor-pointer" {...props}>{label}</Button></div>

  return (
    <Page>
      <PageHeader title="Saved" subtitle="Your bookmarked posts, research papers, and questions in one place.">
        <Pills label="Saved" value={tab} onChange={setTab}
          items={[{ value: 'POSTS', label: 'Posts', icon: 'feed' }, { value: 'RESEARCH', label: 'Research', icon: 'research' }, { value: 'QUESTIONS', label: 'Questions', icon: 'qna' }]}/>
      </PageHeader>

      {loading ? <div role="status" aria-label="Loading saved…"><ListSkeleton rows={4}/></div> : (
        <>
          {tab === 'POSTS' && sColls && (
            <div className="flex items-center gap-2 pe-4 sm:pe-0">
              <Pills className="min-w-0 flex-1" label={reelText('collections', lang)} value={sColl ?? ALL} onChange={(v) => openSColl(v === ALL ? null : v)}
                items={sColls.map(c => ({ value: c.name ?? ALL, label: c.name == null ? reelText('allSaved', lang) : c.name, count: typeof c.count === 'number' ? c.count : 0 }))}/>
              <button type="button" onClick={newSColl} aria-label={reelText('newCollection', lang)} title={reelText('newCollection', lang)}
                className="mb-3 grid size-9 flex-none cursor-pointer place-items-center rounded-full bg-muted text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-4"><Icon name="plus"/></button>
            </div>
          )}
          {tab === 'POSTS' && sColls && sColl != null && (
            <>
              <div className={tools}>
                <Button type="button" variant="secondary" size="sm" className="cursor-pointer" onClick={() => renameSColl(sColl)}>{reelText('rename', lang)}</Button>
                <Button type="button" variant="ghost" size="sm" className="cursor-pointer text-danger hover:bg-danger-soft hover:text-danger" onClick={() => deleteSColl(sColl)}>{reelText('deleteCollection', lang)}</Button>
              </div>
              {sItems === undefined ? <div role="status" aria-label="Loading…"><ListSkeleton rows={3}/></div> : !sItems?.length
                ? <EmptyState icon="bookmark" title={reelText('itemsCount', lang, { n: 0 }, 0)}/>
                : (
                  <>
                    <FeedRows>
                      {sItems.map((it, i) => it.kind === 'POST' && it.post.unavailable
                        ? <UnavailablePostCard key={it.post.id} id={it.post.id} onRemove={(id) => { setSItems(xs => (xs || []).filter(x => x.kind !== 'POST' || x.post.id !== id)); api.posts.unsave(id).then(() => { showToast('Removed from saved'); refreshColls() }).catch(() => {}) }}/>
                        : it.kind === 'POST'
                        ? <PostCard key={it.post.id} post={it.post} index={i} onOpenComments={() => navigate(`/posts/${it.post.id}`)} onShare={share}
                            onSave={(id) => { setSItems(xs => (xs || []).filter(x => x.kind !== 'POST' || x.post.id !== id)); api.posts.unsave(id).then(() => { showToast('Removed from saved'); refreshColls() }).catch(() => {}) }}/>
                        : (
                          <React.Fragment key={it.id}>
                            <button type="button" data-nb-row onClick={() => navigate(`/reels/${it.id}`)}
                              className="flex w-full cursor-pointer items-center gap-3 bg-background px-4 py-3 text-start outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-2">
                              <span className="relative grid h-24 w-[3.375rem] flex-none place-items-center overflow-hidden rounded-md bg-sunken bg-cover bg-center text-muted-foreground [&_.ico]:size-5" style={it.poster ? { backgroundImage: `url(${it.poster})` } : undefined} aria-hidden="true">
                                {!it.poster && <Icon name="reels"/>}
                              </span>
                              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                {it.handle && <b className="text-callout font-semibold text-foreground"><bdi dir="ltr">@{it.handle}</bdi></b>}
                                <bdi dir="auto" className="line-clamp-3 text-sm text-muted-foreground">{it.caption}</bdi>
                              </span>
                            </button>
                          </React.Fragment>
                        ))}
                    </FeedRows>
                    {sCursor && moreBtn({ onClick: moreSItems }, 'Load more')}
                  </>
                )}
            </>
          )}
          {tab === 'POSTS' && !(sColls && sColl != null) && (posts.length ? (
            <>
              {!sColls && collections.length > 2 && (
                <Pills label="Collections" value={coll} onChange={setColl} items={collections.map(c => ({ value: c, label: c === 'ALL' ? 'All' : c }))}/>
              )}
              <FeedRows>
                {shown.map((p,i) => p.unavailable
                  ? <UnavailablePostCard key={p.id} id={p.id} onRemove={removeSaved}/>
                  : <PostCard key={p.id} post={p} index={i} onOpenComments={() => navigate(`/posts/${p.id}`)} onLike={like} onReact={react} onSave={removeSaved} onShare={share}/>)}
              </FeedRows>
              {!end && moreBtn({ disabled: more, onClick: loadMore }, more ? 'Loading…' : 'Load more')}
            </>
          ) : <EmptyState icon="bookmark" title="No saved posts" text="Tap the bookmark on any post to save it here."/>)}

          {tab === 'RESEARCH' && (researches.length
            ? <ResearchRows items={researches} onOpen={r => navigate(`/research/${r.id}`)}/>
            : <EmptyState icon="bookmark" title="No saved research"/>)}

          {tab === 'QUESTIONS' && (<>
            {qColls.length > 0 && (
              <Pills label="Question collections" value={qColl} onChange={pickQColl} items={[{ value: 'ALL', label: 'All' }, ...qColls.map(c => ({ value: c, label: c }))]}/>
            )}
            {qColls.length > 0 && qColl !== 'ALL' && (
              <div className={tools}>
                <Button type="button" variant="secondary" size="sm" className="cursor-pointer" onClick={() => renameQColl(qColl)}>Rename</Button>
              </div>
            )}
            {questions.length
            ? <div className="qna-v2-list" data-view="feed">{questions.map(q => (
                <QuestionCard key={q.id} q={q} timeLabel={q.savedAt ? `Saved ${new Date(q.savedAt).toLocaleDateString(undefined,{day:'numeric',month:'short'})}` : undefined}/>
              ))}</div>
            : <EmptyState icon="bookmark" title="No saved questions"/>}
          </>)}
        </>
      )}
    </Page>
  )
}
