// The web guest client against REAL public API answers (tests/fixtures/guest-live/*.json, captured from the dev backend's seed data with
// scripts/guest-contract-check.mjs' endpoints). Pins the contract the client first got wrong: `thumbnailUrl` (not posterUrl), lower-case media
// kind, tags as { tag, displayName }, `next` absent at the end, relative /api/v1/media/... URLs, `indexable`, `durationMs`, `publishedAt`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()

const fx = (name) => JSON.parse(readFileSync(new URL(`./fixtures/guest-live/${name}.json`, import.meta.url), 'utf8'))
const F = { reelsPage: fx('reels-page'), reel: fx('reel-detail'), postText: fx('post-text'), postImage: fx('post-image'), profile: fx('profile'), profilePosts: fx('profile-posts'), comments: fx('comments'), tag: fx('tag-page'), trending: fx('trending'), searchTags: fx('search-tags'), searchUsers: fx('search-users') }

const { createPublicApi, isNotAvailable } = await import('../src/api/publicApi.js')
const { postDto, profileDto, mediaDto, tagHeadDto } = await import('../ssr/dto.js')
const { mediaOf } = await import('../ssr/media.js')
const { handleRequest } = await import('../ssr/handle.js')
const { fakeApi } = await import('../ssr/fixtures.js')
const { takeSeed } = await import('../src/lib/guest/seed.js')

const json = (body, status = 200) => ({ status, ok: status < 300, headers: { get: () => null }, text: async () => JSON.stringify(body) })
const ORIGIN = 'https://nibras.example'
const TEMPLATE = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const ABS = /^https?:\/\//

/** An API whose transport answers from the captured files, by path. */
function liveApi() {
  const answers = {
    '/reels': F.reelsPage, [`/posts/${F.reel.id}`]: F.reel, [`/posts/${F.postText.id}`]: F.postText, [`/posts/${F.postImage.id}`]: F.postImage, [`/posts/${F.reel.id}/comments`]: F.comments,
    [`/users/${F.profile.username}`]: F.profile, [`/users/${F.profile.username}/posts`]: F.profilePosts, '/search/users': F.searchUsers, '/search/tags': F.searchTags, '/tags/trending': F.trending, '/tags/iran': F.tag,
  }
  const calls = []
  const transport = async (url) => { const path = new URL(url, 'http://x').pathname.replace('/api/v1/public', ''); calls.push(url); return path in answers ? json(answers[path]) : json({ status: 404, error: 'not_found' }, 404) }
  return { api: createPublicApi({ transport, guestId: () => null, language: () => 'en', seed: () => null }), calls }
}

test('the captured answers have the shapes the contract documents (guards the fixtures themselves)', () => {
  assert.equal(F.reel.media[0].kind, 'video')
  assert.ok(F.reel.media[0].thumbnailUrl && !('posterUrl' in F.reel.media[0]))
  assert.deepEqual(Object.keys(F.reel.tags[0]).sort(), ['displayName', 'tag'])
  assert.equal(typeof F.reel.indexable, 'boolean')
  assert.ok(!('next' in F.comments), 'null fields are omitted: the last page has no `next`')
  assert.ok(F.reelsPage.next)
})

test('a live reel becomes a viewer row: video, poster, duration, author, counts, tags, time', async () => {
  const { api } = liveApi()
  const r = await api.reel(F.reel.id)
  const v = r.media[0]
  assert.equal(v.type, 'VIDEO')
  assert.match(v.url, ABS); assert.match(v.url, /\/api\/v1\/media\/media\/.+\/original\.mp4$/)
  assert.match(v.poster, ABS); assert.match(v.poster, /\/poster\.jpg$/)
  assert.equal(r.durationMs, F.reel.media[0].durationMs)
  assert.equal(r._author.full, F.reel.author.displayName)
  assert.equal(r._author.handle, F.reel.author.username)
  assert.match(r._author.profileImage, ABS)
  assert.equal(r.likes, F.reel.likeCount); assert.equal(r.comments, F.reel.commentCount)
  assert.deepEqual(r.tags, F.reel.tags.map(t => t.tag))
  assert.deepEqual(r.tagItems, F.reel.tags)
  assert.equal(r.publishedAt, F.reel.publishedAt); assert.ok(r.time)
  assert.equal(r.liked, false); assert.equal(r.saved, false)
})

test('a live reels page: ten-style list keeps the cursor; the last answer of a list has next null', async () => {
  const { api } = liveApi()
  const page = await api.reels({ lang: 'en', limit: 10 })
  assert.equal(page.items.length, F.reelsPage.items.length)
  assert.equal(page.next, F.reelsPage.next)
  assert.ok(page.items.every(r => r.media[0].poster && r.media[0].url))
  const end = await api.comments(F.reel.id)
  assert.equal(end.next, null)
})

