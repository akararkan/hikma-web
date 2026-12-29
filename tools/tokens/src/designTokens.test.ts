import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  parseColor, toOklch, formatOklch, contrastRatio, composite, isYellow, validateTokens, generateCss, parseBlocks, diffCss, kebab, rem,
  REQUIRED_COLORS, SIDEBAR_COLORS, type Tokens,
} from './designTokens.js';

const near = (a: number, b: number, eps: number): void => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const sample = (): Tokens => JSON.parse(readFileSync(join(__dirname, '..', 'tokens.sample.json'), 'utf8')) as Tokens;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

// ── parsing ──
test('parseColor: every accepted form', () => {
  assert.deepEqual(parseColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseColor('#0F0'), { r: 0, g: 255, b: 0, a: 1 });
  assert.deepEqual(parseColor('#002147'), { r: 0, g: 33, b: 71, a: 1 });
  assert.deepEqual(parseColor('#ffffff1a'), { r: 255, g: 255, b: 255, a: 26 / 255 });
  assert.deepEqual(parseColor('#f008'), { r: 255, g: 0, b: 0, a: 0x88 / 255 });
  assert.deepEqual(parseColor('rgb(1, 2, 3)'), { r: 1, g: 2, b: 3, a: 1 });
  assert.deepEqual(parseColor(' rgba(10,20,30,0.5) '), { r: 10, g: 20, b: 30, a: 0.5 });
});
test('parseColor: refuses everything else', () => {
  for (const bad of ['', 'red', '#12', '#12345', '#gggggg', 'rgb(300,0,0)', 'rgba(0,0,0,2)', 'hsl(0 0% 0%)', 'oklch(1 0 0)', 'rgb(1 2 3)'])
    assert.throws(() => parseColor(bad), /Use #rgb|out of range/, bad);
});

// ── OKLCH values from the CSS Color 4 / Ottosson reference ──
test('toOklch matches reference values', () => {
  const w = toOklch('#fff'); near(w.l, 1, 0.001); assert.equal(w.c, 0);
  const k = toOklch('#000'); assert.equal(k.l, 0); assert.equal(k.c, 0);
  const r = toOklch('#f00'); near(r.l, 0.628, 0.001); near(r.c, 0.258, 0.001); near(r.h, 29.23, 0.05);
  const g = toOklch('#0f0'); near(g.l, 0.866, 0.001); near(g.c, 0.295, 0.001); near(g.h, 142.5, 0.1);
  const b = toOklch('#00f'); near(b.l, 0.452, 0.001); near(b.c, 0.313, 0.001); near(b.h, 264.05, 0.1);
});
test('grays have zero chroma and zero hue', () => {
  for (const c of ['#111', '#777777', '#eee']) { const o = toOklch(c); assert.equal(o.c, 0); assert.equal(o.h, 0); }
  near(toOklch('#777777').l, 0.569, 0.002);
});
test('formatOklch: shadcn shape, trimmed numbers, alpha as percent', () => {
  assert.equal(formatOklch('#ffffff'), 'oklch(1 0 0)');
  assert.equal(formatOklch('#000000'), 'oklch(0 0 0)');
  assert.equal(formatOklch('#ff0000'), 'oklch(0.628 0.258 29.234)');
  assert.equal(formatOklch('#ffffff1a'), 'oklch(1 0 0 / 10.2%)');
  assert.equal(formatOklch('rgba(255,255,255,0.1)'), 'oklch(1 0 0 / 10%)');
  assert.equal(formatOklch('rgba(0,0,0,0.5)'), 'oklch(0 0 0 / 50%)');
});

// ── contrast ──
test('contrastRatio: WCAG reference points', () => {
  near(contrastRatio('#000', '#fff'), 21, 0.001);
  near(contrastRatio('#fff', '#000'), 21, 0.001);
  near(contrastRatio('#fff', '#fff'), 1, 0.001);
  near(contrastRatio('#767676', '#fff'), 4.54, 0.01);       // the well-known smallest gray that passes 4.5:1 on white
  near(contrastRatio('#777777', '#fff'), 4.48, 0.01);
});
test('contrastRatio: transparent text and transparent backgrounds are mixed first', () => {
  near(contrastRatio('rgba(0,0,0,0.5)', '#fff'), contrastRatio('#808080', '#fff'), 0.05);
  assert.ok(contrastRatio('#00000020', '#fff') < 1.5);
  const mixed = composite({ r: 0, g: 0, b: 0, a: 0.5 }, { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual([mixed.r, mixed.g, mixed.b], [127.5, 127.5, 127.5]);
  // a transparent background is judged on white
  near(contrastRatio('#000', '#ffffff00'), 21, 0.001);
});

// ── the no-yellow rule ──
test('isYellow: yellows, golds, ambers and mustards are caught', () => {
  for (const c of ['#FFD700', '#FFEB3B', '#FFC107', '#FFB300', '#ffff00', '#B8860B', '#C9A227', '#808000', '#BDB76B'])
    assert.equal(isYellow(c), true, c);
});
test('isYellow: navy, blues, reds, greens, oranges, grays and creams are fine', () => {
  for (const c of ['#002147', '#0B2A5B', '#1d7bf2', '#e0245e', '#c4163f', '#15803d', '#84CC16', '#FF6A00', '#FF9800', '#777', '#fff', '#000', '#F5F0E6', '#0d9488'])
    assert.equal(isYellow(c), false, c);
});
test('isYellow: a fully transparent yellow does not count', () => assert.equal(isYellow('#ffd70000'), false));

// ── validation ──
test('sample tokens are valid (no errors)', () => {
  const errs = validateTokens(sample()).filter(p => p.level === 'error');
  assert.deepEqual(errs, []);
});
test('missing required color is reported per mode', () => {
  for (const k of REQUIRED_COLORS) {
    const t = clone(sample()); delete (t.color.light as Record<string, string>)[k]; delete (t.color.dark as Record<string, string>)[k];
    const m = validateTokens(t).filter(p => p.message === `Missing color "${k}"`);
    assert.equal(m.length, 2, k);
  }
});
test('invalid color text is an error and does not crash', () => {
  const t = clone(sample()); (t.color.light as Record<string, string>)['primary'] = 'navy';
  const p = validateTokens(t).filter(x => x.level === 'error' && x.message.startsWith('Color "primary"'));
  assert.equal(p.length, 1);
});
test('yellow anywhere (even an extra color) is an error, in either mode', () => {
  const a = clone(sample()); (a.color.dark as Record<string, string>)['like'] = '#FFD700'; (a.color.light as Record<string, string>)['star'] = '#ffc107'; (a.color.dark as Record<string, string>)['star'] = '#8fb4e8';
  const p = validateTokens(a).filter(x => x.message.startsWith('Yellow'));
  assert.equal(p.length, 2);
  assert.deepEqual(p.map(x => x.mode).sort(), ['dark', 'light']);
});
test('contrast failures are errors, input border is only a warning', () => {
  const t = clone(sample()); (t.color.light as Record<string, string>)['mutedForeground'] = '#aab2bd'; (t.color.light as Record<string, string>)['input'] = '#e5e7eb';
  const p = validateTokens(t);
  assert.ok(p.some(x => x.level === 'error' && x.message.startsWith('Contrast mutedForeground on muted')));
  assert.ok(p.some(x => x.level === 'error' && x.message.startsWith('Contrast mutedForeground on background')));
  assert.ok(p.some(x => x.level === 'warn' && x.message.startsWith('Contrast input on background')));
  assert.ok(!p.some(x => x.level === 'error' && x.message.startsWith('Contrast input')));
});
test('contrast is checked in dark mode too', () => {
  const t = clone(sample()); (t.color.dark as Record<string, string>)['primaryForeground'] = '#8fb4e8';
  assert.ok(validateTokens(t).some(x => x.mode === 'dark' && x.message.startsWith('Contrast primaryForeground on primary')));
});
test('a color present in only one mode is an error', () => {
  const t = clone(sample()); delete (t.color.dark as Record<string, string>)['like'];
  assert.ok(validateTokens(t).some(x => x.message === 'Color "like" exists in light but not in dark'));
});
test('radius.lg is required; negative or bad numbers are errors', () => {
  const a = clone(sample()); delete (a.radius as Record<string, number>)['lg'];
  assert.ok(validateTokens(a).some(x => x.message.startsWith('radius.lg is required')));
  const b = clone(sample()); (b.radius as Record<string, number>)['md'] = -1;
  assert.ok(validateTokens(b).some(x => x.message.startsWith('radius.md')));
  const c = clone(sample()); (c.fontSize as Record<string, number>)['sm'] = 0;
  assert.ok(validateTokens(c).some(x => x.message.startsWith('fontSize.sm')));
});

// ── generated CSS ──
test('kebab and rem helpers', () => {
  assert.equal(kebab('cardForeground'), 'card-foreground');
  assert.equal(kebab('sidebarPrimaryForeground'), 'sidebar-primary-foreground');
  assert.equal(kebab('chart1'), 'chart-1');
  assert.equal(rem(16), '1rem'); assert.equal(rem(14), '0.875rem'); assert.equal(rem(0), '0'); assert.equal(rem(999), '62.4375rem');
});
test('generateCss: blocks, variable names and values', () => {
  const css = generateCss(sample());
  const b = parseBlocks(css);
  assert.deepEqual(Object.keys(b), [':root', '.dark', '.nb-square', '@theme inline', '@theme']);
  const root = b[':root']!, dark = b['.dark']!;
  assert.equal(root['--radius'], '0.875rem');
  assert.equal(root['--r-sm'], '0.375rem'); assert.equal(root['--r-md'], '0.625rem'); assert.equal(root['--r-lg'], '0.875rem'); assert.equal(root['--r-xl'], '1.25rem');
  assert.equal(root['--background'], 'oklch(1 0 0)');
  assert.equal(root['--primary'], formatOklch('#002147'));
  assert.equal(dark['--primary'], formatOklch('#8fb4e8'));
  assert.equal(root['--border'], formatOklch('#0f172214'));
  assert.ok(root['--border']!.includes('/'));
  for (const k of REQUIRED_COLORS) { assert.ok(`--${kebab(k)}` in root, k); assert.ok(`--${kebab(k)}` in dark, k); }
  for (const k of ['like', 'verified', 'success']) assert.ok(`--${k}` in root && `--${k}` in dark, k);
});
test('generateCss: sidebar tokens are filled from the core tokens when missing, kept when given', () => {
  const css = parseBlocks(generateCss(sample()));
  assert.equal(css[':root']!['--sidebar'], css[':root']!['--background']);
  assert.equal(css[':root']!['--sidebar-primary'], css[':root']!['--primary']);
  assert.equal(css['.dark']!['--sidebar-border'], css['.dark']!['--border']);
  const t = clone(sample()); (t.color.light as Record<string, string>)['sidebar'] = '#f3f5f8'; (t.color.dark as Record<string, string>)['sidebar'] = '#10161d';
  const c2 = parseBlocks(generateCss(t));
  assert.equal(c2[':root']!['--sidebar'], formatOklch('#f3f5f8'));
  assert.equal(c2['.dark']!['--sidebar'], formatOklch('#10161d'));
  assert.equal(SIDEBAR_COLORS.length, 8);
});
test('generateCss: @theme inline maps every color and radius to a runtime variable', () => {
  const b = parseBlocks(generateCss(sample()));
  const inl = b['@theme inline']!;
  assert.equal(inl['--color-background'], 'var(--background)');
  assert.equal(inl['--color-card-foreground'], 'var(--card-foreground)');
  assert.equal(inl['--color-sidebar-primary-foreground'], 'var(--sidebar-primary-foreground)');
  assert.equal(inl['--color-like'], 'var(--like)');
  assert.equal(inl['--radius-md'], 'var(--r-md)');
  assert.equal(inl['--radius-pill'], 'var(--r-pill)');
  assert.ok(!('--radius-2xl' in inl));                       // only the sizes the app really has
});
test('generateCss: .nb-square zeroes every radius (the chat rule: no rounded corners)', () => {
  const sq = parseBlocks(generateCss(sample()))['.nb-square']!;
  for (const k of ['--radius', '--r-sm', '--r-md', '--r-lg', '--r-xl', '--r-pill']) assert.equal(sq[k], '0', k);
});
test('generateCss: fonts, text sizes, shadows and breakpoints', () => {
  const t = parseBlocks(generateCss(sample()))['@theme']!;
  assert.equal(t['--font-sans'], 'Inter, "Noto Sans Arabic", system-ui, sans-serif');
  assert.equal(t['--text-sm'], '0.875rem');
  assert.equal(t['--shadow-md'], '0 4px 12px -2px rgb(0 0 0 / 0.10)');
  assert.deepEqual([t['--breakpoint-sm'], t['--breakpoint-md'], t['--breakpoint-lg'], t['--breakpoint-xl']], ['37.5rem', '56.25rem', '75rem', '96rem']);
});
test('generateCss is deterministic and refuses invalid tokens', () => {
  assert.equal(generateCss(sample()), generateCss(clone(sample())));
  const t = clone(sample()); (t.color.light as Record<string, string>)['primary'] = '#FFD700';
  assert.throws(() => generateCss(t), /Yellow is not allowed/);
  const u = clone(sample()); (u.color.dark as Record<string, string>)['foreground'] = '#222222';
  assert.throws(() => generateCss(u), /Contrast foreground on background/);
});
test('warnings do not block generation', () => {
  const t = clone(sample()); (t.color.light as Record<string, string>)['input'] = '#e5e7eb';
  assert.doesNotThrow(() => generateCss(t));
});

// ── drift check ──
test('parseBlocks ignores comments and reads flat blocks', () => {
  const b = parseBlocks('/* hi */ :root { --a: 1; --b: oklch(1 0 0 / 10%); }\n.dark { --a: 2 }');
  assert.deepEqual(b, { ':root': { '--a': '1', '--b': 'oklch(1 0 0 / 10%)' }, '.dark': { '--a': '2' } });
});
test('diffCss: identical = no drift; any hand edit is found', () => {
  const css = generateCss(sample());
  assert.deepEqual(diffCss(css, css), []);
  assert.deepEqual(diffCss(css, '/* other comment */\n' + css.replace(/^\/\*.*\*\/\n/, '')), []);      // comments do not matter
  const edited = css.replace('--primary: oklch', '--primary: oklch(0.5 0.1 100) /*x*/ ; --old: oklch');
  const d = diffCss(css, edited);
  assert.ok(d.some(x => x.selector === ':root' && x.name === '--primary'));
  const removed = css.replace(/ {2}--like: [^;]*;\n/, '');
  assert.deepEqual(diffCss(css, removed).map(x => [x.selector, x.name, x.actual]), [[':root', '--like', null]]);
  const added = css.replace(':root {\n', ':root {\n  --extra: 1;\n');
  assert.deepEqual(diffCss(css, added).map(x => [x.name, x.expected]), [['--extra', null]]);
  const dark = css.replace('.dark {\n  --background: oklch', '.dark {\n  --background: oklch(0.9 0 0) ; --zz: oklch');
  assert.ok(diffCss(css, dark).some(x => x.selector === '.dark' && x.name === '--background'));
});
test('the default shadcn gray theme is detected as drift (the "generic look" bug)', () => {
  const defaults = ':root { --radius: 0.625rem; --background: oklch(1 0 0); --foreground: oklch(0.145 0 0); --primary: oklch(0.205 0 0); }';
  const d = diffCss(generateCss(sample()), defaults);
  assert.ok(d.some(x => x.name === '--primary' && x.actual === 'oklch(0.205 0 0)'));
  assert.ok(d.some(x => x.name === '--radius'));
});

// ── extra checks added after the first round of deliberate breaks ──
test('contrastRatio: dark colors and colored pairs (reference values)', () => {
  near(contrastRatio('#050505', '#000000'), 1.0304, 0.001);          // very dark values use the linear part of the sRGB curve
  near(contrastRatio('#ff0000', '#ffffff'), 4.0, 0.01);               // red on white
  near(contrastRatio('#0000ff', '#ffffff'), 8.59, 0.01);              // blue on white
  near(contrastRatio('#00ff00', '#000000'), 15.3, 0.05);              // green on black
});
test('contrastRatio: a transparent background is judged on white, whatever its own color', () => {
  near(contrastRatio('#000000', '#00000000'), 21, 0.001);
});
test('contrast between 3:1 and 4.5:1 is still an error for text pairs', () => {
  const t = clone(sample()); (t.color.light as Record<string, string>)['mutedForeground'] = '#8a94a0';
  const r = contrastRatio('#8a94a0', '#ffffff');
  assert.ok(r > 3 && r < 4.5, String(r));
  assert.ok(validateTokens(t).some(x => x.level === 'error' && x.message.startsWith('Contrast mutedForeground on background')));
});
test('diffCss: a whole extra block in the repo file is drift too', () => {
  const css = generateCss(sample());
  const d = diffCss(css, css + '\n.rogue { --x: 1; }\n');
  assert.deepEqual(d.map(x => [x.selector, x.name, x.expected]), [['.rogue', '--x', null]]);
});
test('contrastRatio: transparent text on a transparent background is mixed on white', () => {
  near(contrastRatio('rgba(0,0,0,0.5)', '#00000000'), contrastRatio('#808080', '#ffffff'), 0.05);
});
