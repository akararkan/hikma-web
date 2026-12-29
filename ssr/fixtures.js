/* Fixture public DTOs and a fake fetch for the renderer's tests and for scripts/ssr-smoke.mjs. Shapes follow the LIVE API (nibras-backend docs/guest/API.md, checked with scripts/guest-contract-check.mjs): lower-case media kind,
   `thumbnailUrl` for the poster, tags as { tag, displayName }, `indexable`. Real captured answers live in tests/fixtures/guest-live/.
   Not shipped to the browser. The fake records every call so a test can prove what was (and was not) sent. */

export const REEL_ID = '0b7a3a34-1d3f-4c79-8a55-3c1f3e5a9b01'
export const POST_ID = '5d2a6f0e-77c1-4e1b-9d3b-0a3c5a6f2e11'
export const HIDDEN_ID = '9a9a9a9a-0000-4000-8000-000000000000'

export const author = { id: 'u-1', username: 'ali.hasan', displayName: 'Ali Hasan', avatarUrl: '/api/v1/media/avatars/ali.jpg', verified: true }

export const reel = {
  id: REEL_ID, kind: 'reel', caption: 'Morning dhikr "after fajr"\nSecond line', language: 'en', likeCount: 41, commentCount: 2, publishedAt: '2026-12-20T08:30:00Z', indexable: true,
  media: [{ position: 0, kind: 'video', url: '/api/v1/media/videos/r1/main.mp4', thumbnailUrl: '/api/v1/media/videos/r1/poster.jpg', width: 1080, height: 1920, durationMs: 62000 }],
  tags: [{ tag: 'dhikr', displayName: 'Dhikr' }, { tag: 'fajr', displayName: 'Fajr' }], author,
  /* fields an upstream bug might leak: must never reach the page or the seed */
  likedByMe: true, savedByMe: false, email: 'leak@example.com', moderationStatus: 'CLEAN',
}

export const post = {
  id: POST_ID, kind: 'post', caption: 'A photo post <script>alert(1)</script> with "quotes" & ampersands', language: 'en', likeCount: 3, commentCount: 0, publishedAt: '2026-12-21T10:00:00Z', indexable: true,
  media: [{ position: 0, kind: 'image', url: 'https://cdn.example.org/p/1.jpg', width: 800, height: 600 }], tags: [], author,
}

export const profile = { id: 'u-1', username: 'ali.hasan', displayName: 'Ali Hasan', avatarUrl: '/api/v1/media/avatars/ali.jpg', bio: 'Student of knowledge.\nBaghdad', verified: true, followersCount: 120, followingCount: 8, postsCount: 2, indexable: true, email: 'leak@example.com', phone: '+9647000000' }

export const comments = { items: [
  { id: 'c1', body: 'Jazakum Allah khayran <img src=x onerror=alert(1)>', createdAt: '2026-12-20T09:00:00Z', author: { id: 'u-2', username: 'sara', displayName: 'Sara', avatarUrl: null, verified: false } },
  { id: 'c2', body: 'Beautiful', createdAt: '2026-12-20T09:05:00Z', author: { id: 'u-3', username: 'omar', displayName: 'Omar', avatarUrl: null, verified: false } },
], next: null }

const json = (body, status = 200) => ({ status, ok: status < 300, headers: { get: () => null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) })

/** A fake fetch that answers the public API. `overrides` maps a path (after /api/v1/public or /api/v1/app) to a body or { status }. */
export function fakeApi(overrides = {}) {
  const calls = []
  const answers = {
    [`/posts/${REEL_ID}`]: reel, [`/posts/${REEL_ID}/comments?limit=20`]: comments,
    [`/posts/${POST_ID}`]: post, [`/posts/${POST_ID}/comments?limit=20`]: { items: [], next: null },
    '/users/ali.hasan': profile, '/users/ali.hasan/posts?limit=20': { items: [{ ...reel, indexable: undefined }, { ...post, indexable: undefined }], next: 'abc' },
    '/tags/dhikr?limit=20': { items: [{ ...reel, indexable: undefined }], next: null },
    '/policies/terms': { key: 'terms', title: 'Terms of use', body: 'First paragraph.\n\nSecond paragraph <b>bold</b>.' },
    ...overrides,
  }
  async function fetchImpl(url, init) {
    calls.push({ url: String(url), init })
    const m = /\/api\/v1\/(?:public|app)(\/.*)$/.exec(String(url))
    const a = m ? answers[m[1]] : undefined
    if (a === undefined) return json('', 404)
    if (a && typeof a === 'object' && Object.keys(a).length === 1 && 'status' in a) return json('', a.status)
    return json(a)
  }
  return { fetchImpl, calls }
}
