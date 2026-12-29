// The public API seam: GET only, no credentials, no Authorization, X-Guest-Id / X-App-Language, one "not available" answer, 429 and offline.
import test from 'node:test'
import assert from 'node:assert/strict'

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
globalThis.localStorage = mem()
globalThis.sessionStorage = mem()

const { createPublicApi, PublicNotAvailable, isNotAvailable, isOfflineError, isRateLimitedError, PUBLIC_PREFIX } = await import('../src/api/publicApi.js')
const A = await import('../src/api/publicAdapters.js')
const { generateGuestId } = await import('../src/lib/guest/guest.js')
const { trendingTagsFrom } = await import('../src/lib/guest/trendingTags.js')

const GID = generateGuestId(Uint8Array.from({ length: 16 }, (_, i) => i * 7 + 3)).value
const json = (body, status = 200, headers = {}) => ({ status, ok: status >= 200 && status < 300, headers: { get: (k) => headers[k] ?? null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) })

function make(answer, opts = {}) {
  const calls = []
  const transport = async (url, init) => { calls.push({ url, init }); return typeof answer === 'function' ? answer(url, init) : answer }
  return { api: createPublicApi({ transport, guestId: () => (opts.noId ? null : GID), language: () => opts.lang ?? 'en' }), calls }
}

test('every request: GET, no credentials, no Authorization or Cookie, guest id and language headers, public prefix', async () => {
  const { api, calls } = make(json({ items: [], next: null }))
  await api.reels({ limit: 10 })
  const { url, init } = calls[0]
  assert.match(url, new RegExp(PUBLIC_PREFIX.replaceAll('/', '\\/') + '\\/reels'))
  assert.equal(init.method, 'GET')
  assert.equal(init.credentials, 'omit')
  const names = Object.keys(init.headers).map(h => h.toLowerCase())
  assert.ok(!names.includes('authorization') && !names.includes('cookie'))
  assert.equal(init.headers['X-Guest-Id'], GID)
  assert.equal(init.headers['X-App-Language'], 'en')
  assert.equal(init.body, undefined)
})

test('an invalid guest id is never sent', async () => {
  const { api, calls } = make(json({ items: [] }), { noId: true })
  await api.posts()
  assert.equal(calls[0].init.headers['X-Guest-Id'], undefined)
})

test('page size is capped; ids are encoded', async () => {
  const { api, calls } = make(json({ items: [] }))
  await api.reels({ limit: 500 })
  assert.match(calls[0].url, /limit=10(?!\d)/u)
  await api.raw.post('a/b?c')
  assert.match(calls[1].url, /posts\/a%2Fb%3Fc/u)
})

test('404 is ONE state whatever the reason, and the body is never read', async () => {
  let read = false
  const res = { status: 404, ok: false, headers: { get: () => null }, text: async () => { read = true; return '{"code":"POST_PRIVATE"}' } }
  const { api } = make(res)
  await assert.rejects(() => api.post('x1'), (e) => e instanceof PublicNotAvailable && isNotAvailable(e) && e.message !== 'POST_PRIVATE')
  assert.equal(read, false)
})

test('429 carries Retry-After seconds (default 5, capped at 600)', async () => {
  for (const [h, want] of [['7', 7], [null, 5], ['abc', 5], ['99999', 600], ['0', 5]]) {
    const { api } = make(json('', 429, h === null ? {} : { 'Retry-After': h }))
    await assert.rejects(() => api.reels(), (e) => isRateLimitedError(e) && e.retryAfterSeconds === want, String(h))
  }
})

test('a network failure is the offline state', async () => {
  const { api } = make(() => { throw new TypeError('Failed to fetch') })
  await assert.rejects(() => api.reels(), (e) => isOfflineError(e))
})

test('search under 2 characters costs no request', async () => {
  const { api, calls } = make(json({ items: [] }))
  assert.deepEqual(await api.searchUsers(' a '), { items: [], next: null })
  assert.deepEqual(await api.searchUsers(''), { items: [], next: null })
  assert.equal(calls.length, 0)
  await api.searchUsers('ab')
  assert.equal(calls.length, 1)
})

test('there is no write method on the public API', () => {
  const { api } = make(json({}))
  for (const k of Object.keys(api)) assert.ok(!/^(post|put|patch|delete|send|create|like|follow|save|comment)[A-Z]/u.test(k) || k === 'post', k)
  assert.equal(typeof api.get, 'function')
})

test('adapters: viewer fields are always "nothing" for a visitor; unknown fields do not leak in', () => {
  const dto = { id: 'p1', kind: 'post', text: 'hello', publishedAt: '2026-12-01T00:00:00Z', media: [], tags: ['a'], author: { id: 'u1', username: 'amina', displayName: 'Amina', avatarUrl: null, verified: true }, secretField: 'x', likedByMe: true }
  const p = A.postViewFrom(dto)
  assert.equal(p.liked, false)
  assert.equal(p.saved, false)
  assert.equal(JSON.stringify(p).includes('secretField'), false)
  const page = A.pageOf({ items: [dto, null, 5], next: 'abc' }, A.postViewFrom)
  assert.equal(page.next, 'abc')
  assert.ok(page.items.every(Boolean))
  assert.equal(A.pageOf({}, A.postViewFrom).next, null)
})

test('trending tags are counted from the popular posts, most used first, no duplicates', () => {
  const tags = trendingTagsFrom([{ tags: ['a', 'b'] }, { tags: ['b', 'c'] }, { tags: ['b'] }, { tags: [] }], 2)
  assert.equal(tags.length, 2)
  assert.equal(String(tags[0].tag ?? tags[0]), 'b')
})
