/* Feed dialogs bus — the imperative openers for the dialogs <FeedDialogHost/> renders.
   Split from FeedDialogs.jsx so that file exports only components (fast refresh). */
import { showToast } from '../ui.jsx'

let host = null
const call = (fn) => { if (host) host(fn); else showToast('Not available here', 'err') }

/** Registered by <FeedDialogHost/> while it is mounted. */
export function setFeedDialogHost(fn) { host = fn }

/** Explain why `postId` is in the feed; `onFeedback(kind, postId)` lets the page drop the row after a control ran. */
export function openWhySeeing(opts) { call({ type: 'why', ...opts }) }
/** The people (YOU may see) who reacted to `postId`. */
export function openReactors(opts) { call({ type: 'reactors', ...opts }) }
/** Choose what "not interested" means (topic / author / this post). `onDone(kind, postId, receipt)` after the write. */
export function openNotInterested(opts) { call({ type: 'ni', ...opts }) }
/** A snackbar with an Undo button. `onUndo` may be async. */
export function showFeedUndo(message, onUndo) { call({ type: 'undo', message, onUndo }) }
