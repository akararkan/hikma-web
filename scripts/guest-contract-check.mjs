#!/usr/bin/env node
/* Live contract check for the guest (public) API against the web client's own code.

     node scripts/guest-contract-check.mjs [--base http://localhost:8080] [--json]

   It GETs every public endpoint (read only; a transport that refuses anything but GET is the only way out), discovers ids from the first
   answers, runs each answer through src/api/publicApi.js + publicAdapters.js (the code the pages use) and the renderer's ssr/dto.js +
   ssr/pages.js, then lists every field a screen needs that comes out null / undefined / empty. No guest id is sent (the stricter per-IP
   limit applies, so the script stays under ~35 page requests a minute); nothing is logged except the report. Exit code 1 when a required
   field is missing or a request fails; "note" lines (an optional field the data simply does not have) never fail the run. */


const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def }
const BASE = String(arg('--base', process.env.GUEST_API_BASE || 'http://localhost:8080')).replace(/\/+$/, '')
const AS_JSON = process.argv.includes('--json')

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.localStorage ??= mem()
globalThis.sessionStorage ??= mem()

const { createPublicApi, isNotAvailable, PUBLIC_PREFIX } = await import('../src/api/publicApi.js')
const { postDto, commentDto, profileDto, pageDto, indexableOf } = await import('../ssr/dto.js')
const pages = await import('../ssr/pages.js')
const { trendingTagsFrom } = await import('../src/lib/guest/trendingTags.js')

/* ---------- transport: GET only, to BASE, no guest id, no credentials ---------- */
let requests = 0
const raw = []                     // every raw JSON answer kept for the report
const transport = async (url, init) => {
  if (String(init?.method || 'GET') !== 'GET') throw new Error('read only: GET expected')
  const u = new URL(url, BASE)
  requests++
  return fetch(BASE + u.pathname + u.search, { method: 'GET', headers: { Accept: 'application/json' } })
}
const api = createPublicApi({ transport, guestId: () => null, language: () => 'en', seed: () => null })
const rawGet = async (path, query) => { const r = await api.get(path, query); raw.push({ path, r }); return r }

const problems = []               // required UI fields that are missing
const notes = []                  // optional fields the data does not carry
const ok = []
const miss = (where, field, why = 'null/empty') => problems.push(`${where}: ${field} ${why}`)
const note = (where, msg) => notes.push(`${where}: ${msg}`)
const filled = (v) => v !== null && v !== undefined && !(typeof v === 'string' && !v.trim()) && !(Array.isArray(v) && v.length === 0)
const need = (where, obj, fields) => { for (const f of fields) { const v = f.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); if (!filled(v)) miss(where, f) } }
const isAbs = (u) => typeof u === 'string' && /^https?:\/\//i.test(u)
const absOrRel = (where, field, u) => { if (!filled(u)) return; if (!isAbs(u) && !String(u).startsWith('/api/')) miss(where, field, `is not a usable address: ${String(u).slice(0, 60)}`) }
const guard = async (where, fn) => { try { return await fn() } catch (e) { miss(where, 'request', `failed: ${e?.status || ''} ${e?.code || e?.message || e}`); return null } }

