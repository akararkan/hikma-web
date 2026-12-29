/* =========================================================
   Activity sharing — who may see MY activity in THEIR feed.

   Your feed can tell people who follow you "Sara liked this" or show a comment
   of yours under a post. This card decides WHO gets to see that about you — and
   it applies on their very next refresh, because the server re-checks it every
   time it builds a feed (GET/PUT /api/v1/me/privacy/activity-sharing).

   What it does not cover, because it is never shared with anyone: what you
   save, view, search for, hide, report or send privately.

   The audience is the ACTOR's choice, never the viewer's: "Nobody" means your
   actions never create a "your friend liked this" line for anyone, though your
   comments stay visible in the thread like always.

   Also here: the people whose activity YOU have muted in your own feed (with
   Unmute), and the language the friend-activity lines are written in.
   ========================================================= */
import React from 'react'
import { Button } from '@/components/ui/button'
import { api, errorText } from '../../api/index.js'
import { showToast } from '../ui.jsx'
import { SetCard, ToggleRow, ControlRow, SubHead, RadioRows, Pick, Skeleton, ErrorState, useWriteStatus } from './shared.jsx'
import { FEED_LANGS, getFeedLangPref, setFeedLangPref } from '../../lib/feedText.js'

const AUDIENCES = [
  ['EVERYONE', 'Everyone', 'Anyone who can see the post'],
  ['FOLLOWERS', 'People who follow me', 'The default'],
  ['MUTUALS', 'Mutual friends only', 'People you follow who follow you back'],
  ['NOBODY', 'Nobody', 'My activity never appears as “your friend…” for anyone'],
]
const TOGGLES = [
  ['shareLikes', 'Likes and reactions', 'Show “Sara liked this” on posts I react to'],
  ['shareComments', 'Comments', 'Show my comments under a post in my followers’ feeds'],
  ['shareShares', 'Shares and reposts', 'Show “Sara shared this”'],
]

export function ActivitySharingCard() {
  const [data, setData] = React.useState(null)
  const [muted, setMuted] = React.useState(null)
  const [error, setError] = React.useState(false)
  const [tick, setTick] = React.useState(0)
  const [lang, setLang] = React.useState(getFeedLangPref)
  const { statusOf, track } = useWriteStatus()

  React.useEffect(() => {
    let alive = true
    setError(false)
    api.feed.activitySharing().then(d => { if (alive) setData(d) }).catch(() => { if (alive) setError(true) })
    api.feed.mutedFriendActivity().then(m => { if (alive) setMuted(m || []) }).catch(() => { if (alive) setMuted([]) })
    return () => { alive = false }
  }, [tick])

  /* Optimistic: the control moves at once; the server answers with the MERGED
     settings, which become the truth — and a failed write puts it back. */
  const write = async (key, patch) => {
    const previous = data
    setData(d => ({ ...d, ...patch }))
    try {
      const merged = await track(key, api.feed.setActivitySharing(patch))
      if (merged) setData(merged)
    } catch (e) {
      setData(previous)
      showToast(errorText(e), 'err')
    }
  }

  const unmute = async (id) => {
    const prev = muted
    setMuted(m => (m || []).filter(a => String(a.userId) !== String(id)))
    try { await api.feed.unmuteFriendActivity(id) }
    catch (e) { setMuted(prev); showToast(errorText(e), 'err') }
  }

  const pickLang = (v) => { setLang(v); setFeedLangPref(v) }

  return (
    <SetCard id="activity-sharing" icon="users" title="Activity sharing"
      sub="Likes, reactions, comments and shares can show up in your followers’ feeds as “Sara liked this”. Choose who sees that. Saves, views, searches and anything you hide or report are never shown to anyone.">
      {error ? <ErrorState message="Could not load activity sharing" onRetry={() => setTick(t => t + 1)}/>
        : !data ? <Skeleton rows={5}/>
        : (
          <>
            <ControlRow title="Who can see my activity" status={statusOf('shareActivityWith')}/>
            <div className="border-t border-separator ps-1">
              <RadioRows ariaLabel="Who can see my activity" options={AUDIENCES} value={data.shareActivityWith}
                onChange={v => write('shareActivityWith', { shareActivityWith: v })}/>
            </div>
            {TOGGLES.map(([key, title, desc]) => (
              <ToggleRow key={key} title={title} desc={desc} on={data[key] !== false}
                status={statusOf(key)} disabled={data.shareActivityWith === 'NOBODY'}
                onToggle={() => write(key, { [key]: data[key] === false })}/>
            ))}
          </>
        )}

      <ControlRow title="Friend-activity language" desc="The language of lines like “Sara liked this”. Translations other than English are drafts pending native review; any line without a reviewed translation stays in English.">
        <Pick ariaLabel="Friend-activity language" value={lang} onChange={pickLang} options={FEED_LANGS}/>
      </ControlRow>

      {muted && muted.length > 0 && (
        <>
          <SubHead>Friends whose activity you muted</SubHead>
          <ul className="as-muted">
            {muted.map(a => (
              <li key={a.userId}>
                <span dir="auto">{a.displayName || 'Member'}</span>
                <Button type="button" size="sm" variant="outline" onClick={() => unmute(a.userId)}>Unmute</Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </SetCard>
  )
}
