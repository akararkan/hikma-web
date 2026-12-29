/* =========================================================
   Perf-measurement static server (test-only — never imported by src/).

   Serves a built `dist` folder the way the production host does:
     - gzip for text assets (Vercel serves gzip/brotli),
     - `Cache-Control: public, max-age=31536000, immutable` for /assets/*, `no-cache` for HTML,
     - SPA fallback to index.html,
     - optional /api and /uploads proxy to a backend (real-data runs),
   plus deterministic stand-ins for third parties so runs are repeatable:
     - /__img/<w>/<h>/<seed>   a photo-like JPEG generated once (sips) and cached on disk,
     - /__ext/<base64url(url)> a recorded copy of a third-party response (Google Fonts CSS + font files),
       fetched from the internet the first time and replayed from disk afterwards.
   The measurement runner rewrites the page's requests to these routes (Fetch domain), so the
   network emulation (latency/throughput) applies to them like any other request.
   ========================================================= */
import http from 'node:http'
import http2 from 'node:http2'
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { join, extname, resolve } from 'node:path'
import { gzipSync, brotliCompressSync, constants as zc } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.ico': 'image/x-icon', '.txt': 'text/plain', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.webmanifest': 'application/manifest+json',
}
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.webmanifest'])
const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

const b64u = (s) => Buffer.from(s).toString('base64url')
const unb64u = (s) => Buffer.from(s, 'base64url').toString('utf8')

/** A photo-like JPEG: sums of sines + mild noise, so JPEG size scales like a real photo (~100 KB at 1600x900). */
function makeJpeg(w, h, seed, cacheDir) {
  const out = join(cacheDir, `img-${w}x${h}-${seed}.jpg`)
  if (existsSync(out)) return readFileSync(out)
  const bmp = join(cacheDir, `img-${w}x${h}-${seed}.bmp`)
  const rowSize = Math.ceil((w * 3) / 4) * 4
  const buf = Buffer.alloc(54 + rowSize * h)
  buf.write('BM'); buf.writeUInt32LE(buf.length, 2); buf.writeUInt32LE(54, 10); buf.writeUInt32LE(40, 14)
  buf.writeInt32LE(w, 18); buf.writeInt32LE(h, 22); buf.writeUInt16LE(1, 26); buf.writeUInt16LE(24, 28); buf.writeUInt32LE(rowSize * h, 34)
  let s = 0
  for (const c of String(seed)) s = (s * 31 + c.charCodeAt(0)) >>> 0
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
  const f1 = 2 + rnd() * 5, f2 = 3 + rnd() * 6, p1 = rnd() * 6.28, p2 = rnd() * 6.28, hue = rnd() * 6.28
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h
      const base = 0.5 + 0.28 * Math.sin(u * f1 * 6.28 + p1) * Math.cos(v * f2 * 6.28 + p2) + 0.12 * Math.sin((u + v) * 31 + p1)
      const n = (rnd() - 0.5) * 0.16
      const o = 54 + (h - 1 - y) * rowSize + x * 3
      buf[o] = Math.max(0, Math.min(255, (base + n + 0.1 * Math.sin(hue)) * 255))
      buf[o + 1] = Math.max(0, Math.min(255, (base * 0.9 + n + 0.1 * Math.sin(hue + 2)) * 255))
      buf[o + 2] = Math.max(0, Math.min(255, (base * 0.8 + n + 0.1 * Math.sin(hue + 4)) * 255))
    }
  }
  writeFileSync(bmp, buf)
  execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '55', bmp, '--out', out], { stdio: 'ignore' })
  return readFileSync(out)
}

async function recorded(url, cacheDir, origin) {
  const key = join(cacheDir, 'ext-' + Buffer.from(url).toString('hex').slice(0, 120) + '.bin')
  const meta = key + '.json'
  if (!existsSync(key)) {
    const res = await fetch(url, { headers: { 'User-Agent': CHROME_UA, Accept: '*/*' } })
    let body = Buffer.from(await res.arrayBuffer())
    let type = res.headers.get('content-type') || 'application/octet-stream'
    if (/css/.test(type)) {
      // point the font files at this server so they are recorded + throttled like everything else
      body = Buffer.from(body.toString('utf8').replace(/url\((https:\/\/[^)]+)\)/g, (_, u) => `url(${origin}/__ext/${b64u(u)})`))
    }
    writeFileSync(key, body); writeFileSync(meta, JSON.stringify({ type, status: res.status }))
  }
  return { body: readFileSync(key), ...JSON.parse(readFileSync(meta, 'utf8')) }
}

