/* tokens → CSS custom properties (light on :root, dark on :root[data-theme="dark"]).
   The app resolves "follow the system" in JS (lib/prefs.js sets data-theme), so there is deliberately no
   prefers-color-scheme block here: a second switch could disagree with the first. */
import { assertNoYellow } from './yellow.mjs'

const kebab = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
const rem = (px) => (px === 0 ? '0' : `${+(px / 16).toFixed(4)}rem`)
const block = (selector, lines) => `${selector} {\n${lines.map(l => `  ${l}`).join('\n')}\n}\n`
const vars = (prefix, map, fmt = (v) => v) => Object.entries(map).map(([k, v]) => `--${prefix}-${kebab(k)}: ${fmt(v)};`)

export const HEADER = `/* =============================================================
   GENERATED FILE — do not edit.
   Source: the mobile theme, through tokens/ (see tokens/index.mjs).
   Rebuild: npm run tokens:build      Check: npm run tokens:check
   ============================================================= */
`

export function toCss(t) {
  assertNoYellow(t.color.light, 'light')
  assertNoYellow(t.color.dark, 'dark')
  const shared = [
    ...vars('space', t.space, rem),
    /* 999 / 9999 mean "fully round"; as rem they would scale for no reason. */
    ...vars('radius', t.radius, (v) => (v >= 999 ? `${v}px` : rem(v))),
    ...vars('font-size', t.fontSize, rem),
    ...vars('line-height', t.lineHeight),
    ...vars('letter-spacing', t.letterSpacing, (v) => (v === 0 ? '0' : `${v}em`)),
    ...vars('font-weight', t.fontWeight),
    ...vars('duration', t.duration, (v) => `${v}ms`),
    ...vars('ease', t.ease),
    ...vars('size', t.size, rem),
    ...vars('clamp', t.clamp),
  ]
  return HEADER + '\n' + [
    block(':root', [...shared, ...vars('color', t.color.light), ...vars('elevation', t.elevation)]),
    block(':root[data-theme="dark"]', [...vars('color', t.color.dark), ...vars('elevation', t.elevationDark)]),
  ].join('\n')
}
