/* Design tokens (web-port brief §3, acceptance 4 + 5): the generated CSS is current, the snapshot matches the mobile
   theme, nothing is yellow, and the hand-written legacy variables agree with the tokens.  node --test tests/ */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tokens, toCss, mobileSnapshot } from '../tokens/index.mjs'
import { isYellowish, assertNoYellow, hexToHsl, parseColor, colorLiterals } from '../tokens/yellow.mjs'
import { readMobileTheme, mobileRoot } from '../tokens/read-mobile-theme.mjs'
import { rootDeclarations, resolveVar } from '../tokens/legacy-vars.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const walk = (d) => (existsSync(join(ROOT, d)) ? readdirSync(join(ROOT, d), { withFileTypes: true }) : [])
  .flatMap(e => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))

/* ---------------- the yellow guard itself ---------------- */

test('yellow guard: flags yellows, passes the brand palette', () => {
  for (const y of ['#ffd166', '#FBBC05', '#fff59d', '#f5c518', '#e6b800', 'rgb(255, 221, 0)', 'rgba(255,235,150,.6)']) assert.equal(isYellowish(y), true, y)
  for (const ok of ['#002147', '#1F4E7E', '#B9D6F2', '#49B6FF', '#426A5A', '#3D4F7A', '#9C3A33', '#B3453E', '#FFFFFF', '#F2F0F0', '#D9D8D6', '#1C2330', '#000', 'rgba(0,33,71,0.14)']) {
    assert.equal(isYellowish(ok), false, ok)
  }
  assert.equal(isYellowish('rgba(255, 221, 0, 0)'), false, 'a fully transparent colour paints nothing')
  assert.throws(() => assertNoYellow({ ok: '#002147', bad: '#ffd166' }, 'sample'), /Yellow is not allowed \(sample\): bad=#ffd166/)
  assert.throws(() => hexToHsl('rgb(1,2,3)'), /#rgb or #rrggbb/)
  assert.deepEqual(parseColor('#0f08'), { r: 0, g: 1, b: 0, a: 136 / 255 })
  const { h } = hexToHsl('#002147'); assert.ok(h > 200 && h < 220, 'Oxford Blue is a blue')
})

test('tokens: no yellow in either scheme', () => {
  assertNoYellow(tokens.color.light, 'light')
  assertNoYellow(tokens.color.dark, 'dark')
  assert.equal(tokens.color.light.accent, '#002147', 'the brand colour is Oxford Blue')
})

test('tokens: both schemes answer the same roles', () => {
  assert.deepEqual(Object.keys(tokens.color.dark).sort(), Object.keys(tokens.color.light).sort())
})

/* ---------------- generated output is current ---------------- */

test('src/styles/tokens.css is exactly what the generator writes (run npm run tokens:build)', () => {
  assert.equal(read('src/styles/tokens.css'), toCss(tokens))
})

test('tokens.css is the first stylesheet the app loads', () => {
  assert.match(read('src/main.jsx'), /^import\s+'\.\/styles\/globals\.css'/m, 'main.jsx loads the one entry sheet')
  const first = read('src/styles/legacy.css').match(/^@import\s+"\.\/([^"]+\.css)";/m)
  assert.equal(first && first[1], 'tokens.css')
})

test('snapshot matches the mobile theme (run npm run tokens:sync)', (t) => {
  const live = readMobileTheme()
  if (!live) { t.skip(`mobile theme not available at ${mobileRoot()} — parity cannot be checked on this machine`); return }
  assert.deepEqual(mobileSnapshot, live)
})

/* ---------------- the legacy web variables agree with the tokens ---------------- */

/* styles/warm/theme.css predates the tokens file and is still what the existing rules read. Until those rules are
   migrated, this pins every legacy colour variable that has a mobile role to that role's value. */
const LEGACY = {
  light: {
    '--ox-blue': 'accent', '--ox-blue-deep': 'accentPressed', '--ox-blue-link': 'link', '--ox-blue-mid': 'scholarText',
    '--ox-sky': 'sky', '--ox-wash': 'accentSoft', '--ox-sky-wash': 'scholarSoft', '--ox-white': 'bg', '--ox-off-white': 'bgSunken',
    '--ox-stone': 'border', '--ox-stone-soft': 'borderFaint', '--ox-stone-strong': 'borderStrong',
    '--ox-green': 'success', '--ox-green-wash': 'successSoft', '--ox-amber': 'warning', '--ox-amber-wash': 'warningSoft',
    '--ox-red': 'danger', '--ox-red-wash': 'dangerSoft', '--ox-cerulean': 'cta', '--ox-cerulean-deep': 'ctaPressed', '--ox-steel': 'storyRing',
    '--ink': 'text', '--ink-soft': 'textSecondary', '--muted-ink': 'textMuted', '--paper': 'bg', '--paper-2': 'surfaceSunken',
    '--card': 'surface', '--card-2': 'bgSunken', '--line': 'border', '--line-soft': 'borderFaint',
    '--blue': 'link', '--rubric': 'accent', '--navy': 'accent', '--like': 'like', '--good': 'success', '--warn': 'warning', '--danger': 'danger',
  },
  dark: {
    '--ink': 'text', '--ink-soft': 'textSecondary', '--muted-ink': 'textMuted', '--paper': 'bg', '--paper-2': 'surfaceSunken',
    '--card': 'surface', '--card-2': 'surfaceRaised', '--line': 'border', '--line-soft': 'borderFaint', '--wash': 'accentSoft',
    '--blue': 'link', '--rubric': 'scholar', '--good': 'success', '--good-wash': 'successSoft', '--warn': 'warning', '--warn-wash': 'warningSoft',
    '--danger': 'danger', '--emerald': 'accent', '--emerald-deep': 'accentPressed', '--like': 'like', '--ox-cerulean': 'cta', '--ox-sky': 'sky',
  },
}

/* Differences that exist today and are the OWNER's call, not a bug to fix silently. An entry here keeps the check
   green; the check fails again the day the two values agree (delete the entry) or a new difference appears.
   · dark --like: the web lightens the liked-heart to #d98078 on dark surfaces (5.9:1 on the dark card, and the like
     COUNT is set in this colour); the mobile theme keeps #B3453E in both schemes (2.9:1 on the same surface). */
const KNOWN_DRIFT = { 'dark --like': { web: '#d98078', mobile: '#b3453e' } }

const norm = (v) => (v == null ? null : String(v).toLowerCase().replace(/\s+/g, '').replace(/(^|[^\d])\.(\d)/g, '$10.$2'))

test('legacy colour variables equal the mobile roles they stand for', () => {
  const decls = rootDeclarations()
  const drift = []
  const seen = new Set()
  for (const scheme of ['light', 'dark']) for (const [name, role] of Object.entries(LEGACY[scheme])) {
    const web = norm(resolveVar(name, scheme, decls)), mobile = norm(tokens.color[scheme][role])
    assert.ok(mobile, `no mobile role "${role}"`)
    const key = `${scheme} ${name}`
    if (web === mobile) continue
    const known = KNOWN_DRIFT[key]
    if (known && norm(known.web) === web && norm(known.mobile) === mobile) { seen.add(key); continue }
    drift.push(`${key}: web ${web} ≠ mobile ${role} ${mobile}`)
  }
  assert.deepEqual(drift, [], 'web and mobile disagree')
  assert.deepEqual(Object.keys(KNOWN_DRIFT).filter(k => !seen.has(k)), [], 'a KNOWN_DRIFT entry no longer applies — delete it')
})

test('legacy radii and shadows equal the tokens', () => {
  const decls = rootDeclarations()
  for (const [name, key] of Object.entries({ '--r-xs': 'xs', '--r-sm': 'sm', '--r': 'card', '--r-lg': 'lg', '--r-xl': 'xl' })) {
    assert.equal(resolveVar(name, 'light', decls), tokens.radius[key] + 'px', name)
  }
  for (const [name, key] of Object.entries({ '--shadow-sm': 'sm', '--shadow': 'md', '--shadow-lg': 'lg' })) {
    assert.equal(norm(resolveVar(name, 'light', decls)), norm(tokens.elevation[key]), name + ' light')
    assert.equal(norm(resolveVar(name, 'dark', decls)), norm(tokens.elevationDark[key]), name + ' dark')
  }
})

/* ---------------- no yellow anywhere in what ships ---------------- */

/* The yellows that exist in the code today. Each one is either someone else's trademark or a colour an AUTHOR chose
   for their own content — changing those re-colours what people already published, so it is an owner decision
   (docs/WEB_DESIGN_PORT.md). The guard's job is to stop any NEW yellow: anything not listed here fails. */
const YELLOW_ALLOWED = [
  { file: 'src/components/ui.jsx', value: '#fbbc05', why: 'the Google "G" mark — Google requires its own four colours' },
  { file: 'src/components/RichTextEditor.jsx', value: '#fff59d', why: 'rich-text highlighter swatch (author-chosen content colour)' },
  { file: 'src/styles/styles-richtext.css', value: '#fff59d', why: 'rich-text highlight as authored (.prose mark / .hl-yellow) and its toolbar swatch' },
  { file: 'src/styles/styles-richtext.css', value: 'rgba(255,235,150,.6)', why: 'the highlighter toolbar icon' },
  { file: 'src/lib/reelOverlay.js', value: '#ffd166', why: 'one of the eight text colours an author can pick for a reel overlay' },
  { file: 'src/mock/data.json', value: 'rgb(232,222,200)', why: 'development mock picture (never shipped to users)' },
  { file: 'src/mock/data.json', value: 'rgb(238,230,212)', why: 'development mock picture (never shipped to users)' },
  { file: 'src/mock/data.json', value: 'rgb(242,236,222)', why: 'development mock picture (never shipped to users)' },
]

test('no yellow colour literal in src/, public/ or index.html (beyond the listed exceptions)', () => {
  const files = [...walk('src').filter(f => /\.(css|jsx?|json|svg)$/.test(f)), 'index.html', ...walk('public').filter(f => /\.(svg|html|json|webmanifest)$/.test(f))]
  const allowed = (file, value) => YELLOW_ALLOWED.some(a => a.file === file && norm(a.value) === norm(value))
  const found = [], used = new Set()
  for (const f of files) for (const c of colorLiterals(read(f))) {
    if (!isYellowish(c.value)) continue
    if (allowed(f, c.value)) { used.add(f + ' ' + norm(c.value)); continue }
    found.push(`${f}:${c.line} ${c.value}`)
  }
  assert.deepEqual(found, [], 'yellow is not a Nibras colour')
  assert.deepEqual(YELLOW_ALLOWED.filter(a => !used.has(a.file + ' ' + norm(a.value))).map(a => `${a.file} ${a.value}`), [], 'an exception no longer applies — delete it')
})
