/* =========================================================
   Your activity: what a bulk action says and sends (docs/activity-manage BRIEF 4.2, 4.3). Pure.
     confirmCopy     the AlertDialog title and note, with the count (posts: "They move to Recently deleted for 30 days.",
                     comments: "Replies to it are removed too", stories: deleted for good)
     bulkOutcome     the server's { done, skipped } -> what to say ("3 deleted", "2 done, 1 skipped")
     rowMenuPlan     which rows a row's "..." menu has, per tab (BRIEF 4.2)
     openPath        where "Open" goes
   Texts come from lib/activityManageStrings.js through the injected `text(key, vars)`; nothing is logged.
   ========================================================= */
import { activityPlural } from '../activityManageStrings.js'
import { MAX_SELECT } from './selection.js'

const uniqueBy = (rows) => { const seen = new Set(); return rows.filter(r => (seen.has(r.key) ? false : (seen.add(r.key), true))) }
export const dedupeRows = uniqueBy

/** The kind word of a list of rows: all the same kind gives it, a mix gives "item". */
export function nounKind(tab, rows) {
  const kinds = new Set(rows.map(r => r.kind))
  if (kinds.size === 1) return [...kinds][0]
  return tab === 'comments' ? 'comment' : 'item'
}

export function confirmCopy(tab, rows, text) {
  const n = rows.length
  if (tab === 'likes') {
    return {
      title: text(activityPlural('activity.confirmUnlike', n), { count: n }), message: '',
      confirmLabel: text('activity.unlike'), cancelLabel: text('activity.cancel'), danger: false,
    }
  }
  const kind = nounKind(tab, rows)
  const noun = text(activityPlural(`activity.noun.${kind}`, n))
  const notes = []
  if (tab === 'posts') {
    const stories = rows.filter(r => r.kind === 'story').length
    if (stories < n) notes.push(text(n === 1 ? 'activity.confirmDeletePost' : 'activity.confirmDeletePosts'))
    if (stories > 0) notes.push(text(n === 1 ? 'activity.confirmDeleteStory' : 'activity.confirmDeleteStories'))
  } else if (tab === 'comments') {
    if (rows.some(r => r.kind === 'comment' && r.available)) notes.push(text(n === 1 ? 'activity.confirmDeleteComments' : 'activity.confirmDeleteCommentsMany'))
  }
  return {
    title: text(activityPlural('activity.confirmDelete', n), { count: n, noun }), message: notes.join(' '),
    confirmLabel: text('activity.delete'), cancelLabel: text('activity.cancel'), danger: true,
  }
}

/** done + skipped always cover what was asked: an answer that adds up to less counts the rest as skipped. */
export function bulkOutcome(res, requested) {
  const done = Math.max(0, Math.min(requested, Number(res?.done) || 0))
  const skipped = Math.max(Number(res?.skipped) || 0, requested - done)
  return { done, skipped: Math.max(0, skipped), status: done === 0 ? 'none' : skipped > 0 ? 'some' : 'all' }
}

/** The toast sentence: "3 deleted" when nothing was skipped, "2 done, 1 skipped" otherwise. */
export function outcomeMessage(tab, out, text) {
  if (out.skipped > 0) return text('activity.doneSkipped', { done: out.done, skipped: out.skipped })
  return text(activityPlural(tab === 'likes' ? 'activity.unlikedN' : 'activity.deletedN', out.done), { count: out.done })
}

/** The likes body items: the kind and the time the person liked it (so an orphaned like can be found and put back). */
export const likeItems = (rows) => rows.map(r => ({ id: r.id, kind: r.kind === 'comment' ? 'comment' : r.kind === 'reel' ? 'reel' : 'post', likedAt: r.at || undefined }))

/**
 * The rows of a row's "..." menu, in order (a separator and Delete last, like every other owner menu).
 *   Posts     Open, Edit, Change who can see it, Delete   (a story: Open and Delete only; a held post: no Edit; removed: Open only)
 *   Comments  Open post, Edit, Delete                     (held: no Edit)
 *   Likes     Open, Unlike
 * An unavailable row has no menu: it carries a Remove button instead.
 */
export function rowMenuPlan(row) {
  if (!row || !row.available) return []
  if (row.tab === 'posts') {
    const out = [{ id: 'open' }]
    if (row.reviewState === 'removed') return out
    if (row.canEdit && row.reviewState !== 'under_review') out.push({ id: 'edit' })
    if (row.canChangeAudience && row.reviewState !== 'under_review') out.push({ id: 'audience' })
    if (row.canDelete !== false) out.push({ id: 'separator' }, { id: 'delete', danger: true })
    return out
  }
  if (row.tab === 'comments') {
    const out = [{ id: 'open' }]
    if (row.reviewState === 'removed') return out
    /* The list carries at most 300 characters of a comment. A text that reaches that may have been cut, and saving the cut text would
       shorten the real comment: such a comment is edited on its post ("Open post"). */
    if (row.reviewState !== 'under_review' && (row.text || '').length < COMMENT_PREVIEW_MAX) out.push({ id: 'edit' })
    out.push({ id: 'separator' }, { id: 'delete', danger: true })
    return out
  }
  return [{ id: 'open' }, { id: 'unlike' }]
}

/** Where Open goes: the post, the reel, the person's own story, or (for a comment) the post it is on. null = nowhere. */
export function openPath(row, selfId) {
  if (!row || !row.available) return null
  if (row.tab === 'posts') {
    if (row.kind === 'story') return selfId ? `/stories/${selfId}` : null
    return `${row.kind === 'reel' ? '/reels' : '/posts'}/${row.id}`
  }
  if (row.tab === 'likes' && row.kind !== 'comment') return `${row.kind === 'reel' ? '/reels' : '/posts'}/${row.id}`
  const postId = row.comment?.postId || row.content?.id
  if (!postId) return null
  return `${row.content?.kind === 'reel' ? '/reels' : '/posts'}/${postId}`
}

export const MAX_BULK_ROWS = MAX_SELECT
/** How many characters of a comment the list carries (PHASE0_REPORT 6.1). */
export const COMMENT_PREVIEW_MAX = 300