test('live posts: a text post, an image post (lower-case kind, relative url made absolute), a comment', async () => {
  const { api } = liveApi()
  const t = await api.post(F.postText.id)
  assert.equal(t.type, 'TEXT'); assert.equal(t.body, F.postText.caption); assert.equal(t.media.length, 0)
  const i = await api.post(F.postImage.id)
  assert.equal(i.type, 'IMAGE'); assert.equal(i.media[0].type, 'IMAGE'); assert.match(i.media[0].url, ABS)
  assert.equal(i.media[0].width, F.postImage.media[0].width)
  const c = (await api.comments(F.reel.id)).items[0]
  assert.equal(c.body, F.comments.items[0].body); assert.equal(c._author.handle, F.comments.items[0].author.username)
  assert.ok(c.time && c.createdAt)
})

test('a live profile: the nine fields reach the view; there are no links or contacts to show', async () => {
  const { api } = liveApi()
  const u = await api.user(F.profile.username)
  assert.equal(u.handle, F.profile.username); assert.equal(u.full, F.profile.displayName); assert.equal(u.displayName, F.profile.displayName)
  assert.equal(u.bio, F.profile.bio); assert.equal(u.followers, F.profile.followersCount); assert.equal(u.following, F.profile.followingCount); assert.equal(u.posts, F.profile.postsCount)
  assert.equal(u.verified, false); assert.match(u.profileImage, ABS)
  assert.deepEqual(u.links, []); assert.deepEqual(u.contacts, [])
  const posts = await api.userPosts(F.profile.username)
  assert.equal(posts.items.length, F.profilePosts.items.length)
})

test('people and tags: search users, search tags, trending tags, the tag page head', async () => {
  const { api } = liveApi()
  const people = await api.searchUsers('ma')
  assert.equal(people.items.length, F.searchUsers.items.length); assert.equal(people.next, null)
  assert.ok(people.items.every(p => p.handle && p.full && typeof p.followers === 'number'))
  const found = await api.searchTags('ir')
  assert.deepEqual(found.items, F.searchTags.items.map(t => ({ tag: t.tag, displayName: t.displayName, postCount: t.postCount })))
  const trend = await api.trendingTags({ limit: 3 })
  assert.deepEqual(trend.items.map(t => t.tag), F.trending.items.map(t => t.tag)); assert.equal(trend.next, null)
  assert.ok(trend.items.every(t => t.displayName && t.postCount > 0))
  const tag = await api.tagPage('iran')
  assert.equal(tag.tag, 'iran'); assert.equal(tag.displayName, F.tag.displayName); assert.equal(tag.postCount, F.tag.postCount); assert.equal(tag.items.length, F.tag.items.length)
  assert.equal(tag.next, F.tag.next)
})

test('a missing id is the one not-available state', async () => {
  const { api } = liveApi()
  await assert.rejects(() => api.post('00000000-0000-4000-8000-000000000000'), isNotAvailable)
})

test('renderer DTOs keep thumbnailUrl, durationMs, tag objects, kind; the old posterUrl name is still read; hlsUrl is carried', () => {
  const d = postDto(F.reel)
  assert.equal(d.media[0].kind, 'VIDEO'); assert.equal(d.media[0].thumbnailUrl, F.reel.media[0].thumbnailUrl); assert.equal(d.media[0].durationMs, F.reel.media[0].durationMs)
  assert.deepEqual(d.tags, F.reel.tags); assert.equal(d.publishedAt, F.reel.publishedAt); assert.equal(d.author.displayName, F.reel.author.displayName)
  assert.ok(!('indexable' in d), 'the seed never carries moderation-adjacent flags')
  assert.equal(mediaDto({ kind: 'video', url: '/v.mp4', posterUrl: '/p.jpg' }).thumbnailUrl, '/p.jpg')
  assert.equal(mediaDto({ kind: 'video', url: '/v.mp4', hlsUrl: '/v.m3u8' }).hlsUrl, '/v.m3u8')
  assert.equal(mediaDto({ kind: 'audio', url: '/a.mp3' }).kind, 'AUDIO')
  assert.deepEqual(postDto({ ...F.reel, tags: ['legacy', { tag: 'x' }, 7, null] }).tags, [{ tag: 'legacy', displayName: 'legacy' }, { tag: 'x', displayName: 'x' }])
  const pr = profileDto(F.profile)
  assert.equal(pr.bio, F.profile.bio); assert.equal(pr.avatarUrl, F.profile.avatarUrl); assert.equal(pr.postsCount, F.profile.postsCount)
  assert.deepEqual(tagHeadDto(F.tag, 'iran'), { tag: 'iran', displayName: 'Iran', postCount: F.tag.postCount })
})

