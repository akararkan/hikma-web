/* =========================================================
   Chat media & location preferences — rendered inside the chat privacy panel.
   ---------------------------------------------------------
   · Auto-download per type (photos, voice, video, documents), separately for Wi-Fi and mobile data;
   · who can add me to groups (everyone / people I follow / nobody);
   · blur media from people I don't follow;
   · link previews on / off;
   · default voice playback speed (1× / 1.5× / 2×);
   · Live location: every share that is running, each with Stop, and Stop all (always available).
   Stored server-side (GET/PUT /api/v1/chat/settings), so they follow the account to every device.
   ========================================================= */
import React from 'react'
import { Icon, showToast } from '../ui.jsx'
import { Switch } from './Switch.jsx'
import { useChatPrefs } from './useChatPrefs.js'
import { useLiveShares } from './useLiveShares.js'
import { setMediaPref } from './mediaPrefs.js'
import * as live from './liveShare.js'
import { chatText } from '../../lib/chatMedia.js'
import { currentVideoLang } from '../../lib/videoLimit.js'
import { clockTime } from '../../lib/geo.js'

const TYPES = [['photos', 'Photos'], ['voice', 'Voice messages'], ['video', 'Videos'], ['document', 'Documents']]
const WHO = [['EVERYONE', 'Everyone'], ['FRIENDS', 'People I follow'], ['NOBODY', 'Nobody']]
const SPEEDS = [1, 1.5, 2]

export function ChatMediaPrefs() {
  const { prefs, update } = useChatPrefs()
  const shares = useLiveShares()
  const lang = currentVideoLang()
  const [busy, setBusy] = React.useState(null)

  const save = async (key, patch) => {
    setBusy(key)
    try { await update(patch) } catch { /* the store rolled back and toasted */ } finally { setBusy(null) }
  }

  return (
    <>
      <div className="ci-label cp-label">Automatic downloads</div>
      <p className="ch-search-hint">Choose what is downloaded without asking. Documents are never opened automatically.</p>
      <div className="cp-grid" role="table" aria-label="Automatic downloads">
        <div className="cp-gh" role="row"><span role="columnheader"/><span role="columnheader">Wi-Fi</span><span role="columnheader">Mobile data</span></div>
        {TYPES.map(([k, label]) => (
          <div className="cp-gr" role="row" key={k}>
            <span role="rowheader">{label}</span>
            <Switch on={!!prefs.autodownload[k]?.wifi} label={`${label} on Wi-Fi`} disabled={busy === `ad-${k}`}
              onChange={(v) => save(`ad-${k}`, { autodownload: { [k]: { wifi: v } } })}/>
            <Switch on={!!prefs.autodownload[k]?.mobile} label={`${label} on mobile data`} disabled={busy === `ad-${k}`}
              onChange={(v) => save(`ad-${k}`, { autodownload: { [k]: { mobile: v } } })}/>
          </div>
        ))}
      </div>

      <div className="ci-row">
        <Icon name="eyeoff"/>
        <div className="ci-row-body">
          <div className="ci-row-title">{chatText('chat.settings.blur_unknown', {}, lang)}</div>
          <div className="ci-row-sub">Tap a hidden photo or video to view it.</div>
        </div>
        <Switch on={prefs.blurUnknownMedia} label="Blur media from people I don't follow" disabled={busy === 'blur'}
          onChange={(v) => save('blur', { blurUnknownMedia: v })}/>
      </div>

      <div className="ci-row">
        <Icon name="link"/>
        <div className="ci-row-body">
          <div className="ci-row-title">Link previews</div>
          <div className="ci-row-sub">Nibras fetches the page for you. Turning this off also stops your messages from being previewed for you.</div>
        </div>
        <Switch on={prefs.linkPreviews} label="Link previews" disabled={busy === 'lp'} onChange={(v) => save('lp', { linkPreviews: v })}/>
      </div>

      <div className="ci-row">
        <Icon name="users"/>
        <div className="ci-row-body">
          <div className="ci-row-title">Who can add me to groups</div>
          <div className="ci-row-sub">Anyone else sends you an invitation you can accept or decline.</div>
        </div>
        <select className="ci-select" aria-label="Who can add me to groups" value={prefs.whoCanAddMe} disabled={busy === 'who'}
          onChange={(e) => save('who', { whoCanAddMe: e.target.value })}>
          {WHO.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>

      <div className="ci-row">
        <Icon name="speed"/>
        <div className="ci-row-body"><div className="ci-row-title">Default voice speed</div></div>
        <select className="ci-select" aria-label="Default voice playback speed" value={String(prefs.voiceSpeed)} disabled={busy === 'vs'}
          onChange={async (e) => {
            const v = Number(e.target.value)
            await save('vs', { voiceSpeed: v })
            setMediaPref('voiceRate', v)            // the players read the shared media store
          }}>
          {SPEEDS.map(v => <option key={v} value={String(v)}>{v}×</option>)}
        </select>
      </div>

      <div className="ci-label cp-label">Live location</div>
      {!shares.length && <p className="ch-search-hint">You are not sharing your live location anywhere.</p>}
      {shares.map(s => (
        <div className="ci-row" key={s.sessionId}>
          <Icon name="pin"/>
          <div className="ci-row-body">
            <div className="ci-row-title" dir="auto"><bdi>{s.title || 'A chat'}</bdi></div>
            <div className="ci-row-sub">{chatText('chat.live.sharing_until', { time: clockTime(new Date(s.endsAt).toISOString()) }, lang)}</div>
          </div>
          <button type="button" className="rq-btn danger" onClick={() => live.stop(s.sessionId)}>Stop</button>
        </div>
      ))}
      {shares.length > 0 && (
        <button type="button" className="rq-btn danger cp-stopall" onClick={async () => { await live.stopAll(); showToast('All live locations stopped') }}>
          {chatText('chat.live.stop_all', {}, lang)}
        </button>
      )}
    </>
  )
}

export default ChatMediaPrefs
