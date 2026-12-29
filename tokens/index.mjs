/* =========================================================
   Nibras design tokens for the web — one object, built from the mobile theme.

   mobile theme files ──(tokens/sync.mjs)──▶ mobile-theme.json  (checked in)
   mobile-theme.json  ──(this module)─────▶ `tokens`           (platform-neutral)
   `tokens`           ──(tokens/build.mjs)─▶ src/styles/tokens.css  (generated)

   Nothing here is hand-tuned: change a value in the mobile theme, run
   `npm run tokens:sync && npm run tokens:build`, commit the two outputs.
   tests/tokens.test.js fails when any step is stale, when a colour is yellow,
   or when the legacy web variables (styles/warm/theme.css) disagree.

   Conversion rules (brief §3.3): sizes are px at a 16px root and are emitted
   as rem; line heights become unitless; letter spacing becomes em; durations
   stay ms. Hairlines stay 1px and are not tokens.
   ========================================================= */
import { readFileSync } from 'node:fs'

const snapshot = JSON.parse(readFileSync(new URL('./mobile-theme.json', import.meta.url), 'utf8'))
const round = (n, d = 4) => +n.toFixed(d)
const bezier = (p) => `cubic-bezier(${p.join(', ')})`

/* Web-only values the mobile theme cannot express. Each one says why it is here. */
const WEB = {
  /* box-shadow has no React Native form (it has shadow* + elevation), so the web's three levels are written once here.
     These are the exact strings the mobile theme quotes in its own comments as the look it is matching. */
  elevation: {
    sm: '0 1px 2px rgba(23, 31, 45, 0.05), 0 2px 6px rgba(23, 31, 45, 0.04)',
    md: '0 4px 16px -6px rgba(23, 31, 45, 0.12), 0 1px 4px rgba(23, 31, 45, 0.05)',
    lg: '0 20px 60px -16px rgba(23, 31, 45, 0.28)',
  },
  elevationDark: {
    sm: '0 1px 2px rgba(0, 0, 0, 0.4), 0 2px 6px rgba(0, 0, 0, 0.3)',
    md: '0 4px 16px -6px rgba(0, 0, 0, 0.55), 0 1px 4px rgba(0, 0, 0, 0.35)',
    lg: '0 20px 60px -16px rgba(0, 0, 0, 0.75)',
  },
  /* Shell breakpoints (owner decision 2). Reference only: CSS cannot read a variable inside a media query, and
     components size themselves with container queries, not with these. */
  breakpoint: { sm: 600, md: 900, lg: 1200, xl: 1536 },
  /* How many lines a body shows before "See more" (owner decision 4). */
  clamp: { post: 5, comment: 3, embed: 3 },
}

const type = snapshot.type
export const tokens = {
  color: snapshot.color,
  space: snapshot.space,
  radius: snapshot.radius,
  fontSize: { ...Object.fromEntries(Object.entries(type).map(([k, v]) => [k, v.fontSize])), reading: snapshot.readingType.fontSize },
  lineHeight: {
    ...Object.fromEntries(Object.entries(type).map(([k, v]) => [k, round(v.lineHeight / v.fontSize, 3)])),
    reading: round(snapshot.readingType.lineHeight / snapshot.readingType.fontSize, 3),
  },
  letterSpacing: Object.fromEntries(Object.entries(type).map(([k, v]) => [k, round(v.letterSpacing / v.fontSize, 4)])),
  fontWeight: Object.fromEntries(Object.entries(type).map(([k, v]) => [k, Number(v.weight)])),
  duration: Object.fromEntries(['instant', 'fast', 'normal', 'slow', 'slower'].map(k => [k, snapshot.motion[k]])),
  ease: { out: bezier(snapshot.motion.out), inOut: bezier(snapshot.motion.inOut) },
  size: {
    ...Object.fromEntries(Object.entries(snapshot.layout.avatar).map(([k, v]) => ['avatar-' + k, v])),
    tapTarget: snapshot.layout.tapTarget,
    content: snapshot.layout.maxContentWidth,
  },
  elevation: WEB.elevation,
  elevationDark: WEB.elevationDark,
  breakpoint: WEB.breakpoint,
  clamp: WEB.clamp,
}

export const mobileSnapshot = snapshot
export { isYellowish, assertNoYellow, hexToHsl, parseColor } from './yellow.mjs'
export { toCss } from './css.mjs'
