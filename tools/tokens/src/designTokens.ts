// designTokens.ts — mobile design tokens → shadcn/ui theme (Tailwind v4 CSS variables).
// Pure functions. No Node APIs here (the CLI wrapper is in tokensCli.ts). Colors in, `oklch()` CSS out.
// Rules checked: all colors valid, every required shadcn token present in light AND dark, WCAG contrast pairs, NO YELLOW.

export type ColorMap = Record<string, string>;
export interface Tokens {
  readonly color: { readonly light: ColorMap; readonly dark: ColorMap };
  /** px at a 16px root. Keys: sm, md, lg (lg = the shadcn base --radius), xl, 2xl, 3xl, 4xl, card, dialog (surfaces; 6px on the web: a small radius), pill */
  readonly radius: Readonly<Record<string, number>>;
  readonly fontFamily?: Readonly<Record<string, readonly string[]>>;   // sans, mono, arabic …
  readonly fontSize?: Readonly<Record<string, number>>;                // px
  readonly shadow?: Readonly<Record<string, string>>;                  // CSS box-shadow strings
}

// ───────── color parsing and math ─────────
export interface Rgba { readonly r: number; readonly g: number; readonly b: number; readonly a: number }   // r g b: 0..255, a: 0..1

export function parseColor(input: string): Rgba {
  const s = input.trim();
  let m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (m) {
    let h = m[1]!;
    if (h.length <= 4) h = h.split('').map(c => c + c).join('');
    const n = (i: number): number => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/i.exec(s);
  if (m) {
    const [r, g, b] = [m[1], m[2], m[3]].map(Number) as [number, number, number];
    const a = m[4] === undefined ? 1 : Number(m[4]);
    if (r > 255 || g > 255 || b > 255 || a < 0 || a > 1) throw new Error(`Color out of range: "${input}"`);
    return { r, g, b, a };
  }
  throw new Error(`Use #rgb, #rrggbb, #rrggbbaa or rgb()/rgba() with commas. Got "${input}"`);
}

const lin = (c: number): number => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

export interface Oklch { readonly l: number; readonly c: number; readonly h: number; readonly a: number }
export function toOklch(color: string): Oklch {
  const { r, g, b, a } = parseColor(color);
  const [R, G, B] = [lin(r), lin(g), lin(b)] as const;
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, Bb);
  const H = C < 1e-4 ? 0 : ((Math.atan2(Bb, A) * 180) / Math.PI + 360) % 360;
  return { l: L, c: C < 1e-4 ? 0 : C, h: H, a };
}

const num = (x: number, d: number): string => String(+x.toFixed(d));
/** `oklch(0.205 0 0)` or, with transparency, `oklch(1 0 0 / 10%)` — the same shape shadcn uses. */
export function formatOklch(color: string): string {
  const o = toOklch(color);
  const body = `${num(Math.min(Math.max(o.l, 0), 1), 3)} ${num(o.c, 3)} ${num(o.c === 0 ? 0 : o.h, 3)}`;
  return o.a < 1 ? `oklch(${body} / ${num(o.a * 100, 1)}%)` : `oklch(${body})`;
}

