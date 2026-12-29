#!/usr/bin/env node
/* Writes src/styles/tokens.css from tokens/index.mjs.
     node tokens/build.mjs            write
     node tokens/build.mjs --check    exit 1 when the committed file is stale
   Throws (and writes nothing) when any colour is yellow. */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tokens, toCss } from './index.mjs'

const OUT = new URL('../src/styles/tokens.css', import.meta.url)
const css = toCss(tokens)
if (process.argv.includes('--check')) {
  const have = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
  if (have !== css) { console.error('tokens:build — src/styles/tokens.css is stale. Run: npm run tokens:build'); process.exit(1) }
  console.log('tokens:build — src/styles/tokens.css is up to date')
} else {
  writeFileSync(OUT, css)
  console.log(`tokens:build — wrote src/styles/tokens.css (${css.length} bytes)`)
}
