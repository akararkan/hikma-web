#!/usr/bin/env node
/* Copies the mobile theme's values into tokens/mobile-theme.json.
     node tokens/sync.mjs            write the snapshot
     node tokens/sync.mjs --check    exit 1 when the snapshot differs from the mobile theme
   Reads the mobile repository; never writes to it. */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { readMobileTheme, mobileRoot } from './read-mobile-theme.mjs'

const OUT = new URL('./mobile-theme.json', import.meta.url)
const theme = readMobileTheme()
if (!theme) {
  console.error(`tokens:sync — the mobile theme was not found at ${mobileRoot()} (set NIBRAS_MOBILE_DIR, and run npm install there so TypeScript is present).`)
  process.exit(process.argv.includes('--check') ? 0 : 1)
}
const next = JSON.stringify(theme, null, 2) + '\n'
if (process.argv.includes('--check')) {
  const have = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
  if (have !== next) { console.error('tokens:sync — tokens/mobile-theme.json is out of date with the mobile theme. Run: npm run tokens:sync && npm run tokens:build'); process.exit(1) }
  console.log('tokens:sync — snapshot matches the mobile theme')
} else {
  writeFileSync(OUT, next)
  console.log('tokens:sync — wrote tokens/mobile-theme.json')
}
