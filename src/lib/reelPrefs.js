/* =========================================================
   Reels viewer preferences, remembered in localStorage.

   · muted       Web autoplay starts MUTED until the reader acts (spec §6 — browsers block loud autoplay anyway). Once
                 the reader unmutes, that choice is remembered; an explicit mute is remembered too.
   · autoScroll  Advance to the next reel when one ends. Default OFF (reels loop).
   · quality     'auto' (adaptive) or 'saver' (Data saver: the lowest rendition, smaller preloads).
   · captions    'auto' (show the reader's UI-language track when the reel has one) or 'off'.
   Playback speed is per session on purpose — a 2× left on from yesterday is a surprise, not a preference.
   ========================================================= */

const KEYS = {
  muted: 'ika_reels_muted',
  autoScroll: 'ika_reels_autoscroll',
  quality: 'ika_reels_quality',
  captions: 'ika_reels_captions',
}

function read(key) { try { return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null } catch { return null } }
function write(key, v) { try { if (v == null) localStorage.removeItem(key); else localStorage.setItem(key, String(v)) } catch { /* private mode */ } }

/** true unless the reader explicitly unmuted before. */
export const getReelsMuted = () => read(KEYS.muted) !== '0'
export const setReelsMuted = (muted) => write(KEYS.muted, muted ? '1' : '0')

export const getAutoScroll = () => read(KEYS.autoScroll) === '1'
export const setAutoScroll = (on) => write(KEYS.autoScroll, on ? '1' : '0')

export const getQuality = () => (read(KEYS.quality) === 'saver' ? 'saver' : 'auto')
export const setQuality = (q) => write(KEYS.quality, q === 'saver' ? 'saver' : 'auto')

export const getCaptionsPref = () => (read(KEYS.captions) === 'off' ? 'off' : 'auto')
export const setCaptionsPref = (v) => write(KEYS.captions, v === 'off' ? 'off' : 'auto')

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]
