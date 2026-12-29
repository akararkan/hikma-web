/* =========================================================
   What happens right after a visitor becomes a member (docs/guest/BRIEF.md 4.4, AC9, AC10).

   `destinationAfterAuth(fallback)` runs the replay for the intent the gate held (lib/guest/replay.js): a like / save / follow is
   performed ONCE with an Undo toast; a comment / reply / message / report / share opens the same screen again with `?focus=`; with
   nothing held but a return path saved from the account-only page, the person goes back there. It returns the path to open, or
   `fallback` when there was nothing to replay.

   Called from the two post-login navigations in AuthPage and from the end of the personalise steps (sign-up never replays mid-way:
   steps 7-11 are the person's own first minutes). The request path is the app's own api; nothing here logs ids.
   ========================================================= */
import { api } from '../../api/index.js'
import { setPostLike } from '../postLikes.js'
import { showToast } from '../../components/ui.jsx'
import { showFeedUndo } from '../../components/feed/feedDialogBus.js'
import { guestStore } from './guestStore.js'
import { runReplay, defaultDeps } from './replay.js'

const LATER_MS = 700    // the toast hosts of the member shell mount a moment after the navigation

export async function destinationAfterAuth(fallback = '/', { lang } = {}) {
  let dest = null
  try {
    await runReplay({
      navigate: (path) => { dest = path },
      deps: defaultDeps(api, setPostLike),
      say: (message, tone) => { setTimeout(() => showToast(message, tone === 'err' ? 'err' : undefined), LATER_MS) },
      undoable: (message, onUndo) => { setTimeout(() => showFeedUndo(message, onUndo), LATER_MS) },
      lang,
    })
  } catch { dest = null }          // a replay can never block the sign-in
  guestStore.endGuestSession()     // an account exists now: the guest id, nudge counters and any watch events are deleted
  return dest || fallback
}
