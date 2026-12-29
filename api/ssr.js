/* Vercel Node function: server-rendered HTML for the public pages (docs/guest/WEB_DEPLOY.md). All logic is in ssr/ (plain ES modules,
   tested in node); this file only adapts Vercel's request and response. vercel.json rewrites the page addresses to
   /api/ssr?path=<original path>; a file in api/ is served by the filesystem BEFORE the `/api/:path*` rewrite to the backend. */
import { handleRequest } from '../ssr/handle.js'
import { createTemplateLoader } from '../ssr/template.js'

const loadTemplate = createTemplateLoader({ env: process.env })

export default async function handler(req, res) {
  const url = new URL(req.url || '/', 'http://local')
  const out = await handleRequest({ method: req.method, path: url.searchParams.get('path') || '/', headers: req.headers, env: process.env, fetchImpl: fetch, loadTemplate })
  res.statusCode = out.status
  for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, v)
  res.end(out.body)
}
