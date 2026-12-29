// Copy for steps 7-11: every code has a sentence, every topic id has a label, the 24 topics are the brief's and nothing sensitive,
// no raw key or placeholder reaches the screen, English only.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ONBOARD_CODES, ONBOARD_STRINGS, TOPIC_IDS, onboardKeysOf, onboardText, onboardErrorText, removedText, topicLabel } from '../src/lib/onboardStrings.js'
import { SIGNUP_STRINGS } from '../src/lib/signupStrings.js'

const EN = ONBOARD_STRINGS.en
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const walk = (dir, out = []) => { for (const f of readdirSync(dir)) { const p = join(dir, f); statSync(p).isDirectory() ? walk(p, out) : out.push(p) } return out }

test('every error code of every group has a friendly sentence that is not its key', () => {
  const keys = onboardKeysOf()
  assert.ok(keys.length >= 20)
  for (const k of keys) {
    const s = onboardText(k)
    assert.ok(s.length > 8, `${k} has no sentence`)
    assert.notEqual(s, k)
    assert.doesNotMatch(s, /INTERESTS_|CONTACTS_|ONBOARDING_|^[a-z]+\.[a-z_]+$/u, `${k} reads like a code`)
  }
})

test('the interest codes are exactly the codes validateInterests can return', async () => {
  const core = await import('../src/lib/signup/index.js')
  const seen = new Set()
  const cat = new Set(['a', 'b', 'c', 'd'])
  for (const [s, l] of [[['x', 'a', 'b'], []], [['a', 'b', 'c'], ['a']], [['a'], []], [Array.from({ length: 11 }, (_, i) => `t${i}`), []], [['a', 'b', 'c'], Array.from({ length: 11 }, (_, i) => `u${i}`)]]) {
    const big = new Set([...cat, ...s, ...l])
    const r = core.validateInterests(s, l, s[0] === 'x' ? cat : big)
    if (!r.ok) seen.add(r.code)
  }
  for (const c of seen) assert.ok(ONBOARD_CODES.interests.includes(c), c)
  assert.deepEqual([...ONBOARD_CODES.interests].sort(), ['conflict', 'too_few', 'too_many', 'too_many_less', 'unknown_topic'])
})

test('the 24 starter topics are the brief\'s, each with a label, and none is a sensitive category', () => {
  const brief = ['music', 'movies_series', 'comedy', 'gaming', 'anime_comics', 'football', 'sports_other', 'fitness', 'technology', 'science', 'education', 'books_poetry', 'history', 'business_money', 'art_design', 'photography', 'fashion_beauty', 'diy_crafts', 'food_cooking', 'travel', 'nature_outdoors', 'pets_animals', 'cars', 'home_garden']
  assert.deepEqual(TOPIC_IDS, brief)
  assert.equal(new Set(TOPIC_IDS).size, 24)
  assert.equal(Object.keys(EN).filter(k => k.startsWith('topic.')).length, 24, 'no label without an id')
  for (const id of TOPIC_IDS) {
    const label = topicLabel(id)
    assert.ok(label.length >= 3, id)
    assert.doesNotMatch(`${id} ${label}`, /relig|politic|health|orient|ethnic|islam|christ|party|lgbt|gay|trans|race|sex|disease|illness|medic/iu, id)
  }
  assert.equal(topicLabel('not_a_topic'), '', 'an unknown id has no label (and is not shown)')
})

test('texts take only counts, a wait or a topic name; placeholders are filled; an unknown key is empty (never the key)', () => {
  assert.equal(onboardText('intCountFew', { n: 1, more: 2 }), '1 picked. Pick 2 more to continue.')
  assert.equal(onboardText('intCountOk', { n: 5, max: 10 }), '5 picked. You can pick up to 10.')
  assert.equal(onboardText('nope'), '')
  assert.equal(onboardText('intTitle', undefined, 'ar'), 'What do you want to see?', 'English is the fallback')
  for (const [k, v] of Object.entries(EN)) {
    for (const m of v.matchAll(/\{(\w+)\}/gu)) assert.ok(['n', 'more', 'max', 'topic', 'when'].includes(m[1]), `${k}: {${m[1]}}`)
  }
})

test('shared chrome falls back to the sign-up strings', () => {
  assert.equal(onboardText('continue'), SIGNUP_STRINGS.en.continue)
  assert.equal(onboardText('tryAgain'), SIGNUP_STRINGS.en.tryAgain)
  assert.equal(onboardText('retryIn', { when: '5 minutes' }), 'Try again in 5 minutes.')
})

test('"n numbers removed" reads right for 0, 1 and many', () => {
  assert.equal(removedText(0), '0 numbers removed')
  assert.equal(removedText(1), '1 number removed')
  assert.equal(removedText(12), '12 numbers removed')
  assert.equal(removedText(undefined), '0 numbers removed')
  assert.equal(removedText(-3), '0 numbers removed')
})

test('the notifications copy promises nothing the page does not do', () => {
  assert.match(EN.notLede, /only ask your browser after you press/iu)
  assert.match(EN.notDenied, /will not ask again/iu)
  assert.equal(onboardErrorText({ key: 'api.RATE_LIMITED', retryAfterMs: 45 * 60_000 }), 'Too many tries. Please wait a little and try again. Try again in 45 minutes.')
  assert.equal(onboardErrorText({ key: 'api.CONTACTS_BUDGET' }), 'You have used today’s lookups. Please try again tomorrow.')
})

test('the contacts copy says plainly what is stored, and the web page never says it uploads an address book', () => {
  assert.match(EN.conPoint3, /mobile app/iu)
  assert.match(EN.conPoint3, /HMAC/u)
  assert.match(EN.conPoint2, /never read or uploaded/iu)
  assert.match(EN.conLookupHint, /20 a day/u)
  assert.match(EN.folLede, /Follow 5 to feel the feed, but nothing forces it/u)
  assert.doesNotMatch(Object.values(EN).join(' '), /follow all/iu)
})

test('English only: no other language table exists yet', () => {
  assert.deepEqual(Object.keys(ONBOARD_STRINGS), ['en'])
})

test('no page of steps 7-11 hard-codes a sentence in JSX: text comes from t()', () => {
  const files = ['InterestsPage', 'PhotoPage', 'ContactsPage', 'FollowPage', 'NotifyPage'].map(n => join(ROOT, `src/pages/signup/${n}.jsx`))
    .concat(walk(join(ROOT, 'src/components/nibras/onboarding')).filter(f => f.endsWith('.jsx')))
  for (const f of files) {
    const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//gu, '')
    const bad = [...src.matchAll(/>\s*([A-Z][a-z]+(?: [a-z]+){1,})\s*</gu)].map(m => m[1])
    assert.deepEqual(bad, [], f.slice(ROOT.length + 1))
  }
})
