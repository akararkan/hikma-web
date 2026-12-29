/* =========================================================
   The small "open the app" banner for visitors (docs/guest/BRIEF.md 4.7): rules, with no React so tests can run them.

     · only for a visitor (no session) on a mobile-width browser;
     · small and dismissible, never a full-page interstitial, never over the content (the component sits in the page flow);
     · the dismissal is remembered in localStorage for 30 days (a private-mode browser simply sees it again next visit);
     · the link is the Universal Link of the item that is open: the page's own https address in the rules' canonical form
       (/reels/:id, /p/:id, /u/:username, /tags/:tag). Where the app is installed and associated with the site
       (docs/guest/UNIVERSAL_LINKS.md) the system opens the app on that item; otherwise the web page opens. Nothing else is encoded in it
       (no focus, no query, no fragment, no id of the visitor).
   ========================================================= */
import { returnToFor } from './paths.js'

export const BANNER_KEY = 'ika_guest_banner'
export const BANNER_TTL_MS = 30 * 24 * 60 * 60 * 1000

/** Show it? `dismissedAt` is the stored time or null. */
export const showBanner = ({ signedIn, narrow, dismissedAt, now }) => !signedIn && !!narrow && !isDismissed(dismissedAt, now)

export const isDismissed = (dismissedAt, now) => Number.isFinite(dismissedAt) && now - dismissedAt >= 0 && now - dismissedAt < BANNER_TTL_MS

export function readDismissed(storage) {
  try { const n = Number(storage?.getItem(BANNER_KEY)); return Number.isFinite(n) && n > 0 ? n : null } catch { return null }
}
export function rememberDismissed(storage, now) {
  try { storage?.setItem(BANNER_KEY, String(now)) } catch { /* private mode */ }
}

/** The Universal Link for the open page, or null when the origin is not a plain https/http origin. */
export function universalLinkFor(origin, pathname) {
  if (typeof origin !== 'string' || !/^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(origin)) return null
  return origin + returnToFor(pathname, '')
}