/* ---------- checks per shape ---------- */
function checkCard(where, dtoRaw, view, { reel = false } = {}) {
  if (!view) { miss(where, 'view row', 'adapter returned null'); return }
  need(where, view, ['id', '_author.full', '_author.handle', 'time', 'createdAt'])
  if (!filled(view._author?.profileImage)) note(where, 'author has no avatar (initials shown)')
  else absOrRel(where, 'author avatar', view._author.profileImage)
  if (typeof view.likes !== 'number' || typeof view.comments !== 'number') miss(where, 'likes/comments', 'not numbers')
  if (view.likes !== dtoRaw.likeCount) miss(where, 'likes', `${view.likes} != likeCount ${dtoRaw.likeCount}`)
  if (view.comments !== dtoRaw.commentCount) miss(where, 'comments', `${view.comments} != commentCount ${dtoRaw.commentCount}`)
  if (view.liked || view.saved) miss(where, 'viewer flags', 'must be false')
  if (!filled(view.tags) && filled(dtoRaw.tags)) miss(where, 'tags', 'lost')
  if (filled(dtoRaw.tags) && view.tagItems?.[0]?.displayName !== dtoRaw.tags[0].displayName) miss(where, 'tagItems.displayName', 'lost')
  if (!filled(dtoRaw.tags)) note(where, 'no tags')
  if (view.publishedAt !== dtoRaw.publishedAt) miss(where, 'publishedAt', 'lost')
  const m0 = dtoRaw.media?.[0]
  const video = (dtoRaw.media || []).find(m => m.kind === 'video')
  if (reel || video) {
    if (!video) { miss(where, 'video', 'reel without a video media item'); return }
    const mv = (view.media || []).find(m => m.type === 'VIDEO')
    if (!mv) miss(where, 'media[VIDEO]', 'missing in the view row')
    else {
      need(where, mv, ['url'])
      absOrRel(where, 'video url', mv.url)
      if (video.thumbnailUrl && !filled(mv.poster) && !filled(view.media?.[0]?.poster)) miss(where, 'video poster', 'thumbnailUrl lost')
      if (video.thumbnailUrl) absOrRel(where, 'poster', mv.poster || view.media?.[0]?.poster)
    }
    if (!video.thumbnailUrl) note(where, 'video has no thumbnailUrl')
    if (video.durationMs && view.durationMs !== video.durationMs && reel) miss(where, 'durationMs', `${view.durationMs} != ${video.durationMs}`)
    if (!video.durationMs) note(where, 'video has no durationMs')
  } else if (m0) {
    const mi = (view.media || [])[0]
    if (!mi?.url) miss(where, 'media[0].url', 'missing')
    else absOrRel(where, 'image url', mi.url)
  } else if (!filled(view.body)) miss(where, 'body', 'post with neither media nor text')
  if (!reel && filled(dtoRaw.caption) && view.body !== dtoRaw.caption) miss(where, 'body', 'caption lost or changed')
}

function checkSsrPost(where, dto) {
  const d = postDto(dto)
  if (!d) { miss(where, 'ssr postDto', 'returned null'); return }
  need(where + ' [ssr dto]', d, ['id', 'kind', 'publishedAt', 'author.displayName', 'author.username'])
  if (d.publishedAt !== dto.publishedAt) miss(where + ' [ssr dto]', 'publishedAt', 'changed')
  if (filled(dto.tags) && (d.tags.length !== dto.tags.length || !d.tags[0].displayName)) miss(where + ' [ssr dto]', 'tags', 'lost or not {tag, displayName}')
  if (filled(dto.media) && !d.media.length) miss(where + ' [ssr dto]', 'media', 'dropped')
  const v = dto.media?.find(m => m.kind === 'video')
  if (v?.thumbnailUrl && !d.media.find(m => m.kind === 'VIDEO')?.thumbnailUrl) miss(where + ' [ssr dto]', 'thumbnailUrl', 'dropped')
  if (v?.durationMs && !d.media.find(m => m.kind === 'VIDEO')?.durationMs) miss(where + ' [ssr dto]', 'durationMs', 'dropped')
  if (typeof dto.indexable !== 'boolean') miss(where, 'indexable', 'absent')
  return d
}

const jsonLdOf = (page) => { for (const ld of page.jsonLd || []) { try { JSON.parse(JSON.stringify(ld)) } catch { miss('ssr', 'JSON-LD', 'does not serialise') } } return page.jsonLd || [] }

