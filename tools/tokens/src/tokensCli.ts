// tokensCli.ts — thin Node wrapper. Build:  node out/tokensCli.js build tokens.json src/styles/tokens.generated.css
//                                   Check:  node out/tokensCli.js check tokens.json src/styles/tokens.generated.css   (CI)
import { readFileSync, writeFileSync } from 'node:fs';
import { diffCss, generateCss, validateTokens, type Tokens } from './designTokens.js';

function main(argv: readonly string[]): number {
  const [cmd, tokensPath, cssPath] = argv;
  if ((cmd !== 'build' && cmd !== 'check' && cmd !== 'validate') || !tokensPath || (cmd !== 'validate' && !cssPath)) {
    console.error('usage: tokensCli build|check <tokens.json> <out.css>   |   tokensCli validate <tokens.json>');
    return 2;
  }
  const tokens = JSON.parse(readFileSync(tokensPath, 'utf8')) as Tokens;
  const problems = validateTokens(tokens);
  for (const p of problems) console.error(`${p.level.toUpperCase()} [${p.mode}] ${p.message}`);
  if (problems.some(p => p.level === 'error')) return 1;
  if (cmd === 'validate') return 0;
  const css = generateCss(tokens);
  if (cmd === 'build') { writeFileSync(cssPath!, css); console.log(`wrote ${cssPath}`); return 0; }
  const drift = diffCss(css, readFileSync(cssPath!, 'utf8'));
  for (const d of drift) console.error(`DRIFT ${d.selector} ${d.name}: expected ${d.expected ?? '(none)'} but found ${d.actual ?? '(none)'}`);
  return drift.length ? 1 : 0;
}
process.exitCode = main(process.argv.slice(2));