/** A throwaway self-signed certificate (Chrome is launched with --ignore-certificate-errors for this origin). */
function selfSigned(cacheDir) {
  const key = join(cacheDir, 'perf-key.pem'), cert = join(cacheDir, 'perf-cert.pem')
  if (!existsSync(key) || !existsSync(cert)) {
    execFileSync('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '30', '-subj', '/CN=127.0.0.1'], { stdio: 'ignore' })
  }
  return { key: readFileSync(key), cert: readFileSync(cert) }
}

/* The production host (Vercel) speaks HTTP/2 and serves brotli. HTTP/1.1 would cap the browser at 6 connections per
   host and unfairly punish the many small route chunks, so the default here is h2 + brotli (`h2: false` for the old behaviour). */
export function startServer({ dir, port = 5190, apiTarget = null, cacheDir = join(tmpdir(), 'nibras-perf-cache'), h2 = true } = {}) {
  mkdirSync(cacheDir, { recursive: true })
  const root = resolve(dir)
  const origin = `${h2 ? 'https' : 'http'}://127.0.0.1:${port}`
  const gzCache = new Map(), brCache = new Map()
  const stats = { requests: 0 }

  const handler = async (req, res) => {
    stats.requests++
    try {
      const url = new URL(req.url, origin)
      const p = decodeURIComponent(url.pathname)

      if (p.startsWith('/__img/')) {
        const [, , w, h, seed = 'x'] = p.split('/')
        const body = makeJpeg(Math.min(3000, +w || 640), Math.min(3000, +h || 360), seed, cacheDir)
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': body.length, 'Cache-Control': 'public, max-age=31536000, immutable' })
        return res.end(body)
      }
      if (p.startsWith('/__ext/')) {
        const r = await recorded(unb64u(p.slice(7)), cacheDir, origin)
        const headers = { 'Content-Type': r.type, 'Cache-Control': 'public, max-age=31536000', 'Access-Control-Allow-Origin': '*' }
        const gz = /css/.test(r.type)
        const body = gz ? gzipSync(r.body) : r.body
        if (gz) headers['Content-Encoding'] = 'gzip'
        headers['Content-Length'] = body.length
        res.writeHead(r.status || 200, headers)
        return res.end(body)
      }
      if (apiTarget && (p.startsWith('/api/') || p.startsWith('/uploads/'))) {
        const t = new URL(p + url.search, apiTarget)
        const chunks = []
        for await (const c of req) chunks.push(c)
        const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !k.startsWith(':')))
        headers.host = t.host
        delete headers['accept-encoding']
        const up = await fetch(t, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks), redirect: 'manual' })
        const buf = Buffer.from(await up.arrayBuffer())
        const h = Object.fromEntries([...up.headers].filter(([k]) => !['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'proxy-connection', 'upgrade'].includes(k)))
        const ct = h['content-type'] || ''
        const useGz = /json|text|javascript|xml/.test(ct)
        const body = useGz ? gzipSync(buf) : buf
        if (useGz) h['content-encoding'] = 'gzip'
        h['content-length'] = body.length
        res.writeHead(up.status, h)
        return res.end(body)
      }

      let file = join(root, p)
      if (!file.startsWith(root)) { res.writeHead(403); return res.end() }
      if (!existsSync(file) || statSync(file).isDirectory()) {
        file = join(root, 'index.html')
        // a missing asset must 404, not return HTML
        if (/\.[a-z0-9]{2,5}$/i.test(p) && !p.endsWith('.html')) { res.writeHead(404); return res.end('not found') }
      }
      const ext = extname(file)
      const hashed = /\/assets\//.test('/' + file.slice(root.length + 1))
      const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' }
      let body = readFileSync(file)
      const ae = req.headers['accept-encoding'] || ''
      if (COMPRESSIBLE.has(ext) && /\bbr\b/.test(ae)) {
        if (!brCache.has(file)) brCache.set(file, brotliCompressSync(body, { params: { [zc.BROTLI_PARAM_QUALITY]: 9, [zc.BROTLI_PARAM_SIZE_HINT]: body.length } }))
        body = brCache.get(file); headers['Content-Encoding'] = 'br'
      } else if (COMPRESSIBLE.has(ext) && /gzip/.test(ae)) {
        if (!gzCache.has(file)) gzCache.set(file, gzipSync(body, { level: 6 }))
        body = gzCache.get(file); headers['Content-Encoding'] = 'gzip'
      }
      headers['Content-Length'] = body.length
      res.writeHead(200, headers)
      res.end(body)
    } catch (e) {
      res.writeHead(500); res.end(String(e?.message || e))
    }
  }
  const server = h2 ? http2.createSecureServer({ ...selfSigned(cacheDir), allowHTTP1: true }, handler) : http.createServer(handler)
  return new Promise((resolveP) => server.listen(port, '127.0.0.1', () => resolveP({ server, origin, stats, h2, close: () => new Promise(r => { server.close(r); server.closeAllConnections?.() }) })))
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2]; const port = Number(process.argv[3] || 5190)
  if (!dir) { console.error('usage: node tests/perf/server.mjs <dist-dir> [port] [api-target]'); process.exit(2) }
  const s = await startServer({ dir, port, apiTarget: process.argv[4] || null })
  console.log('serving', dir, 'on', s.origin)
}
