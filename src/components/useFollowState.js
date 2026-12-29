/* Follow state for one user — split from FollowButton.jsx so that file exports only components (fast refresh).
   Private accounts (backend docs/privacy/PRIVATE_ACCOUNTS.md): a follow on a private account becomes a pending
   REQUEST; clicking "Requested" cancels it. `following` stays a boolean for existing callers; `state` carries the
   full NONE | FOLLOWING | REQUESTED | FOLLOWS_YOU | MUTUAL value (lib/followState.js). */
import React from 'react'
import { showToast } from './ui.jsx'
import { api } from '../api/index.js'
import { stateFromStatus, stateAfterAction, optimisticFollow, isFollowingState, followButton } from '../lib/followState.js'
import { pt } from '../lib/privacyStrings.js'
import { notifMoment } from './NotifAsk.jsx'
import { requireAccount } from '../lib/guest/requireAccount.js'

/**
 * Follow state for one user.
 * @param seed  optional boolean when the CALLER already holds server truth —
 *              e.g. the viewer's own /following list, where every row is
 *              followed by definition of the endpoint. Seeding skips the
 *              social-status read entirely (50 rows would otherwise mean 50
 *              GETs, and any one dropped read would mislabel a row "Follow").
 *              This is NOT the list-row `isFollowing` field — that is never
 *              on the wire; only pass a seed the endpoint's semantics prove.
 * @returns {{following: boolean|null, state: string|null, requested: boolean, accountPrivate: boolean,
 *            busy: boolean, canFollow: boolean, toggle: () => void}}
 *          `following`/`state` are null until social-status answers.
 */
export function useFollowState(userId, meId, seed, seedPrivate) {
  // seed: a boolean (the caller's endpoint proves following) or a follow state string from a batch read
  const seedState = typeof seed === 'boolean' ? (seed ? 'FOLLOWING' : 'NONE') : (typeof seed === 'string' ? seed : null)
  const [state, setState] = React.useState(seedState)
  const [accountPrivate, setAccountPrivate] = React.useState(!!seedPrivate)
  // A batch answer that lands after mount re-seeds the row (render-phase derived-state idiom).
  const [seenSeed, setSeenSeed] = React.useState(seedState)
  if (seedState !== seenSeed) { setSeenSeed(seedState); if (seedState) setState(seedState) }
  const [busy, setBusy] = React.useState(false)

  /* An anonymous viewer (guest mode) still sees the button: it reads "Follow" with no network call, and a click opens the sign-up gate. */
  const guest = !meId
  const canFollow = !!userId && (guest || String(userId) !== String(meId))
  const seeded = seedState !== null || guest

  React.useEffect(() => {
    if (!canFollow) { setState(null); return undefined }
    if (seeded) return undefined
    let alive = true
    api.users.socialStatus(userId)
      .then(s => { if (alive) { setState(stateFromStatus(s) || 'NONE'); setAccountPrivate(!!s?.accountPrivate) } })
      // A dead status read must not hide the button — the action still works,
      // and "Follow" is the safe default when we genuinely don't know. A wrong
      // guess self-heals on click: the toggle reconciles ALREADY_FOLLOWING /
      // NOT_FOLLOWING below instead of rolling back.
      .catch(() => { if (alive) setState('NONE') })
    return () => { alive = false }
  }, [userId, meId, canFollow, seeded])

  const toggle = React.useCallback(() => {
    if (guest) { if (canFollow) requireAccount('follow', { kind: 'profile', id: String(userId) }); return }
    if (!canFollow || busy || state === null) return
    const { action } = followButton(state)
    if (!action) return
    const prev = state
    setState(action === 'follow' ? optimisticFollow(prev, { knownPrivate: accountPrivate }) : (prev === 'MUTUAL' ? 'FOLLOWS_YOU' : 'NONE'))
    setBusy(true)
    const req = action === 'follow' ? api.users.follow(userId)
      : action === 'cancel' ? api.users.cancelFollowRequest(userId).catch(e => {
          // An older server has no /follow-request: DELETE /follow cancels a pending request there too.
          if (e?.status === 404 || e?.status === 405) return api.users.unfollow(userId)
          throw e
        })
      : api.users.unfollow(userId)
    req
      /* §18.5 — the mutation answers with authoritative flags; bind them
         rather than trusting the optimistic guess. */
      .then(res => {
        const next = stateAfterAction(res, prev, action)
        setState(next)
        if (res?.updatedStatus?.accountPrivate != null) setAccountPrivate(!!res.updatedStatus.accountPrivate)
        if (next === 'REQUESTED' && action === 'follow') showToast(pt('requestSent'))
        if (action === 'follow') notifMoment('follow')           // a meaningful moment: may offer the notification pre-permission sheet (brief §4)
      })
      .catch(e => {
        /* §18.9 — reconcile, don't roll back: if the server says the edge
           already exists (or doesn't), that IS the truth, and rolling back
           would re-mislabel a button whose hydrate read had failed — the
           user's click could then never self-heal the row. */
        if (e?.code === 'ALREADY_FOLLOWING') { setState(prev === 'FOLLOWS_YOU' ? 'MUTUAL' : 'FOLLOWING'); return }
        if (e?.code === 'NOT_FOLLOWING') { setState(prev === 'MUTUAL' ? 'FOLLOWS_YOU' : 'NONE'); return }
        setState(prev)
        showToast(e?.code === 'FOLLOW_REQUEST_RATE_LIMITED' ? pt('rateLimited') : pt('updateFailed'))
      })
      .finally(() => setBusy(false))
  }, [guest, canFollow, busy, state, userId, accountPrivate])

  const shown = guest && canFollow ? 'NONE' : state
  const following = shown === null ? null : isFollowingState(shown)
  return { following, state: shown, requested: shown === 'REQUESTED', accountPrivate, busy, canFollow, toggle }
}
