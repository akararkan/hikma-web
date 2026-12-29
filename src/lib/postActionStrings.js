/* =========================================================
   Edit / delete own posts: the words (docs/post-actions BRIEF 4.5). English only for now (owner rule, 2026-12-26):
   no ar / ckb / kmr drafts. Keys keep the `post.*` names of the brief so the mobile table and this one line up.
   `{name}` placeholders are filled from the vars object; an unknown key gives '' (never a raw key on screen).
   ========================================================= */
import React from 'react'

export const POST_ACTION_STRINGS = {
  'post.edit': 'Edit',
  'post.delete': 'Delete',
  'post.editTitle': 'Edit post',
  'post.save': 'Save',
  'post.saving': 'Saving…',
  'post.edited': 'Edited',
  'post.editedAt': 'Edited {time}',
  'post.discardTitle': 'Discard your changes?',
  'post.discard': 'Discard',
  'post.keepEditing': 'Keep editing',
  'post.deleteTitle': 'Delete this post?',
  'post.deleteBody': 'It moves to Recently deleted for 30 days. After that it is gone for good.',
  'post.deleted': 'Post deleted',
  'post.undo': 'Undo',
  'post.recentlyDeleted': 'Recently deleted',
  'post.restore': 'Restore',
  'post.deleteForever': 'Delete forever',
  'post.deleteForeverBody': 'This can\u2019t be undone.',
  'post.restored': 'Post restored',
  'post.removeImage': 'Remove this photo',
  'post.cantRemoveLast': 'A post needs at least one photo. Delete the post instead.',
  'post.conflict': 'This post changed on another device. Reload to edit.',
  'post.offline': 'No connection. Try again.',
  'post.unavailable': 'This post is no longer available.',
  'post.deletedLive': 'This post was deleted.',
  'post.editFailed': 'We couldn\u2019t save your changes. Try again.',
  'post.deleteFailed': 'We couldn\u2019t delete this. Try again.',

  /* Added by the web build (same prefix). */
  'post.options': 'Post options',
  'post.optionsFor': 'Options for this post',
  'post.updated': 'Post updated',
  'post.reload': 'Reload',
  'post.cancel': 'Cancel',
  'post.close': 'Close',
  'post.restoreFailed': 'We couldn\u2019t restore this. Try again from Recently deleted.',
  'post.deleteForeverTitle': 'Delete this post forever?',
  'post.deleteForeverFailed': 'We couldn\u2019t delete this. Try again.',
  'post.deletedForever': 'Post deleted for good',
  'post.coverInvalid': 'This cover can\u2019t be used. Pick another.',
  'post.badLocation': 'That place is not valid.',
  'post.fieldNotEditable': 'Some of these changes can\u2019t be made to this post.',
  'post.notAllowed': 'You can\u2019t change this post.',
  'post.slow': 'Too many changes in a short time. Wait a moment and try again.',
  'post.removeFromSaved': 'Remove from saved',
  'post.removedFromSaved': 'Removed from saved',
  'post.caption': 'Caption',
  'post.text': 'Text',
  'post.captionHint': 'Hashtags and @mentions come from the words you write here.',
  'post.location': 'Location',
  'post.locationHint': 'Add a place',
  'post.audience': 'Audience',
  'post.audiencePublic': 'Everyone',
  'post.audienceFollowers': 'Followers',
  'post.audienceOnlyMe': 'Only me',
  'post.comments': 'Comments',
  'post.commentsOn': 'Comments are on',
  'post.commentsOff': 'Comments are off',
  'post.cover': 'Cover',
  'post.coverCurrent': 'Current cover',
  'post.coverChange': 'Choose a cover',
  'post.layout': 'Layout',
  'post.media': 'Photos and video',
  'post.mediaReadOnly': 'The photos and video can\u2019t be changed. To change them, make a new post.',
  'post.imageN': 'Photo {n} of {total}',
  'post.emptyText': 'A text post can\u2019t be empty.',
  'post.loadFailed': 'We couldn\u2019t open this post to edit. Try again.',
  'post.loading': 'Loading…',
  'post.recentlyDeletedIntro': 'Posts you delete stay here for 30 days. After that they are gone for good.',
  'post.recentlyDeletedNone': 'No deleted posts',
  'post.recentlyDeletedEmpty': 'Posts you delete show up here for 30 days.',
  'post.recentlyDeletedFailed': 'We couldn\u2019t load your deleted posts.',
  'post.retry': 'Try again',
  'post.loadMore': 'Load more',
  'post.daysLeft_one': '{n} day left',
  'post.daysLeft_other': '{n} days left',
  'post.lastDay': 'Last day',
  'post.deletedOn': 'Deleted {date}',
  'post.type.TEXT': 'Text post',
  'post.type.IMAGE': 'Photo post',
  'post.type.VIDEO': 'Video post',
  'post.type.EMBEDDED': 'Photo or video post',
  'post.type.REEL': 'Reel',
  'post.type.VOICE_POST': 'Voice post',
  'post.type.REPOST': 'Repost',
  'post.type.OTHER': 'Post',
  'post.deleteStoryTitle': 'Delete this story?',
  'post.deleteStoryBody': 'It is removed at once. This can\u2019t be undone.',
  'post.deleteCommentTitle': 'Delete this comment?',
  'post.deleteCommentBody': 'This can\u2019t be undone.',
  'post.deleteReplyTitle': 'Delete this reply?',
  'post.copyLink': 'Copy link',
  'post.copyText': 'Copy text',
  'post.textCopied': 'Copied',
  'post.commentDeleteFailed': 'We couldn\u2019t delete this. Try again.',
  'post.linkCopied': 'Link copied',
  'post.report': 'Report',
  'post.commentOptions': 'Comment options',
  'post.back': 'Back',
  'post.settingsLink': 'Recently deleted',
  'post.settingsLinkHint': 'Posts you deleted in the last 30 days',
  'post.editedTitle': 'Edited {time}',
  'post.postEditedAria': 'This post was edited',
}

export function postActionText(key, vars) {
  const raw = POST_ACTION_STRINGS[key]
  if (typeof raw !== 'string') return ''
  return vars ? raw.replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : String(vars[k]))) : raw
}

/** Plural helper for `post.daysLeft`: one / other. */
export function daysLeftText(n) {
  const days = Math.max(0, Math.round(Number(n) || 0))
  if (days <= 0) return postActionText('post.lastDay')
  return postActionText(days === 1 ? 'post.daysLeft_one' : 'post.daysLeft_other', { n: days })
}

/** Components call `const t = usePostActionText()`; English only, so the function never changes. */
export function usePostActionText() {
  return React.useMemo(() => postActionText, [])
}