function luminance(c: Rgba): number { return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b); }
/** `over` = what a transparent color sits on. Transparent colors are mixed with it first. */
export function composite(fg: Rgba, over: Rgba): Rgba {
  const a = fg.a;
  return { r: fg.r * a + over.r * (1 - a), g: fg.g * a + over.g * (1 - a), b: fg.b * a + over.b * (1 - a), a: 1 };
}
export function contrastRatio(fg: string, bg: string): number {
  const B = parseColor(bg);
  const flatBg = B.a < 1 ? composite(B, { r: 255, g: 255, b: 255, a: 1 }) : B;      // a transparent background is judged on white
  const F = composite(parseColor(fg), flatBg);
  const [hi, lo] = [luminance(F), luminance(flatBg)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Brand rule: no yellow. Yellow = OKLCH hue 75 to 115 with real colorfulness (chroma 0.07 or more). */
export function isYellow(color: string): boolean {
  const o = toOklch(color);
  return o.a > 0 && o.c >= 0.07 && o.h >= 75 && o.h <= 115;
}

// ───────── what a valid token set must contain ─────────
export const REQUIRED_COLORS = [
  'background', 'foreground', 'card', 'cardForeground', 'popover', 'popoverForeground', 'primary', 'primaryForeground',
  'secondary', 'secondaryForeground', 'muted', 'mutedForeground', 'accent', 'accentForeground', 'destructive', 'border', 'input', 'ring',
] as const;
export const SIDEBAR_COLORS = [
  'sidebar', 'sidebarForeground', 'sidebarPrimary', 'sidebarPrimaryForeground', 'sidebarAccent', 'sidebarAccentForeground', 'sidebarBorder', 'sidebarRing',
] as const;
/** Missing sidebar tokens are filled from these (documented in the brief). */
const SIDEBAR_FALLBACK: Record<string, string> = {
  sidebar: 'background', sidebarForeground: 'foreground', sidebarPrimary: 'primary', sidebarPrimaryForeground: 'primaryForeground',
  sidebarAccent: 'accent', sidebarAccentForeground: 'accentForeground', sidebarBorder: 'border', sidebarRing: 'ring',
};

interface Pair { readonly fg: string; readonly bg: string; readonly min: number; readonly level: 'error' | 'warn' }
export const CONTRAST_PAIRS: readonly Pair[] = [
  { fg: 'foreground', bg: 'background', min: 4.5, level: 'error' },
  { fg: 'cardForeground', bg: 'card', min: 4.5, level: 'error' },
  { fg: 'popoverForeground', bg: 'popover', min: 4.5, level: 'error' },
  { fg: 'primaryForeground', bg: 'primary', min: 4.5, level: 'error' },
  { fg: 'secondaryForeground', bg: 'secondary', min: 4.5, level: 'error' },
  { fg: 'mutedForeground', bg: 'muted', min: 4.5, level: 'error' },
  { fg: 'mutedForeground', bg: 'background', min: 4.5, level: 'error' },
  { fg: 'accentForeground', bg: 'accent', min: 4.5, level: 'error' },
  { fg: 'destructive', bg: 'background', min: 3, level: 'error' },
  { fg: 'ring', bg: 'background', min: 3, level: 'error' },
  { fg: 'input', bg: 'background', min: 3, level: 'warn' },
];

export interface Problem { readonly level: 'error' | 'warn'; readonly mode: 'light' | 'dark' | 'all'; readonly message: string }

export function validateTokens(t: Tokens): Problem[] {
  const out: Problem[] = [];
  for (const mode of ['light', 'dark'] as const) {
    const c = t.color[mode];
    if (!c) { out.push({ level: 'error', mode, message: `Missing the whole "${mode}" color set` }); continue; }
    for (const k of REQUIRED_COLORS) if (!(k in c)) out.push({ level: 'error', mode, message: `Missing color "${k}"` });
    const ok = new Set<string>();
    for (const [k, v] of Object.entries(c)) {
      try { parseColor(v); ok.add(k); } catch (e) { out.push({ level: 'error', mode, message: `Color "${k}": ${(e as Error).message}` }); }
    }
    for (const k of ok) if (isYellow(c[k]!)) out.push({ level: 'error', mode, message: `Yellow is not allowed: "${k}" = ${c[k]}` });
    for (const p of CONTRAST_PAIRS) {
      if (!ok.has(p.fg) || !ok.has(p.bg)) continue;
      const r = contrastRatio(c[p.fg]!, c[p.bg]!);
      if (r < p.min) out.push({ level: p.level, mode, message: `Contrast ${p.fg} on ${p.bg} is ${r.toFixed(2)}:1, needs ${p.min}:1` });
    }
  }
  if (!t.radius || typeof t.radius['lg'] !== 'number') out.push({ level: 'error', mode: 'all', message: 'radius.lg is required (it becomes the shadcn base --radius)' });
  for (const [k, v] of Object.entries(t.radius ?? {})) if (!Number.isFinite(v) || v < 0) out.push({ level: 'error', mode: 'all', message: `radius.${k} must be a number of 0 or more` });
  for (const [k, v] of Object.entries(t.fontSize ?? {})) if (!Number.isFinite(v) || v <= 0) out.push({ level: 'error', mode: 'all', message: `fontSize.${k} must be above 0` });
  if (t.color.light && t.color.dark) {
    const a = new Set(Object.keys(t.color.light)), b = new Set(Object.keys(t.color.dark));
    for (const k of a) if (!b.has(k)) out.push({ level: 'error', mode: 'dark', message: `Color "${k}" exists in light but not in dark` });
    for (const k of b) if (!a.has(k)) out.push({ level: 'error', mode: 'light', message: `Color "${k}" exists in dark but not in light` });
  }
  return out;
}

// ───────── CSS output ─────────
export const kebab = (s: string): string => s.replace(/([a-z])([A-Z0-9])/g, '$1-$2').replace(/([0-9])([A-Z])/g, '$1-$2').toLowerCase();
export const rem = (px: number): string => (px === 0 ? '0' : `${+(px / 16).toFixed(4)}rem`);
const RADIUS_KEYS = ['sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', 'card', 'dialog', 'pill'] as const;

function colorLines(c: ColorMap): string[] {
  const all: ColorMap = { ...c };
  for (const k of SIDEBAR_COLORS) if (!(k in all)) all[k] = c[SIDEBAR_FALLBACK[k]!]!;
  const core = [...REQUIRED_COLORS, ...SIDEBAR_COLORS].filter(k => k in all);
  const extra = Object.keys(all).filter(k => !(core as string[]).includes(k)).sort();
  return [...core, ...extra].map(k => `--${kebab(k)}: ${formatOklch(all[k]!)};`);
}
const block = (sel: string, lines: readonly string[]): string => `${sel} {\n${lines.map(l => `  ${l}`).join('\n')}\n}\n`;

/** The whole generated stylesheet. Throws if the tokens have any error (warnings are allowed). */
export function generateCss(t: Tokens): string {
  const errs = validateTokens(t).filter(p => p.level === 'error');
  if (errs.length) throw new Error('Tokens are not valid:\n' + errs.map(e => `- [${e.mode}] ${e.message}`).join('\n'));
  const radii = RADIUS_KEYS.filter(k => typeof t.radius[k] === 'number');
  const rootLines = [`--radius: ${rem(t.radius['lg']!)};`, ...radii.map(k => `--r-${k}: ${rem(t.radius[k]!)};`), ...colorLines(t.color.light)];
  const names = [...REQUIRED_COLORS, ...SIDEBAR_COLORS, ...Object.keys(t.color.light).filter(k => ![...REQUIRED_COLORS, ...SIDEBAR_COLORS].includes(k as never)).sort()];
  const inline = [
    ...names.map(k => `--color-${kebab(k)}: var(--${kebab(k)});`),
    ...radii.map(k => `--radius-${k === 'pill' ? 'pill' : k}: var(--r-${k});`),
  ];
  const plain: string[] = [];
  for (const [k, v] of Object.entries(t.fontFamily ?? {})) plain.push(`--font-${kebab(k)}: ${v.map(f => (/\s/.test(f) && !/^["']/.test(f) ? `"${f}"` : f)).join(', ')};`);
  for (const [k, v] of Object.entries(t.fontSize ?? {})) plain.push(`--text-${kebab(k)}: ${rem(v)};`);
  for (const [k, v] of Object.entries(t.shadow ?? {})) plain.push(`--shadow-${kebab(k)}: ${v};`);
  // The shell changes at these widths (same numbers as the app-shell table). Tailwind v4 reads --breakpoint-*.
  plain.push('--breakpoint-sm: 37.5rem;', '--breakpoint-md: 56.25rem;', '--breakpoint-lg: 75rem;', '--breakpoint-xl: 96rem;');
  const square = [...radii.map(k => `--r-${k}: 0;`), '--radius: 0;'];
  return [
    '/* GENERATED from tokens.json by tokens-build. Do not edit by hand: CI fails if this file drifts. */\n',
    block(':root', rootLines),
    block('.dark', colorLines(t.color.dark)),
    block('.nb-square', square),
    block('@theme inline', inline),
    block('@theme', plain),
  ].join('\n');
}

// ───────── drift check ─────────
export type Blocks = Record<string, Record<string, string>>;
/** Reads a flat stylesheet like the generated one: `selector { --name: value; … }`. */
export function parseBlocks(css: string): Blocks {
  const out: Blocks = {};
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stripped))) {
    const sel = m[1]!.trim();
    const vars = (out[sel] ??= {});
    for (const d of m[2]!.split(';')) {
      const i = d.indexOf(':');
      if (i > 0) vars[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
  }
  return out;
}
export interface Drift { readonly selector: string; readonly name: string; readonly expected: string | null; readonly actual: string | null }
/** Compare the stylesheet in the repo with what the tokens generate. Empty list = in sync. */
export function diffCss(expectedCss: string, actualCss: string): Drift[] {
  const e = parseBlocks(expectedCss), a = parseBlocks(actualCss), out: Drift[] = [];
  for (const sel of new Set([...Object.keys(e), ...Object.keys(a)])) {
    const ev = e[sel] ?? {}, av = a[sel] ?? {};
    for (const name of new Set([...Object.keys(ev), ...Object.keys(av)])) {
      const x = ev[name] ?? null, y = av[name] ?? null;
      if (x !== y) out.push({ selector: sel, name, expected: x, actual: y });
    }
  }
  return out;
}
