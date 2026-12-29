// design/tokens.json is derived from the mobile theme snapshot (tokens/mobile-theme.json, itself read from
// nibras-mobile/src/shared/theme). Run: node design/from-mobile.mjs [--check]. Then `npm run tokens:build`.
// The mapping below is the ONLY place a mobile colour role is given a shadcn name.
import { readFileSync, writeFileSync } from 'node:fs'
const here = new URL('.', import.meta.url)
const m = JSON.parse(readFileSync(new URL('../tokens/mobile-theme.json', here), 'utf8'))
const mode = c => ({
  background: c.bg, foreground: c.text,
  card: c.surface, cardForeground: c.text,
  popover: c.bgElevated, popoverForeground: c.text,
  primary: c.accent, primaryForeground: c.textOnAccent,
  secondary: c.surfaceSunken, secondaryForeground: c.text,
  muted: c.bgSunken, mutedForeground: c.textMuted,
  accent: c.accentSoft, accentForeground: c.accentInk,
  destructive: c.danger,
  border: c.border, input: c.borderStrong, ring: c.link,
  sidebar: c.tabBarBg, sidebarForeground: c.text, sidebarPrimary: c.accent, sidebarPrimaryForeground: c.textOnAccent,
  sidebarAccent: c.accentSoft, sidebarAccentForeground: c.accentInk, sidebarBorder: c.separator, sidebarRing: c.link,
  // Nibras extras (become bg-like, text-link, bg-seam …)
  like: c.like, success: c.success, successSoft: c.successSoft, danger: c.danger, dangerSoft: c.dangerSoft,
  info: c.info, infoSoft: c.infoSoft, link: c.link, verified: c.accentText,
  seam: c.feedSeam, separator: c.separator, sunken: c.bgSunken, textSecondary: c.textSecondary, placeholder: c.placeholder,
  storyRing: c.storyRing, storyRingSeen: c.storyRingSeen, online: c.online, live: c.liveDot,
  bubbleOut: c.bubbleOut, bubbleOutForeground: c.bubbleOutText, bubbleIn: c.bubbleIn, bubbleInForeground: c.bubbleInText,
  chatWallpaper: c.chatWallpaper, chatMeta: c.chatMeta, chatDatePill: c.chatDatePill, chatDatePillForeground: c.chatDatePillText,
  scholar: c.scholar, scholarSoft: c.scholarSoft, scholarForeground: c.scholarText,
  skeleton: c.skeleton, scrim: c.scrim, sky: c.sky, overlayForeground: c.overlayText,
})
const t = m.type
const tokens = {
  color: { light: mode(m.color.light), dark: mode(m.color.dark) },
  // `card` and `dialog` are WEB decisions, not mobile roles: owner 2026-12-29 "square everywhere" for every card / panel / dialog /
  // sheet / popover, at every width. They are 0 on purpose (tests/squareCards.test.js fails if they ever stop being 0).
  // Buttons, chips, badges, inputs and avatars keep sm..2xl / pill.
  radius: { sm: m.radius.xs, md: m.radius.sm, lg: m.radius.card, xl: m.radius.sheet, '2xl': m.radius.xxl, card: 6, dialog: 6, pill: m.radius.pill },
  fontFamily: {
    sans: ['IBM Plex Sans', 'IBM Plex Sans Arabic', 'Helvetica Neue', 'system-ui', 'Segoe UI', 'SF Arabic', 'Geeza Pro', 'Noto Sans Arabic', 'Tahoma', 'Arial', 'sans-serif'],
    serif: ['Lora', 'Amiri', 'Georgia', 'Noto Naskh Arabic', 'Geeza Pro', 'serif'],
    mono: ['IBM Plex Mono', 'IBM Plex Sans Arabic', 'ui-monospace', 'monospace'],
    arabic: ['IBM Plex Sans Arabic', 'SF Arabic', 'Geeza Pro', 'Noto Sans Arabic', 'sans-serif'],
  },
  fontSize: {
    micro: t.micro.fontSize, xs: t.caption.fontSize, footnote: t.footnote.fontSize, sm: t.subhead.fontSize, callout: t.callout.fontSize,
    base: t.body.fontSize, lg: t.headline.fontSize, xl: t.title3.fontSize, '2xl': t.title2.fontSize, '3xl': t.title1.fontSize, '4xl': t.display.fontSize,
  },
  shadow: {
    sm: '0 1px 2px 0 rgb(11 18 32 / 0.06)',
    md: '0 6px 18px -4px rgb(11 18 32 / 0.12)',
    lg: '0 18px 44px -12px rgb(11 18 32 / 0.22)',
  },
}
const out = JSON.stringify(tokens, null, 2) + '\n'
const file = new URL('./tokens.json', here)
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== out) { console.error('design/tokens.json is stale: run node design/from-mobile.mjs'); process.exit(1) }
} else { writeFileSync(file, out); console.log('wrote design/tokens.json') }
