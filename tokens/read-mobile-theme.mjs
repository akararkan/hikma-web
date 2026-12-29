/* =========================================================
   Reads the design tokens out of the MOBILE app's theme files.

   The mobile theme (nibras-mobile/src/shared/theme/{tokens,colors}.ts) is the
   source of truth for the design system (web-port brief §3: "the real values
   come from the mobile theme"). The two apps live in separate repositories, so
   the web keeps a checked-in snapshot of those values (mobile-theme.json) and
   a test that fails when the snapshot and the mobile files disagree.

   This module only READS. It never writes into the mobile repository.

   How: the two files are plain TypeScript object literals. They are compiled
   with the mobile repo's own `typescript` (so the web gains no dependency) and
   evaluated in an empty sandbox whose only import, `react-native`, is a stub.
   ========================================================= */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const HERE = dirname(fileURLToPath(import.meta.url))

/** Where the mobile repository is expected: `NIBRAS_MOBILE_DIR`, else a sibling folder of this repo. */
export function mobileRoot() {
  return resolve(process.env.NIBRAS_MOBILE_DIR || join(HERE, '..', '..', 'nibras-mobile'))
}

export const MOBILE_THEME_FILES = ['src/shared/theme/tokens.ts', 'src/shared/theme/colors.ts']

function evaluate(ts, file) {
  const js = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: file,
  }).outputText
  const module = { exports: {} }
  const stub = (name) => {
    if (name === 'react-native') return { StyleSheet: { hairlineWidth: 1 } }
    throw new Error(`${file} imports "${name}", which the token reader does not know how to stub`)
  }
  vm.runInNewContext(js, { module, exports: module.exports, require: stub }, { filename: file })
  return module.exports
}

/**
 * @returns the mobile theme as plain data, or `null` when the mobile repository (or its TypeScript) is not on this
 *          machine — callers treat that as "cannot check", never as "matches".
 */
export function readMobileTheme(root = mobileRoot()) {
  const files = MOBILE_THEME_FILES.map(f => join(root, f))
  if (!files.every(existsSync)) return null
  let ts
  try { ts = createRequire(join(root, 'package.json'))('typescript') } catch { return null }
  const t = evaluate(ts, files[0])
  const c = evaluate(ts, files[1])
  const plain = (v) => JSON.parse(JSON.stringify(v))
  const { scheme: _l, ...light } = c.lightPalette
  const { scheme: _d, ...dark } = c.darkPalette
  return plain({
    color: { light, dark },
    ramp: t.ramp,
    space: t.space,
    radius: t.radius,
    type: t.type,
    readingType: t.readingType,
    motion: t.motion,
    layout: { screenPadding: t.layout.screenPadding, cardGap: t.layout.cardGap, listGap: t.layout.listGap, avatar: t.layout.avatar, tapTarget: t.layout.tapTarget, maxContentWidth: t.layout.maxContentWidth },
    alpha: t.alpha,
  })
}
