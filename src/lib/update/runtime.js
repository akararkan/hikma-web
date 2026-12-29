/* =========================================================
   The one web updater of this page, wired to the real browser. Everything testable lives in updateWeb.js; this file only
   reads the build constants and plugs in the real fetch, storage, visibility, busy registry and draft savers.
   __APP_BUILD_NUMBER__ is defined by vite.config.js at build time (the same number written to dist/version.json). It does
   not exist under `vite dev`, and a development build never prompts.
   ========================================================= */
import { createWebUpdater } from './updateWeb.js'
import { isBusy, saveAllDrafts, subscribeBusy } from './busy.js'

/* eslint-disable no-undef */
const injected = typeof __APP_BUILD_NUMBER__ === 'number' ? __APP_BUILD_NUMBER__ : null
/* eslint-enable no-undef */

export const RUNNING_BUILD = injected
export const IS_DEV_BUILD = !!import.meta.env?.DEV

let updater = null

export function webUpdater() {
  if (updater) return updater
  updater = createWebUpdater({
    current: RUNNING_BUILD,
    devBuild: IS_DEV_BUILD,
    isBusy: () => isBusy(),
    saveDrafts: () => saveAllDrafts(),
    events: {
      on(name, fn) {
        if (name !== 'visibility' || typeof document === 'undefined') return () => {}
        document.addEventListener('visibilitychange', fn)
        // a change in what is busy can release a waiting prompt (a recording ended, a send finished)
        const off = subscribeBusy(fn)
        return () => { document.removeEventListener('visibilitychange', fn); off() }
      },
    },
  })
  return updater
}
