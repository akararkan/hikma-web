/* =========================================================
   Your activity, manage side: the words (docs/activity-manage BRIEF 4.5). English only for now (owner rule, 2026-12-26):
   no ar / ckb / kmr drafts. The `activity.*` keys of the brief keep their names so the mobile table and this one line up.
   `{name}` placeholders are filled from the vars object; an unknown key gives '' (never a raw key on screen). Same shape as
   lib/postActionStrings.js. Plurals are written as `_one` / `_other` pairs and picked by `activityPlural`.
   ========================================================= */
import React from 'react'

export const ACTIVITY_MANAGE_STRINGS = {
  'activity.title': 'Your activity',
  'activity.subtitle': 'See what you posted, commented and liked, and take it back.',
  'activity.tabs': 'Your activity',
  'activity.posts': 'Posts',
  'activity.comments': 'Comments',
  'activity.likes': 'Likes',
  'activity.sortNewest': 'Newest',
  'activity.sortOldest': 'Oldest',
  'activity.sort': 'Sort',
  'activity.filterType': 'Type',
  'activity.filterDates': 'Dates',
  'activity.filters': 'Filters',
  'activity.typeAll': 'All',
  'activity.typePost': 'Posts',
  'activity.typeReel': 'Reels',
  'activity.typeStory': 'Stories',
  'activity.typeComment': 'Comments',
  'activity.typeReply': 'Replies',
  'activity.anyTime': 'Any time',
  'activity.last7': 'Last 7 days',
  'activity.last30': 'Last 30 days',
  'activity.thisYear': 'This year',
  'activity.custom': 'Custom range',
  'activity.from': 'From',
  'activity.to': 'To',
  'activity.apply': 'Apply',
  'activity.rangeInvalid': 'The end date is before the start date.',
  'activity.clearFilters': 'Clear filters',
  'activity.removeFilter': 'Remove filter: {name}',
  'activity.activeFilters': 'Active filters',
  'activity.select': 'Select',
  'activity.cancel': 'Cancel',
  'activity.selected': '{count} selected',
  'activity.selectAll': 'Select all',
  'activity.deselectAll': 'Clear selection',
  'activity.limit100': 'You can select up to 100 at a time',
  'activity.selectRow': 'Select: {name}',
  'activity.delete': 'Delete',
  'activity.unlike': 'Unlike',
  'activity.remove': 'Remove',
  'activity.undo': 'Undo',
  'activity.bulkBar': 'Actions for the selected items',

  /* Confirm */
  'activity.confirmDelete_one': 'Delete this {noun}?',
  'activity.confirmDelete_other': 'Delete {count} {noun}?',
  'activity.confirmUnlike_one': 'Unlike this item?',
  'activity.confirmUnlike_other': 'Unlike {count} items?',
  'activity.confirmDeletePosts': 'They move to Recently deleted for 30 days.',
  'activity.confirmDeletePost': 'It moves to Recently deleted for 30 days.',
  'activity.confirmDeleteStories': 'Stories are deleted for good.',
  'activity.confirmDeleteStory': 'It is deleted for good.',
  'activity.confirmDeleteComments': 'Replies to it are removed too.',
  'activity.confirmDeleteCommentsMany': 'Replies to them are removed too.',

  /* Nouns for the confirm title */
  'activity.noun.post_one': 'post', 'activity.noun.post_other': 'posts',
  'activity.noun.reel_one': 'reel', 'activity.noun.reel_other': 'reels',
  'activity.noun.story_one': 'story', 'activity.noun.story_other': 'stories',
  'activity.noun.comment_one': 'comment', 'activity.noun.comment_other': 'comments',
  'activity.noun.reply_one': 'reply', 'activity.noun.reply_other': 'replies',
  'activity.noun.item_one': 'item', 'activity.noun.item_other': 'items',

  /* Results */
  'activity.deletedN_one': 'Deleted',
  'activity.deletedN_other': '{count} deleted',
  'activity.unlikedN_one': 'Unliked',
  'activity.unlikedN_other': '{count} unliked',
  'activity.removedN': 'Removed',
  'activity.done': '{count} done',
  'activity.doneSkipped': '{done} done, {skipped} skipped',
  'activity.noneDone': 'Nothing was changed. These may already be gone.',
  'activity.restoredN_one': 'Restored',
  'activity.restoredN_other': '{count} restored',
  'activity.restoredSome': '{done} restored, {skipped} could not be',
  'activity.cantUndo': 'This can\u2019t be undone any more.',
  'activity.deleteFailed': 'We couldn\u2019t delete this. Try again.',
  'activity.unlikeFailed': 'We couldn\u2019t unlike this. Try again.',
  'activity.removeFailed': 'We couldn\u2019t remove this. Try again.',
  'activity.restoreFailed': 'We couldn\u2019t undo that. Try again from Recently deleted.',
  'activity.restoreLikeFailed': 'We couldn\u2019t put the like back. Try again.',
  'activity.slow': 'Too many changes in a short time. Wait a moment and try again.',
  'activity.offline': 'No connection. Try again.',
  'activity.offlineBanner': 'No connection. You are seeing what was loaded last.',

  /* Rows and menus */
  'activity.rowOptions': 'Options for this item',
  'activity.open': 'Open',
  'activity.openPost': 'Open post',
  'activity.edit': 'Edit',
  'activity.changeAudience': 'Change who can see it',
  'activity.unavailable': 'This post is no longer available',
  'activity.underReview': 'Under review',
  'activity.removedByModerators': 'Removed by moderators',
  'activity.edited': 'Edited',
  'activity.expires': 'Expires {time}',
  'activity.likedOn': 'Liked {date}',
  'activity.commentedOn': 'Comment on {name}\u2019s post',
  'activity.replyOn': 'Reply on {name}\u2019s post',
  'activity.likedComment': 'Liked a comment on {name}\u2019s post',
  'activity.byName': 'by {name}',
  'activity.audiencePublic': 'Public',
  'activity.audienceFollowers': 'Followers',
  'activity.audienceOnlyMe': 'Only me',
  'activity.kindPost': 'Post',
  'activity.kindReel': 'Reel',
  'activity.kindStory': 'Story',
  'activity.kindComment': 'Comment',
  'activity.kindReply': 'Reply',
  'activity.noText': 'Photo or video',
  'activity.thumbOf': 'Picture of this item',

  /* States */
  'activity.empty': 'Nothing here yet',
  'activity.emptyPosts': 'Posts, reels and stories you publish show up here.',
  'activity.emptyComments': 'Your comments and replies show up here.',
  'activity.emptyLikes': 'Posts, reels and comments you like show up here.',
  'activity.emptyAction': 'Go to the feed',
  'activity.noMatch': 'Nothing matches these filters',
  'activity.noMatchText': 'Try other dates or another type.',
  'activity.loading': 'Loading\u2026',
  'activity.loadFailed': 'Couldn\u2019t load. Try again.',
  'activity.retry': 'Try again',
  'activity.loadMore': 'Load more',
  'activity.loadingMore': 'Loading more\u2026',
  'activity.moreFailed': 'Couldn\u2019t load more. Try again.',
  'activity.recentlyDeleted': 'Recently deleted',
  'activity.recentlyDeletedHint': 'Posts you deleted in the last 30 days',
  'activity.fullLog': 'Full history',
  'activity.fullLogHint': 'Watched reels, searches and the older activity log',
  'activity.countLabel': '{name}, {count}',

  /* Edit a comment */
  'activity.editCommentTitle': 'Edit comment',
  'activity.editReplyTitle': 'Edit reply',
  'activity.commentText': 'Your comment',
  'activity.save': 'Save',
  'activity.saving': 'Saving\u2026',
  'activity.commentSaved': 'Comment updated',
  'activity.commentEditFailed': 'We couldn\u2019t save your changes. Try again.',
  'activity.close': 'Close',
}

/** Pick `_one` / `_other` for a count (English rules; the table is English only). */
export function activityPlural(key, n) {
  return `${key}_${Number(n) === 1 ? 'one' : 'other'}`
}

export function activityText(key, vars) {
  const raw = ACTIVITY_MANAGE_STRINGS[key]
  if (typeof raw !== 'string') return ''
  return vars ? raw.replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : String(vars[k]))) : raw
}

/** Components call `const t = useActivityText()`; English only, so the function never changes. */
export function useActivityText() {
  return React.useMemo(() => activityText, [])
}
