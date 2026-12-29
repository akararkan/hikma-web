import React from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { canOwnerAct } from './policy.js'
import { deletePost, openPostEdit } from './runtime.js'

/**
 * The owner actions for one post, the same on every surface. `owner` is true for the signed-in author only (never for a
 * guest, never for a post the moderators removed); `edit()` opens the edit dialog, `remove()` runs the confirm → Undo flow.
 * Visibility is decided here and nowhere else: a page no longer passes its own `owner` flag.
 */
export function usePostOwnerActions(post) {
  const { user } = useAuth()
  const owner = canOwnerAct(user, post)
  const edit = React.useCallback(() => { if (post) openPostEdit(post) }, [post])
  const remove = React.useCallback(() => { if (post) deletePost(post) }, [post])
  return { owner, edit, remove }
}
