/* =========================================================
   Owner actions: who sees Edit / Delete, and in which order (docs/post-actions BRIEF 4.1). Pure, shared by every surface
   (feed card, post page, profile list and grid, Saved, reels viewer, comments, stories), so they cannot drift apart.

   The server is the authority and checks every call; this only decides what to DRAW. A guest (no user) never gets an
   owner menu. A post that moderators removed or that is already deleted cannot be changed by its author (decision Y10).
   ========================================================= */
import { canEditContent } from '../roles.js'

const LOCKED_STATUS = new Set(['REMOVED', 'DELETED'])

/** May this signed-in person edit / delete this post? Never a guest, never someone else's, never a removed post. */
export function canOwnerAct(user, post) {
  if (!user?.id || !post) return false
  if (LOCKED_STATUS.has(String(post.status || '').toUpperCase())) return false
  return !!canEditContent(user, post)
}

/** Menu rows for a POST card, in order. `owner` = canOwnerAct. Edit first, the normal rows, Delete last behind a separator. */
export function postMenuPlan({ owner = false, guest = false, canMute = false, feedOn = false } = {}) {
  if (guest) return [{ id: 'copyLink' }, ...(canMute ? [{ id: 'mute' }] : []), { id: 'report' }]
  const rows = []
  if (owner) rows.push({ id: 'edit' })
  if (feedOn && !owner) {
    rows.push({ id: 'whySeeing' }, { id: 'moreLikeThis' }, { id: 'showFewer' }, { id: 'hide' }, { id: 'notInterested' }, { id: 'muteFriend' }, { id: 'separator' })
  }
  rows.push({ id: 'copyLink' }, { id: 'repost' })
  if (!owner && canMute) rows.push({ id: 'mute' })
  if (!owner) rows.push({ id: 'report' })
  if (owner) rows.push({ id: 'separator' }, { id: 'delete', danger: true })
  return rows
}

/** Comment / reply menu: the author edits and deletes; everybody else may copy the text or report. */
export function commentMenuPlan({ owner = false, canReport = true } = {}) {
  if (owner) return [{ id: 'edit' }, { id: 'copy' }, { id: 'separator' }, { id: 'delete', danger: true }]
  return [{ id: 'copy' }, ...(canReport ? [{ id: 'report' }] : [])]
}

/** Story viewer menu: the owner may only delete (decision Y5). */
export function storyOwnerPlan({ owner = false } = {}) {
  return owner ? [{ id: 'delete', danger: true }] : []
}

/** Profile-grid tile: the three-dots button exists only for the owner (hover and keyboard focus show it). */
export const showGridMenu = (user, post) => canOwnerAct(user, post)

/** Reel creator menu: Edit goes first. Delete stays last (reelMenu.js owns the rest). */
export const reelOwnerFirst = (ids) => ['edit', ...ids.filter(x => x !== 'edit' && x !== 'remove'), ...(ids.includes('remove') ? ['remove'] : [])]
