// RBAC on the client (backend docs/security/RBAC.md): two roles only (USER | ADMIN), everyone publishes everything,
// content EDIT is owner-only — even for ADMIN. Run with `node --test tests/`.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeRole, holdsRole, isVerifiedFlag, canEditContent, canModerateContent, ROLES } from '../src/lib/roles.js'

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src')

test('normalizeRole: only the literal ADMIN is elevated; every legacy or unknown value is USER', () => {
  assert.equal(normalizeRole('ADMIN'), ROLES.ADMIN)
  assert.equal(normalizeRole(' admin '), ROLES.ADMIN)
  for (const legacy of ['USER', 'SCHOLAR', 'RESEARCHER', 'MODERATOR', 'SUPPORT', 'ANALYST', 'SUPER_ADMIN', 'ROLE_ADMIN', '', null, undefined, 42, {}]) {
    assert.equal(normalizeRole(legacy), ROLES.USER, `legacy value ${String(legacy)} must read as USER`)
  }
})

test('holdsRole fails closed: a gate naming an unknown role matches nobody', () => {
  const user = { role: 'SCHOLAR' }          // legacy role string from an old server → USER
  const admin = { role: 'ADMIN' }
  assert.equal(holdsRole(user, 'USER'), true)
  assert.equal(holdsRole(user, 'ADMIN'), false)
  assert.equal(holdsRole(admin, 'ADMIN'), true)
  assert.equal(holdsRole(admin, ['ADMIN', 'USER']), true)
  // old gates that named removed roles can never be satisfied by a plain user
  assert.equal(holdsRole(user, 'SCHOLAR', 'RESEARCHER', 'MODERATOR', 'SUPER_ADMIN'), false)
  assert.equal(holdsRole({ role: 'MODERATOR' }, 'MODERATOR'), false)
  assert.equal(holdsRole(null, 'ADMIN'), false)
})

test('isVerifiedFlag follows the server flag or badges — never a role', () => {
  assert.equal(isVerifiedFlag({ verified: true }), true)
  assert.equal(isVerifiedFlag({ verified: false, badges: [{ type: 'X' }] }), false)   // an explicit flag wins
  assert.equal(isVerifiedFlag({ badges: [{ type: 'X' }] }), true)
  assert.equal(isVerifiedFlag({ role: 'SCHOLAR' }), false)
  assert.equal(isVerifiedFlag({ role: 'RESEARCHER' }), false)
  assert.equal(isVerifiedFlag(null), false)
})

test('canEditContent: owner only — ADMIN cannot edit somebody else\'s publication', () => {
  const admin = { id: 'a1', role: 'ADMIN' }
  const author = { id: 'u7', role: 'USER' }
  const post = { id: 'p1', author: 'u7' }
  assert.equal(canEditContent(author, post), true)
  assert.equal(canEditContent(admin, post), false)
  assert.equal(canEditContent({ id: 'u8', role: 'USER' }, post), false)
  assert.equal(canEditContent(admin, { author: 'a1' }), true)            // an admin editing their OWN post is fine
  assert.equal(canEditContent(null, post), false)
  assert.equal(canEditContent(author, null), false)
})

test('canEditContent: the server canEdit flag is the authority when present', () => {
  const admin = { id: 'a1', role: 'ADMIN' }
  const author = { id: 'u7' }
  assert.equal(canEditContent(admin, { author: 'u7', canEdit: true }), true)      // server says yes
  assert.equal(canEditContent(author, { author: 'u7', canEdit: false }), false)   // server says no (e.g. locked)
  assert.equal(canEditContent(author, { authorId: 'u7' }), true)                  // alternate author spellings
  assert.equal(canEditContent(author, { author: { id: 'u7' } }), true)
  assert.equal(canEditContent(author, { userId: 'u7' }), true)
})

test('canModerateContent: ADMIN only', () => {
  assert.equal(canModerateContent({ role: 'ADMIN' }), true)
  assert.equal(canModerateContent({ role: 'MODERATOR' }), false)
  assert.equal(canModerateContent({ role: 'USER' }), false)
  assert.equal(canModerateContent(null), false)
})

/* ---- account-type UI must stay gone ------------------------------------------------------------------------ */
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) { if (e.name !== 'mock') walk(p, out) }          // mock/ is demo data, not UI
    else if (/\.(jsx?|css)$/.test(e.name)) out.push(p)
  }
  return out
}
const files = walk(SRC)
const read = (f) => fs.readFileSync(f, 'utf8')

test('no source file gates on a removed role or prints an account type', () => {
  const banned = [
    [/['"]SCHOLAR['"]/, "role literal 'SCHOLAR'"],
    [/['"]RESEARCHER['"]/, "role literal 'RESEARCHER'"],
    [/['"]MODERATOR['"]/, "role literal 'MODERATOR'"],
    [/['"]ANALYST['"]/, "role literal 'ANALYST'"],
    [/SUPER_ADMIN/, 'SUPER_ADMIN'],
    [/<Verify\s+scholar/, '<Verify scholar>'],
    [/scholarsOnly|isScholarAuthor|loadScholars/, 'the Scholars filter/tab code'],
    [/eligibleContributor/, 'the eligibleContributor role filter'],
    [/'Scholar \/ Researcher|Scholar or Researcher role|Researchers &amp; scholars only/, 'role copy'],
  ]
  const hits = []
  for (const f of files) {
    if (!/\.jsx?$/.test(f) || f.endsWith('roles.js')) continue
    const s = read(f)
    for (const [re, name] of banned) if (re.test(s)) hits.push(`${path.relative(SRC, f)}: ${name}`)
  }
  assert.deepEqual(hits, [])
})

test('the feed no longer has a Scholars tab', () => {
  const feed = read(path.join(SRC, 'pages', 'FeedPage.jsx'))
  assert.doesNotMatch(feed, /\['SCHOLARS'/)
})