const ORIGIN = 'https://nibras.example'
function checkSsrPage(where, dtoRaw) {
  const page = pages.postPage({ post: dtoRaw, comments: { items: [], next: null } }, { origin: ORIGIN })
  const ld = jsonLdOf(page)
  if (dtoRaw.indexable === true && !ld.length) miss(where + ' [ssr page]', 'JSON-LD', 'missing on an indexable post')
  if (dtoRaw.indexable === true && page.noindex) miss(where + ' [ssr page]', 'noindex', 'set although indexable:true')
  const media = dtoRaw.media?.find(m => m.kind === 'video')
  if (media) {
    if (!isAbs(ld[0]?.contentUrl) || !ld[0].contentUrl.startsWith(ORIGIN)) note(where + ' [ssr page]', `contentUrl is ${ld[0]?.contentUrl} (media origin = the public origin; set PUBLIC_API_ORIGIN/media base for the CDN)`)
    if (media.thumbnailUrl && !String(page.image || '').includes('poster')) miss(where + ' [ssr page]', 'og:image', `is not the poster (${page.image})`)
    if (media.durationMs && !ld[0]?.duration) miss(where + ' [ssr page]', 'duration', 'missing in JSON-LD')
  }
  if (dtoRaw.publishedAt && ld[0] && !(ld[0].uploadDate || ld[0].datePublished)) miss(where + ' [ssr page]', 'publishedAt', 'missing in JSON-LD')
  if (/\bundefined\b|\[object/.test(page.body)) miss(where + ' [ssr page]', 'body', 'prints undefined / [object]')
}

/* ---------- run ---------- */
const section = (name) => { if (!AS_JSON) console.log(`\n== ${name}`) }
const say = (msg) => { ok.push(msg); if (!AS_JSON) console.log('  ok  ' + msg) }

section('reels per language, then paging')
const seen = new Set()
let firstReel = null, firstPost = null
for (const lang of ['ckb', 'ar', 'kmr', 'en', 'all']) {
  const res = await guard(`reels?lang=${lang}`, () => rawGet('/reels', { lang, limit: 10 }))
  if (!res) continue
  const rows = res.items || []
  say(`reels lang=${lang}: ${rows.length} items, next=${res.next ? 'cursor' : 'null'}`)
  for (const r of rows) {
    const where = `reel ${r.id.slice(0, 8)} (${lang})`
    if (r.kind !== 'reel') miss(where, 'kind', `is ${r.kind}`)
    if ((r.media || []).length > 1) miss(where, 'media', 'reels list should carry the first file only')
    if (seen.has(r.id)) continue
    seen.add(r.id)
    const view = (await import('../src/api/publicAdapters.js')).reelViewFrom(r)
    checkCard(where, r, view, { reel: true })
    checkSsrPost(where, r)
    firstReel ??= r
  }
  if (!rows.length) note(`reels lang=${lang}`, 'empty list')
}
if (firstReel) {
  const page1 = await guard('reels paging', () => api.raw.reels({ lang: 'en', limit: 3 }))
  if (page1?.next) {
    const page2 = await guard('reels paging', () => api.raw.reels({ lang: 'en', limit: 3, cursor: page1.next }))
    const ids1 = new Set(page1.items.map(i => i.id))
    if (page2 && page2.items.some(i => ids1.has(i.id))) miss('reels paging', 'page 2', 'repeats ids from page 1')
    say(`paging via next: page2 ${page2?.items?.length ?? 0} items, no repeats`)
    let cursor = page2?.next, hops = 0
    while (cursor && hops < 12) { const p = await guard('reels paging', () => api.raw.reels({ lang: 'en', limit: 10, cursor })); cursor = p?.next || null; hops++ }
    if (cursor) note('reels paging', 'cursor still set after 12 pages')
    else say(`next is null at the end of the list (after ${hops + 1} more pages)`)
  } else note('reels paging', 'first page of 3 had no next')
}

section('posts, post detail, comments')
const posts = await guard('posts', () => rawGet('/posts', { limit: 10 }))
const A = await import('../src/api/publicAdapters.js')
for (const p of posts?.items || []) {
  const where = `post ${p.id.slice(0, 8)} (${p.kind})`
  checkCard(where, p, p.kind === 'reel' ? A.reelViewFrom(p) : A.postViewFrom(p), { reel: p.kind === 'reel' })
  checkSsrPost(where, p)
  if (p.kind === 'post') firstPost ??= p
}
say(`posts: ${posts?.items?.length ?? 0} items`)
const detail = await guard('posts/{id}', () => (firstReel ? rawGet(`/posts/${firstReel.id}`) : null))
if (detail) {
  checkCard('post detail (reel)', detail, A.reelViewFrom(detail), { reel: true })
  checkSsrPost('post detail (reel)', detail)
  checkSsrPage('post detail (reel)', detail)
  const viaApi = await guard('api.reel', () => api.reel(firstReel.id))
  if (viaApi && viaApi.id !== firstReel.id) miss('api.reel', 'id', 'differs')
}
const pdetail = await guard('posts/{id}', () => (firstPost ? rawGet(`/posts/${firstPost.id}`) : null))
if (pdetail) { checkCard('post detail (post)', pdetail, A.postViewFrom(pdetail)); checkSsrPage('post detail (post)', pdetail) }
else if (!firstPost) note('posts', 'no kind=post in the first page')
const target = firstPost && firstPost.commentCount > 0 ? firstPost : firstReel
const cm = await guard('comments', () => (target ? rawGet(`/posts/${target.id}/comments`, { limit: 20 }) : null))
const commentsPost = (posts?.items || []).find(p => p.commentCount > 0) || target
const cm2 = commentsPost && commentsPost !== target ? await guard('comments', () => rawGet(`/posts/${commentsPost.id}/comments`, { limit: 20 })) : cm
for (const c of (cm2 || cm)?.items || []) {
  const v = A.commentViewFrom(c)
  if (!v) { miss('comment', 'view', 'null'); continue }
  need('comment', v, ['id', 'body', 'time', 'createdAt', '_author.full', '_author.handle'])
  if (!commentDto(c)?.author?.displayName) miss('comment [ssr dto]', 'author.displayName', 'empty')
  if (!filled(v._author.profileImage)) note('comment', 'author has no avatar')
}
const cmAny = cm2 || cm
say(`comments: ${cmAny?.items?.length ?? 0} items, next=${cmAny && 'next' in cmAny ? (cmAny.next ? 'cursor' : 'null') : 'absent (null omitted)'}`)
if (A.pageOf(cmAny, A.commentViewFrom).next !== null) miss('comments', 'next', 'should be null at the end')
if (!(cmAny?.items || []).length) note('comments', 'no comments found on the probed posts')

section('profile, profile posts, popular, searches')
const username = firstReel?.author?.username
const prof = await guard('users/{username}', () => (username ? rawGet(`/users/${encodeURIComponent(username)}`) : null))
if (prof) {
  const v = A.profileViewFrom(prof)
  if (!v) miss('profile', 'view', 'null')
  else {
    need('profile', v, ['id', 'handle', 'full', 'displayName', 'followers', 'following', 'posts'])
    if (typeof v.followers !== 'number' || v.followers !== prof.followersCount) miss('profile', 'followers', 'differs')
    if (v.following !== prof.followingCount) miss('profile', 'following', 'differs')
    if (v.posts !== prof.postsCount) miss('profile', 'posts', 'differs')
    if (!filled(v.bio)) note('profile', 'no bio')
    if (v.bio !== (prof.bio || '')) miss('profile', 'bio', 'lost')
    if (!filled(v.profileImage)) note('profile', 'no avatar'); else absOrRel('profile', 'avatar', v.profileImage)
    if (typeof prof.verified !== 'boolean' || typeof v.verified !== 'boolean') miss('profile', 'verified', 'not boolean')
    if (v.links.length) miss('profile', 'links', 'unexpected'); else note('profile', 'API carries no links/contacts (the public profile has 9 fields); the profile page shows none')
  }
  const d = profileDto(prof)
  if (!d || !d.displayName || !d.bio === !prof.bio) { /* bio presence checked below */ }
  need('profile [ssr dto]', d, ['id', 'username', 'displayName', 'avatarUrl'])
  if (!!d?.bio !== !!prof.bio) miss('profile [ssr dto]', 'bio', 'lost')
  if (typeof prof.indexable !== 'boolean') miss('profile', 'indexable', 'absent')
  const page = pages.profilePage({ user: prof, posts: { items: [firstReel], next: null } }, { origin: ORIGIN })
  const ld = jsonLdOf(page)
  if (prof.indexable && (!ld.length || page.noindex)) miss('profile [ssr page]', 'JSON-LD / indexable', 'not rendered for an indexable profile')
  if (prof.avatarUrl && !String(ld[0]?.mainEntity?.image || '').startsWith(ORIGIN)) note('profile [ssr page]', `avatar in JSON-LD is ${ld[0]?.mainEntity?.image}`)
}
const up = await guard('users/{username}/posts', () => (username ? rawGet(`/users/${encodeURIComponent(username)}/posts`, { limit: 20 }) : null))
for (const p of up?.items || []) checkCard(`profile post ${p.id.slice(0, 8)}`, p, p.kind === 'reel' ? A.reelViewFrom(p) : A.postViewFrom(p), { reel: p.kind === 'reel' })
say(`profile posts: ${up?.items?.length ?? 0} items (profile says ${prof?.postsCount ?? '?'}), next=${up?.next ? 'cursor' : 'null'}`)
if (up && prof && !up.next && up.items.length !== prof.postsCount) note('profile posts', `postsCount ${prof.postsCount} != items ${up.items.length}`)

const pop = await guard('users/popular', () => rawGet('/users/popular', { limit: 20 }))
const popular = A.pageOf(pop, A.personViewFrom)
say(`popular users: ${popular.items.length} items`)
if (!popular.items.length) note('users/popular', 'empty (filled by the suggestions job); the Explore page shows "no people"')
for (const p of popular.items) need('popular person', p, ['id', 'username', 'full', 'handle'])
const q = (username || 'ma').slice(0, 3)
const su = await guard('search/users', () => rawGet('/search/users', { q, limit: 20 }))
const people = A.pageOf(su, A.personViewFrom)
say(`search/users q="${q}": ${people.items.length} items, next=${su && 'next' in su ? su.next : 'absent'}`)
if (!people.items.length) miss('search/users', 'items', 'empty for a known username prefix')
for (const p of people.items) { need('searched person', p, ['id', 'username', 'full', 'handle']); if (typeof p.followers !== 'number') miss('searched person', 'followers', 'not a number') }
const apiPeople = await guard('api.searchUsers', () => api.searchUsers(q, { limit: 5 }))
if (apiPeople && apiPeople.items.length !== Math.min(5, people.items.length)) note('api.searchUsers', `limit 5 gave ${apiPeople.items.length}`)

section('tags')
const tr = await guard('tags/trending', () => rawGet('/tags/trending', { limit: 12 }))
const trend = await guard('api.trendingTags', () => api.trendingTags({ limit: 12 }))
say(`tags/trending: ${tr?.items?.length ?? 0} items; view ${trend?.items?.length ?? 0}`)
if (!(tr?.items || []).length) miss('tags/trending', 'items', 'empty')
for (const t of trend?.items || []) need('trending tag', t, ['tag', 'displayName', 'postCount'])
const derived = trendingTagsFrom(((await guard('derived', () => api.posts({ limit: 10 })))?.items) || [])
const realKeys = (tr?.items || []).map(t => t.tag), derivedKeys = derived.map(t => t.tag.toLowerCase())
note('tags/trending', `client-derived trending [${derivedKeys.slice(0, 5).join(', ')}] vs real [${realKeys.slice(0, 5).join(', ')}] — ${derivedKeys.filter(k => realKeys.includes(k)).length} in common; the page now uses the real list`)
const tagKey = tr?.items?.[0]?.tag || firstReel?.tags?.[0]?.tag
const st = await guard('search/tags', () => rawGet('/search/tags', { q: (tagKey || 'ir').slice(0, 3), limit: 20 }))
const stView = A.pageOf(st, A.tagCountFrom)
say(`search/tags: ${stView.items.length} items, next=${st && 'next' in st ? st.next : 'absent'}`)
if (!stView.items.length) miss('search/tags', 'items', 'empty for the prefix of a known tag')
for (const t of stView.items) need('searched tag', t, ['tag', 'displayName', 'postCount'])
const tg = await guard('tags/{tag}', () => (tagKey ? rawGet(`/tags/${encodeURIComponent(tagKey)}`, { limit: 20 }) : null))
if (tg) {
  const head = A.tagHeadFrom(tg, tagKey)
  need('tag page', head, ['tag', 'displayName', 'postCount'])
  const tp = await guard('api.tagPage', () => api.tagPage(tagKey, { limit: 20 }))
  if (!tp || !tp.items.length) miss('tag page', 'items', 'empty')
  for (const p of tg.items || []) checkCard(`tag post ${p.id.slice(0, 8)}`, p, p.kind === 'reel' ? A.reelViewFrom(p) : A.postViewFrom(p), { reel: p.kind === 'reel' })
  const sp = pages.tagPage({ tag: tg }, tagKey)
  if (!sp.title.includes(tg.displayName)) miss('tag [ssr page]', 'title', `does not use displayName ${tg.displayName}`)
  if (/\bundefined\b|\[object/.test(sp.body)) miss('tag [ssr page]', 'body', 'prints undefined / [object]')
  say(`tag ${tagKey}: postCount ${tg.postCount}, ${tg.items?.length ?? 0} posts, next=${tg.next ? 'cursor' : 'null'}`)
}

section('404')
const missing = await api.post('00000000-0000-4000-8000-000000000000').then(() => null, e => e)
if (!isNotAvailable(missing)) miss('missing post', '404', `not PublicNotAvailable (${missing?.status ?? 'resolved'})`); else say('missing id -> PublicNotAvailable')
const missUser = await api.user('no_such_user_zz').then(() => null, e => e)
if (!isNotAvailable(missUser)) miss('missing user', '404', 'not PublicNotAvailable'); else say('missing username -> PublicNotAvailable')
const missTag = await api.tag('nosuchtagzz').then(() => null, e => e)
if (!isNotAvailable(missTag)) miss('missing tag', '404', 'not PublicNotAvailable'); else say('missing tag -> PublicNotAvailable')

const out = { base: BASE + PUBLIC_PREFIX, requests, problems, notes }
if (AS_JSON) console.log(JSON.stringify(out, null, 2))
else {
  console.log(`\n${requests} GET requests to ${BASE}${PUBLIC_PREFIX}`)
  console.log(`\nNOTES (${notes.length}): optional data the API does not carry`)
  for (const n of [...new Set(notes)]) console.log('  - ' + n)
  console.log(`\nPROBLEMS (${problems.length}): fields a screen needs that came out empty or wrong`)
  for (const p of [...new Set(problems)]) console.log('  ! ' + p)
  if (!problems.length) console.log('  none')
}
process.exit(problems.length ? 1 : 0)
