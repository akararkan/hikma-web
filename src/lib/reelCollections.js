/* =========================================================
   Saved collections for the reels viewer and the Saved page: the server list (GET /me/collections) when deployed,
   else the names this browser has used (remembered locally) — so the picker is never empty on an older backend.
   ========================================================= */
import { api } from '../api/index.js'
import { normalizeCollections } from './reelExtras.js'

const LOCAL_KEY = 'ika_saved_collections'
export function localCollectionNames() { try { const v = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] } }
export function rememberCollectionName(name) {
  if (!name) return
  try { const all = [name, ...localCollectionNames().filter(n => n !== name)].slice(0, 30); localStorage.setItem(LOCAL_KEY, JSON.stringify(all)) } catch { /* private mode */ }
}

/** Collection rows for the picker: the server's list, else the names this browser remembers. */
export async function loadCollections() {
  const list = await api.savedCollections.list().catch(() => null)
  if (Array.isArray(list)) return { rows: normalizeCollections(list), server: true }
  return { rows: normalizeCollections([{ name: null }, ...localCollectionNames().map(name => ({ name }))]), server: false }
}

