/* Resolves the web's hand-written custom properties (styles/…/*.css) to final values, the way the cascade would:
   stylesheets in src/main.jsx import order, later declarations win, var() chains followed.
   Used by tests/tokens.test.js to prove the legacy layer and the generated tokens agree. Test/tooling only. */
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The pre-shadcn stylesheets the app loads, in order, as repo-relative paths. */
export function mainStylesheets() {
  /* Since the shadcn port the app has ONE entry (src/styles/globals.css); the pre-shadcn sheets are listed, in their
     original order, in src/styles/legacy.css. */
  const src = readFileSync(join(ROOT, 'src/styles/legacy.css'), 'utf8')
  return [...src.matchAll(/^@import\s+"\.\/([^"]+\.css)";/gm)].map(m => 'src/styles/' + m[1])
}

const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '')

/** { light: Map(name → raw value), dark: Map } from every `:root{}` / `:root[data-theme="dark"]{}` block. */
export function rootDeclarations(files = mainStylesheets()) {
  const light = new Map(), dark = new Map()
  for (const f of files) {
    const css = strip(readFileSync(join(ROOT, f), 'utf8'))
    for (const m of css.matchAll(/(?:^|[}\s])(:root(?:\[data-theme="dark"\])?)\s*\{([^{}]*)\}/g)) {
      const into = m[1] === ':root' ? light : dark
      for (const d of m[2].matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);?/g)) into.set(d[1], d[2].trim())
    }
  }
  return { light, dark }
}

/** Final value of a custom property in a scheme (dark falls back to light, as inheritance on :root does). */
export function resolveVar(name, scheme, decls = rootDeclarations(), depth = 0) {
  if (depth > 12) throw new Error('var() cycle at ' + name)
  const raw = (scheme === 'dark' && decls.dark.has(name)) ? decls.dark.get(name) : decls.light.get(name)
  if (raw == null) return null
  const m = raw.match(/^var\(\s*(--[a-zA-Z0-9-]+)\s*(?:,\s*([^)]+))?\)$/)
  if (!m) return raw
  return resolveVar(m[1], scheme, decls, depth + 1) ?? (m[2] ? m[2].trim() : null)
}
