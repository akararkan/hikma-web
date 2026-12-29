/* Lock-screen / notification-shade controls for voice playback (Media Session API). Optional everywhere: a browser
   without it simply gets no controls. `audio` is the playing <audio> element. */

/** Pure: the metadata + the actions to register, so it can be unit-tested without a DOM. */
export function voiceSessionPlan({ senderName, durationMs } = {}) {
  const who = String(senderName || '').trim()
  return {
    metadata: { title: who ? `Voice message from ${who}` : 'Voice message', artist: 'Nibras', album: 'Chat' },
    actions: ['play', 'pause', 'seekbackward', 'seekforward', 'seekto', 'stop'],
    seekSeconds: 10,
    durationSeconds: Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 1000 : null,
  }
}

export function attachVoiceSession(audio, opts) {
  try {
    const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : null
    if (!ms || !audio) return
    const plan = voiceSessionPlan(opts)
    if (typeof MediaMetadata === 'function') ms.metadata = new MediaMetadata(plan.metadata)
    const set = (name, fn) => { try { ms.setActionHandler(name, fn) } catch { /* unsupported action */ } }
    set('play', () => audio.play().catch(() => {}))
    set('pause', () => audio.pause())
    set('stop', () => audio.pause())
    set('seekbackward', () => { audio.currentTime = Math.max(0, audio.currentTime - plan.seekSeconds) })
    set('seekforward', () => { audio.currentTime = audio.currentTime + plan.seekSeconds })
    set('seekto', (d) => { if (Number.isFinite(d?.seekTime)) audio.currentTime = d.seekTime })
  } catch { /* controls are a courtesy */ }
}
