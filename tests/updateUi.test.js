// The screens of the web update prompt: words, shadcn parts, a dialog nobody can dismiss, square/6px radius, brand navy, no yellow,
// no telemetry, the mount point and the busy wiring. (Source level: the repo has no DOM test setup; the real browser run is in
// docs/update/WEB.md.)
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { UPDATE_STRINGS, updateText, updateKeysOf } from '../src/lib/updateStrings.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const walk = (d) => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))
const MINE = [...walk('src/lib/update').filter(f => f.endsWith('.js') && !f.endsWith('update.js')), ...walk('src/components/update'), 'src/lib/updateStrings.js']
const code = (f) => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

test('strings: the brief\'s five keys, exact words, English only, none empty', () => {
  assert.deepEqual(Object.keys(UPDATE_STRINGS), ['en'])
  assert.deepEqual(updateKeysOf().sort(), ['update.later', 'update.webForce', 'update.webRefresh', 'update.webSaved', 'update.webToast'])
  assert.equal(UPDATE_STRINGS.en['update.webToast'], 'A new version of Nibras is ready')
  assert.equal(UPDATE_STRINGS.en['update.webRefresh'], 'Refresh')
  assert.equal(UPDATE_STRINGS.en['update.later'], 'Later')
  assert.equal(UPDATE_STRINGS.en['update.webForce'], 'Please refresh to keep using Nibras.')
  assert.equal(UPDATE_STRINGS.en['update.webSaved'], 'Your draft is saved.')
  for (const k of updateKeysOf()) assert.ok(UPDATE_STRINGS.en[k].trim().length > 0, k)
  assert.equal(updateText('update.nope'), '', 'an unknown key shows nothing, never the key')
  assert.equal(updateText('update.webToast', undefined, 'ar'), 'A new version of Nibras is ready', 'English is the fallback')
})