test('relative /api/v1/media/... URLs become absolute against the public origin, for the poster, the video and the avatar', () => {
  const m = mediaOf(postDto(F.reel), ORIGIN)
  assert.equal(m.videoUrl, ORIGIN + F.reel.media[0].url)
  assert.equal(m.poster, ORIGIN + F.reel.media[0].thumbnailUrl)
  assert.equal(m.durationMs, 32133)
  const img = mediaOf(postDto(F.postImage), ORIGIN)
  assert.equal(img.poster, ORIGIN + F.postImage.media[0].url); assert.equal(img.images.length, 1)
})

function liveFetch(extra = {}) {
  return fakeApi({
    [`/posts/${F.reel.id}`]: F.reel, [`/posts/${F.reel.id}/comments?limit=20`]: F.comments,
    [`/posts/${F.postText.id}`]: F.postText, [`/posts/${F.postText.id}/comments?limit=20`]: { items: [] },
    [`/users/${F.profile.username}`]: F.profile, [`/users/${F.profile.username}/posts?limit=20`]: F.profilePosts,
    '/tags/iran?limit=20': F.tag, ...extra,
  })
}
const run = (path, api = liveFetch()) => handleRequest({ path, headers: { host: 'nibras.example' }, env: { PUBLIC_WEB_ORIGIN: ORIGIN }, fetchImpl: api.fetchImpl, loadTemplate: async () => TEMPLATE })
const lds = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]))

test('server render of a live reel: VideoObject with absolute poster/content urls, duration and date; og:image is the poster; tags link', async () => {
  const out = await run(`/reels/${F.reel.id}`)
  assert.equal(out.status, 200); assert.ok(!out.headers['X-Robots-Tag'])
  const [video] = lds(out.body)
  assert.equal(video['@type'], 'VideoObject')
  assert.deepEqual(video.thumbnailUrl, [ORIGIN + F.reel.media[0].thumbnailUrl])
  assert.equal(video.contentUrl, ORIGIN + F.reel.media[0].url)
  assert.equal(video.duration, 'PT32S'); assert.equal(video.uploadDate, F.reel.publishedAt)
  assert.equal(video.author.name, F.reel.author.displayName)
  assert.match(out.body, new RegExp(`og:image" content="${(ORIGIN + F.reel.media[0].thumbnailUrl).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}"`))
  assert.match(out.body, /href="\/tags\/iran"[^>]*>#Iran</)
  assert.match(out.body, /poster="https:\/\/nibras\.example\/api\/v1\/media/)
})

test('indexable:false on a live post means noindex and no JSON-LD; a text post gets SocialMediaPosting', async () => {
  const hidden = await run(`/reels/${F.reel.id}`, liveFetch({ [`/posts/${F.reel.id}`]: { ...F.reel, indexable: false } }))
  assert.match(hidden.body, /<meta name="robots" content="noindex">/); assert.equal(lds(hidden.body).length, 0); assert.equal(hidden.headers['X-Robots-Tag'], 'noindex')
  const text = await run(`/p/${F.postText.id}`)
  const [ld] = lds(text.body)
  assert.equal(ld['@type'], 'SocialMediaPosting'); assert.equal(ld.datePublished, F.postText.publishedAt)
})

test('server render of a live profile and a live tag; the seed mirrors what the client reads', async () => {
  const p = await run(`/u/${F.profile.username}`)
  const [person] = lds(p.body)
  assert.equal(person['@type'], 'ProfilePage'); assert.equal(person.mainEntity.image, ORIGIN + F.profile.avatarUrl); assert.equal(person.mainEntity.name, F.profile.displayName)
  assert.match(p.body, /5 posts · 27 followers · 29 following/)
  const t = await run('/tags/iran')
  assert.match(t.body, /<title>#Iran \| Nibras<\/title>/); assert.match(t.body, /<h1 dir="auto">#Iran<\/h1>/); assert.match(t.body, /3 posts/)
  const seed = JSON.parse(/window\.__GUEST_SEED__=([\s\S]*?)<\/script>/.exec(t.body)[1])
  const hit = takeSeed(seed, '/tags/iran', { pathname: '/tags/iran', query: { limit: 20 }, now: Date.now() })
  assert.equal(hit.displayName, 'Iran'); assert.equal(hit.postCount, F.tag.postCount); assert.equal(hit.items[0].media[0].thumbnailUrl, F.tag.items[0].media[0].thumbnailUrl)
  const ssrReel = JSON.parse(/window\.__GUEST_SEED__=([\s\S]*?)<\/script>/.exec((await run(`/reels/${F.reel.id}`)).body)[1])
  const dto = takeSeed(ssrReel, `/posts/${F.reel.id}`, { pathname: `/reels/${F.reel.id}`, now: Date.now() })
  const { api } = createApiFromSeed(dto)
  const row = await api.reel(F.reel.id)
  assert.match(row.media[0].poster, ABS); assert.equal(row.durationMs, 32133); assert.deepEqual(row.tagItems, F.reel.tags)
})
function createApiFromSeed(dto) { return { api: createPublicApi({ transport: async () => json({}), guestId: () => null, seed: () => dto }) } }
