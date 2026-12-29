/* The build writes /version.json: { "build": N, "minBuild": M } (nibras-backend/docs/update/BRIEF.md 4.7 and 6.4).
     build     grows with every deploy: BUILD_NUMBER, else GITHUB_RUN_NUMBER (CI run number), else the build time in
               whole seconds. Vercel's deployment id is not numeric, so it is never used.
     minBuild  the oldest build allowed to keep running. MIN_BUILD from the environment, 0 by default. Raised only in an
               emergency; it is clamped to `build` (a file where minBuild > build would be refused by parseWebVersion).
   The SAME numbers go into the bundle as __APP_BUILD_NUMBER__ (vite.config.js `define`), so a page knows which build it is.
   (__APP_BUILD__ already exists and is the build DATE shown in About; it is left alone.)
   No dependency: a tiny inline Vite plugin. In `vite dev` the same JSON is answered with `Cache-Control: no-store`; in a
   build it is emitted next to index.html in dist/ (so `vite preview` and Vercel serve that file as it is). */

const whole = (v) => {
  if (v === undefined || v === null || String(v).trim() === '') return null
  const n = Number(v)
  return Number.isSafeInteger(n) && n >= 0 ? n : null
}

/** The two numbers for this build. `env` is process.env; `nowMs` is injectable for tests. */
export function versionNumbers(env = {}, nowMs = Date.now()) {
  const build = whole(env.BUILD_NUMBER) ?? whole(env.GITHUB_RUN_NUMBER) ?? Math.floor(nowMs / 1000)
  const minBuild = Math.min(whole(env.MIN_BUILD) ?? 0, build)
  return { build, minBuild }
}

export const versionJsonText = (nums) => JSON.stringify({ build: nums.build, minBuild: nums.minBuild }) + '\n'

export function versionJsonPlugin(nums) {
  const body = versionJsonText(nums)
  const answer = (req, res, next) => {
    if ((req.url || '').split('?')[0] !== '/version.json') return next()
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.end(body)
  }
  return {
    name: 'nibras-version-json',
    configureServer(server) { server.middlewares.use(answer) },
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: body }) },
  }
}
