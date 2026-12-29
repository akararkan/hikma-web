import { session } from '../../api/config.js'
import { requireAccount } from '../guest/requireAccount.js'
/* Open the Create hub (a sheet) from anywhere: window event, same pattern as lib/openCompose.js. */
export const OPEN_CREATE_EVENT = 'ika:create-hub'
export const openCreateHub = () => {
  if (!session.isAuthed()) { requireAccount('create', null); return }     // a visitor gets the gate, not the hub
  window.dispatchEvent(new Event(OPEN_CREATE_EVENT))
}
export const DRAFTS_CHANGED = 'ika:drafts-changed'
export const draftsChanged = () => window.dispatchEvent(new Event(DRAFTS_CHANGED))