test('every update.* key the screens ask for exists', () => {
  const missing = []
  for (const f of MINE.filter(p => p.endsWith('.jsx'))) for (const m of code(f).matchAll(/\bt\(\s*'(update\.[a-zA-Z]+)'/g)) if (!UPDATE_STRINGS.en[m[1]]) missing.push(`${f}: ${m[1]}`)
  assert.deepEqual(missing, [])
})

test('the force dialog is a shadcn AlertDialog with ONE button and no way to dismiss it', () => {
  const src = code('src/components/update/ForceDialog.jsx')
  assert.match(src, /from '@\/components\/ui\/alert-dialog'/)
  assert.match(src, /<AlertDialog open onOpenChange=\{\(\) => \{\}\}>/, 'always open, nothing can change it')
  for (const ev of ['onEscapeKeyDown', 'onPointerDownOutside', 'onInteractOutside']) assert.match(src, new RegExp(`${ev}=\\{keep\\}`), ev)
  assert.match(src, /const keep = \(e\) => e\.preventDefault\(\)/)
  assert.equal((src.match(/<AlertDialogAction/g) || []).length, 1, 'one Refresh button')
  assert.doesNotMatch(src, /AlertDialogCancel|AlertDialogTrigger|DialogClose|XIcon|<X\b|aria-label="Close"/, 'no cancel, no X')
  assert.match(src, /update\.webForce/); assert.match(src, /update\.webSaved/); assert.match(src, /update\.webRefresh/)
  // the shadcn content itself has no close button
  assert.doesNotMatch(read('src/components/ui/alert-dialog.jsx'), /XIcon|Close/)
})

test('the soft prompt is ONE persistent Sonner toast with Refresh and Later', () => {
  const src = code('src/components/update/UpdateToast.jsx')
  assert.match(src, /from 'sonner'/); assert.match(src, /from '@\/components\/ui\/sonner'/)
  assert.match(src, /id: UPDATE_TOAST_ID/, 'a fixed id: never stacked')
  assert.match(src, /duration: Infinity/, 'persistent')
  assert.match(src, /dismissible: true/, 'Sonner runs the Later button only for a dismissible toast')
  assert.match(src, /onDismiss: \(\) => \{ if \(!quiet\) later\.current\(\) \}/, 'a swipe is Later; taking the toast down from code is not')
  assert.match(src, /return \(\) => \{ quiet = true;/)
  assert.match(src, /update\.webToast/); assert.match(src, /update\.webRefresh/); assert.match(src, /update\.later/)
  assert.match(src, /visibleToasts=\{1\}/)
  assert.match(src, /bottom-left/); assert.match(src, /bottom-right/, 'start side: right-hand side in right-to-left languages')
  assert.match(src, /e\.preventDefault\(\)/, 'a click does not close the toast by itself: the controller decides')
})

test('squares, brand and style: card radius from the token, no hard-coded radius, no yellow, logical start/end only', () => {
  for (const f of MINE.filter(p => p.endsWith('.jsx'))) {
    const src = code(f)
    assert.doesNotMatch(src, /rounded-\[|border-radius|borderRadius|\brounded-(?:xl|2xl|3xl|lg|md|sm)\b/, `${f}: use rounded-card / rounded-dialog / rounded-pill (tokens)`)
    assert.doesNotMatch(src, /yellow|amber|gold|#f[ce][0-9a-f]{4}\b|#ff[c-f][0-9a-f]{3}\b/i, `${f}: no yellow`)
    assert.doesNotMatch(src, /\b(?:ml|mr|pl|pr|left|right|text-left|text-right)-|\b(?:ml|mr|pl|pr)-\d/, `${f}: use start/end, never left/right`)
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${f}: colours come from tokens`)
  }
  assert.match(read('src/components/ui/alert-dialog.jsx'), /rounded-dialog/)
  assert.match(read('src/components/ui/sonner.jsx'), /--border-radius": "var\(--radius-card\)"/, 'the toast takes the 6px card radius')
  assert.match(code('src/components/update/UpdateToast.jsx'), /rounded-card!/)
  assert.match(code('src/components/update/UpdateToast.jsx'), /bg-primary!/, 'Refresh is brand navy (primary)')
})

test('no telemetry: nothing in the update code sends a request other than version.json or touches analytics', () => {
  for (const f of MINE) {
    const src = code(f)
    assert.doesNotMatch(src, /analytics|track\(|sendBeacon|XMLHttpRequest|api\.|fetchJson|http\.|\bgtag\b|\bga\(/, `${f}: no telemetry`)
  }
  const fetches = MINE.flatMap(f => [...code(f).matchAll(/\bfetch(?:Fn)?\(/g)].map(() => f))
  assert.ok(fetches.every(f => f.endsWith('updateWeb.js')), 'the only fetch is in updateWeb.js')
  assert.match(code('src/lib/update/updateWeb.js'), /url = '\/version\.json'/)
})

test('the prompt never acts on a hidden tab or a development build (source-level guards)', () => {
  const src = code('src/lib/update/updateWeb.js')
  assert.match(src, /decideWebUpdate\(/); assert.match(src, /shouldPollWeb\(/); assert.match(src, /chunkErrorAction\(/); assert.match(src, /afterWebLater\(/)
  assert.match(src, /hidden: !isVisible\(\)/)
  assert.match(src, /if \(devBuild\) return set\(NONE\)/)
  assert.match(code('src/lib/update/runtime.js'), /import\.meta\.env\?\.DEV/)
  assert.doesNotMatch(src, /\bsetInterval\b/, 'the 5 minute poll is chained after each poll, never stacked')
})

test('<UpdateHost/> is mounted once at the router root, above every shell, with the chunk boundary around the routes', () => {
  const app = code('src/App.jsx')
  assert.equal((app.match(/<UpdateHost\/>/g) || []).length, 1)
  assert.ok(app.indexOf('<UpdateHost/>') < app.indexOf('<Routes>'))
  assert.ok(app.indexOf('<UpdateHost/>') < app.indexOf('<ChunkBoundary>'), 'the host sits OUTSIDE the boundary so it survives a failed chunk')
  assert.ok(app.indexOf('<ChunkBoundary>') < app.indexOf('<Suspense'))
  assert.ok(app.indexOf('</Suspense>') < app.indexOf('</ChunkBoundary>'))
  assert.ok(app.indexOf('<AuthProvider>') < app.indexOf('<UpdateHost/>'), 'inside the providers (it reads the publish queue)')
})

test('the chunk boundary only swallows chunk errors and rethrows every other error', () => {
  const src = code('src/components/update/ChunkBoundary.jsx')
  assert.match(src, /if \(error && !isChunkError\(error\)\) throw error/)
})

test('busy wiring: auth pages, uploads, recording, camera, the guest gate and the create flows', () => {
  assert.match(code('src/components/update/UpdateHost.jsx'), /useBusy\('auth', isAuthPath\(pathname\)\)/)
  assert.match(code('src/components/update/UpdateHost.jsx'), /useBusy\('uploading', uploading\)/)
  assert.match(code('src/components/chat/Composer.jsx'), /useBusy\('recording'/)
  assert.match(code('src/components/create/CameraCapture.jsx'), /useBusy\('camera'\)/)
  assert.match(code('src/components/guest/GateHost.jsx'), /useBusy\('gate', !!request\)/)
  assert.match(code('src/components/create/FlowContext.jsx'), /useBusy\('composing'/)
})

test('draft savers: the create flow, the compose modal and the chat draft are saved before a reload', () => {
  assert.match(code('src/components/create/FlowContext.jsx'), /useDraftSaver\(/)
  assert.match(code('src/components/ComposeModal.jsx'), /useDraftSaver\(/)
  assert.match(code('src/components/chat/useServerDraft.js'), /useDraftSaver\(/)
  assert.match(code('src/lib/update/runtime.js'), /saveDrafts: \(\) => saveAllDrafts\(\)/)
})

test('no service worker exists, so no workbox-window flow is shipped (BRIEF 4.7: Refresh without a service worker = save, reload)', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.ok(!('workbox-window' in { ...pkg.dependencies, ...pkg.devDependencies }))
  const all = walk('src').filter(f => /\.(jsx?|html)$/.test(f)).concat(['index.html'])
  const sw = all.filter(f => /serviceWorker\.register\(/.test(read(f)))
  // (NotificationsPanel only READS serviceWorker.ready for web push; nothing registers a worker, and public/ has no sw file)
  assert.deepEqual(readdirSync(join(ROOT, 'public')).filter(f => /^sw|service-?worker|workbox/i.test(f)), [])
  assert.deepEqual(sw, [], 'if a service worker is ever added, add the skip-waiting flow of BRIEF 4.7 first')
})
