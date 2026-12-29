// The build side of the web update prompt (BRIEF 4.7, 6.4): /version.json written by the build, the headers that make it
// fresh, and the wiring in vite.config.js. Real build output is checked when dist/ exists (npm run build).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { versionNumbers, versionJsonText, versionJsonPlugin } from '../scripts/vite-version-json.mjs'
import { parseWebVersion } from '../src/lib/update/update.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const vercel = JSON.parse(read('vercel.json'))
const header = (source) => vercel.headers.find(h => h.source === source)?.headers.find(x => x.key === 'Cache-Control')?.value

test('build number: BUILD_NUMBER, else the CI run number, else the time in seconds; never Vercel\'s non-numeric id', () => {
  const now = Date.UTC(2026, 11, 29, 12, 0, 0)
  assert.deepEqual(versionNumbers({ BUILD_NUMBER: '412', GITHUB_RUN_NUMBER: '7' }, now), { build: 412, minBuild: 0 })
  assert.deepEqual(versionNumbers({ GITHUB_RUN_NUMBER: '88' }, now), { build: 88, minBuild: 0 })
  assert.deepEqual(versionNumbers({}, now), { build: Math.floor(now / 1000), minBuild: 0 })
  assert.deepEqual(versionNumbers({ VERCEL_DEPLOYMENT_ID: 'dpl_8gk2Zx', BUILD_NUMBER: 'abc', GITHUB_RUN_NUMBER: '-3' }, now), { build: Math.floor(now / 1000), minBuild: 0 }, 'non-numeric and negative values are ignored')
  for (const bad of ['', ' ', '1.5', '1e400', 'NaN', String(2 ** 53), 'x1']) assert.equal(versionNumbers({ BUILD_NUMBER: bad }, now).build, Math.floor(now / 1000), bad)
})

test('minBuild: MIN_BUILD from the environment, 0 by default, never above build', () => {
  assert.equal(versionNumbers({ BUILD_NUMBER: '412', MIN_BUILD: '400' }).minBuild, 400)
  assert.equal(versionNumbers({ BUILD_NUMBER: '412' }).minBuild, 0)
  assert.equal(versionNumbers({ BUILD_NUMBER: '412', MIN_BUILD: '9999' }).minBuild, 412, 'clamped, so parseWebVersion accepts the file')
  assert.equal(versionNumbers({ BUILD_NUMBER: '412', MIN_BUILD: 'soon' }).minBuild, 0)
})

test('version.json is exactly two whole numbers and passes the shared parser', () => {
  const text = versionJsonText({ build: 412, minBuild: 400 })
  assert.deepEqual(JSON.parse(text), { build: 412, minBuild: 400 })
  assert.deepEqual(Object.keys(JSON.parse(text)), ['build', 'minBuild'])
  assert.deepEqual(parseWebVersion(JSON.parse(text)), { ok: true, value: { build: 412, minBuild: 400 } })
  assert.ok(text.endsWith('\n'))
})

test('the plugin emits version.json in the bundle and answers it with no-store in dev', () => {
  const plugin = versionJsonPlugin({ build: 412, minBuild: 400 })
  const emitted = []
  plugin.generateBundle.call({ emitFile: (f) => emitted.push(f) })
  assert.equal(emitted.length, 1)
  assert.equal(emitted[0].fileName, 'version.json')
  assert.deepEqual(JSON.parse(emitted[0].source), { build: 412, minBuild: 400 })
  let mw
  plugin.configureServer({ middlewares: { use: (f) => { mw = f } } })
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v }, end(b) { this.body = b } }
  let passed = false
  mw({ url: '/version.json?x=1' }, res, () => { passed = true })
  assert.equal(passed, false)
  assert.equal(res.headers['Cache-Control'], 'no-store')
  assert.match(res.headers['Content-Type'], /application\/json/)
  assert.deepEqual(JSON.parse(res.body), { build: 412, minBuild: 400 })
  mw({ url: '/other' }, res, () => { passed = true })
  assert.equal(passed, true, 'other URLs go on to the next handler')
})

test('vite.config.js writes the file and defines __APP_BUILD_NUMBER__ from the same numbers', () => {
  const cfg = read('vite.config.js')
  assert.match(cfg, /versionNumbers\(process\.env\)/)
  assert.match(cfg, /versionJsonPlugin\(updateNums\)/)
  assert.match(cfg, /__APP_BUILD_NUMBER__: JSON\.stringify\(updateNums\.build\)/)
  assert.match(cfg, /__APP_BUILD__: JSON\.stringify\(appBuild\)/, 'the build DATE shown in About is untouched')
})

test('vercel.json: /version.json is never cached, index.html is never cached long, hashed assets are immutable', () => {
  assert.equal(header('/version.json'), 'no-store')
  assert.match(header('/index.html'), /max-age=0/)
  assert.match(header('/index.html'), /must-revalidate|no-cache/)
  assert.doesNotMatch(header('/index.html'), /immutable|max-age=[1-9]/)
  assert.match(header('/assets/(.*)'), /immutable/)
  assert.match(header('/assets/(.*)'), /max-age=31536000/)
})

test('vercel.json: the single-page fallback does not swallow /version.json (it has a dot)', () => {
  const spa = vercel.rewrites.find(r => r.destination === '/index.html')
  const re = new RegExp('^' + spa.source.replace(/^\/?/, '/').replace(/\(\?!([^)]*)\)/, '(?!$1)') + '$')
  assert.equal(re.test('/version.json'), false)
  assert.equal(re.test('/home'), true)
  assert.ok(!vercel.rewrites.some(r => /version/.test(r.source)), 'no rewrite touches version.json')
})

test('the real build output (when dist/ exists) carries a valid version.json that matches the bundle', { skip: !existsSync(join(ROOT, 'dist', 'version.json')) }, () => {
  const v = JSON.parse(read('dist/version.json'))
  assert.equal(parseWebVersion(v).ok, true)
  const html = read('dist/index.html')
  const entry = html.match(/assets\/index-[^"]+\.js/)?.[0]
  assert.ok(entry)
  assert.ok(read(`dist/${entry}`).includes(String(v.build)), 'the bundle knows the same build number')
})
