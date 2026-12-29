import { session } from '../api/config.js'
import { requireAccount } from './guest/requireAccount.js'

/* Open the app-wide compose modal from anywhere. A visitor (guest mode) has no composer: the gate opens for "create" instead. */
export const openCompose = (type = 'TEXT') => {
  if (!session.isAuthed()) { requireAccount('create', null); return }
  window.dispatchEvent(new CustomEvent('ika:compose', { detail: type }))
}

/* Open the edit dialog for an existing post (docs/post-actions): `ika:post-edit` is heard by PostActionsHost (Layout). */
export const openComposeEdit = (post) =>
  window.dispatchEvent(new CustomEvent('ika:post-edit', { detail: { post } }))
