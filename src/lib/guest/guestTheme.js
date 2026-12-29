/* The visitor's theme choice, kept on this device only (`ika_guest_theme`) and painted with the shared applyPrefs. */
import { applyPrefs } from '../prefs.js'

export const THEME_KEY = 'ika_guest_theme'
export const THEMES = ['LIGHT', 'DARK', 'SYSTEM']
export const readGuestTheme = () => { try { const v = localStorage.getItem(THEME_KEY); return THEMES.includes(v) ? v : 'SYSTEM' } catch { return 'SYSTEM' } }
export const saveGuestTheme = (v) => { try { localStorage.setItem(THEME_KEY, v) } catch { /* private mode: still applies for this page */ } }
export const applyGuestTheme = () => applyPrefs({ appearance: { theme: readGuestTheme() } })
