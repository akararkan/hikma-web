/* =========================================================
   FollowButton — one follow control, one follow model
   ---------------------------------------------------------
   The app had grown three hand-rolled copies of this (reels,
   the research hero, the profile page) and they did not agree
   on the two things that matter:

   · WHERE THE TRUTH COMES FROM. Follow state is never guessed
     and never carried over from a list row — it is read once
     from `GET /users/{id}/social-status`, which is the only
     endpoint that answers "does THIS viewer follow them?".
     Until it answers, the button renders in an indeterminate
     state rather than defaulting to "Follow", because a button
     that says Follow to someone who already follows is worse
     than a button that says nothing for 200ms.
   · SELF AND ANONYMOUS. You cannot follow yourself, so that renders
     NOTHING (every copy of this that forgot the self-check shipped a
     Follow button on your own content). An anonymous viewer (guest
     mode) DOES see the button: a click opens the sign-up gate and
     does nothing else (lib/guest/requireAccount.js).

   Optimistic with rollback: the flip is instant, a failure puts
   it back and says so, because a follow that silently didn't
   happen is indistinguishable from one that did.
   ========================================================= */
import { Icon } from './ui.jsx'
import { uiConfirm } from './Dialog.jsx'
import { useFollowState } from './useFollowState.js'
import { followButton } from '../lib/followState.js'
import { usePrivacyText } from '../lib/privacyStrings.js'

/**
 * @param userId   the person to follow
 * @param meId     the signed-in viewer (null = a visitor → the button shows and a click opens the sign-up gate)
 * @param size     'sm' for compact surfaces
 * @param label    override the resting label ("Follow")
 *
 * Private accounts: a follow becomes "Requested"; clicking "Requested" asks before cancelling the request.
 */
export function FollowButton({ userId, meId, size = 'sm', label = 'Follow', className = '', seed, seedPrivate }) {
  const { state, busy, canFollow, toggle } = useFollowState(userId, meId, seed, seedPrivate)
  const { t } = usePrivacyText()
  if (!canFollow) return null
  // Indeterminate: keep the footprint so the row doesn't reflow when it lands.
  const pending = state === null
  const view = followButton(state || 'NONE')
  const text = pending ? '…' : view.label === 'follow' && label !== 'Follow' ? label : t(view.label)
  const onClick = async () => {
    if (view.action === 'cancel' && !await uiConfirm({ title: t('cancelRequestTitle'), message: t('cancelRequestMsgAnon'), confirmLabel: t('cancelRequest') })) return
    toggle()
  }
  return (
    <button
      type="button"
      className={`btn ${size === 'sm' ? 'btn-sm ' : ''}${view.tone === 'secondary' ? 'btn-secondary' : 'btn-primary'} ${className}`}
      disabled={busy || pending}
      aria-busy={busy || pending}
      aria-pressed={view.action === 'unfollow' || view.action === 'cancel'}
      onClick={onClick}
      title={view.action === 'unfollow' ? t('unfollow') : view.action === 'cancel' ? t('cancelRequest') : t('follow')}
    >
      <Icon name={view.action === 'unfollow' ? 'followed' : view.action === 'cancel' ? 'clock' : 'follow'} className="xs"/>
      {text}
    </button>
  )
}

export default FollowButton
