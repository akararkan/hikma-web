import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

/* ONE stylesheet entry. globals.css sets the cascade-layer order (theme, base, legacy, components, utilities), loads
   the generated shadcn theme (design/tokens.json → tokens.generated.css) and pulls every pre-shadcn sheet in through
   styles/legacy.css, inside the `legacy` layer, in the order they always had. Tailwind utilities sit in a LATER layer,
   so a shadcn component is never restyled by an old element selector; old screens keep their look until ported. */
import './styles/globals.css'

import App from './App.jsx'
import { preloadRoute } from './lib/routePreload.js'
import { applyCachedPrefs } from './lib/prefs.js'
import { applyUiLang, onUiLangChange, uiLang, isRtlLang } from './lib/uiLang.js'
/* Mock mode parses a ~300 KB fixture on first use; warm it here so the opening
   screen does not flash a loader. No-ops when the flag is off. */
import { preloadMocks } from './mock/flag-boot.js'

/* Apply the last-known appearance/accessibility choices BEFORE the first
   paint, so a reload doesn't flash default sizing and then jump. The
   values are re-fetched from the server once the session is up (Layout). */
applyCachedPrefs()
/* The UI language (Settings → Appearance → Language) sets <html lang dir> before the first paint, and follows a
   change made in another tab. */
applyUiLang()
onUiLangChange(applyUiLang)
/* UI-W-022: the Arabic-script companion font is only requested when Arabic text first renders —
   which is after the feed data arrives — so its swap re-wrapped the first post and shifted the page
   (CLS ≈0.10 at 1440 in Arabic). For the right-to-left UI languages, start the download at boot so
   the face is ready before content paints. Best-effort; a failure just keeps the fallback. */
if (isRtlLang(uiLang()) && document.fonts?.load) {
  for (const w of [400, 500, 600, 700]) document.fonts.load(`${w} 16px "IBM Plex Sans Arabic"`, 'ا').catch(() => {})
}
preloadMocks()
/* Start the current route's code now, in parallel with the auth check (see lib/routePreload.js). */
try { preloadRoute(location.pathname, !!localStorage.getItem('ika_token')) } catch { /* storage blocked */ }

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
