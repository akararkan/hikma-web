/* =========================================================
   Names, handles and bios — the profile surfaces of text moderation v2 (BRIEF 4.5, recon §1: the half-saved double PATCH).

   Settings → Public profile saves in TWO calls (PATCH /users/me for the name and handle, then PATCH /users/me/profile for the display name
   and bio). A refusal on the second used to leave the first saved, with a toast that named nothing. The rules here:

     1. Ask the server about EVERY changed moderated field first (checkFields, 700 ms budget each, in parallel). A `block` stops the save
        BEFORE anything is written, with an inline message under the right field: "This name can't be used. Please choose another."
        for names and handles (no strike, no appeal button: pick another), "This text can't be posted…" for a bio.
     2. A bio the server would only `nudge` gets the nudge once (the same sheet as a post).
     3. If a write still refuses (the check failed open), say precisely what happened: `fieldOfBlock` finds the field and the
        screen says "Nothing was saved" when the first call refused, or "Your other changes were saved" when the second did.
   No word, reason or score is ever shown or kept.
   ========================================================= */
import { ApiError } from '../../api/http.js'
import { checkText, wasNudged, rememberNudged, ALLOW } from './check.js'
import { askNudge } from './hosts.js'
import { blockInfo } from '../moderation.js'

const NAME_SURFACES = new Set(['username', 'display_name', 'tag'])

/** A block the CHECK announced, in the shape every composer's catch block already understands (ApiError CONTENT_REJECTED + the v2 fields),
 *  so <ModerationAlert error={…}/> renders it with no special case. */
export function blockError(decision, surface) {
  const messageKey = decision?.messageKey || (NAME_SURFACES.has(surface) ? 'mod.blockName' : 'mod.block')
  return new ApiError(400, 'CONTENT_REJECTED', null, { messageKey, decisionId: decision?.decisionId || null, appealable: decision?.appealable === true })
}

/**
 * Check the changed fields together. `fields`: [{key, surface, text}]. Resolves `{blocked, nudge}`:
 * `blocked` maps field key → a ModerationAlert-ready error; `nudge` lists the keys the server would nudge (not yet nudged this session).
 * Never throws; a field that could not be checked is simply allowed.
 */
export async function checkFields(fields, opts = {}) {
  const run = opts.check || checkText
  const results = await Promise.all(fields.map(f => (wasNudged(f.surface, f.text) ? ALLOW : run({ surface: f.surface, text: f.text }, opts.checkOpts))))
  const blocked = {}
  const nudge = []
  results.forEach((r, i) => {
    const f = fields[i]
    if (r.action === 'block') blocked[f.key] = blockError(r, f.surface)
    else if (r.action === 'nudge' && !wasNudged(f.surface, f.text)) nudge.push(f.key)
  })
  return { blocked, nudge }
}

/** Show the nudge once for the keys `checkFields` listed. → 'edit' | 'go'. */
export async function nudgeFields(fields, keys, ask = askNudge) {
  if (!keys.length) return 'go'
  const choice = await ask({ surface: fields.find(f => f.key === keys[0])?.surface })
  if (choice === 'edit') return 'edit'
  for (const k of keys) { const f = fields.find(x => x.key === k); if (f) rememberNudged(f.surface, f.text) }
  return 'go'
}

/**
 * Which field does a refused write belong to? The server may say (`details.field` / `field`: username, displayName, fname, lname, bio,
 * profileBio); when it does not, a NAME refusal belongs to the handle when only the handle changed, else to the name; anything else is the bio.
 * `ctx`: { handleChanged, nameChanged, bioChanged, identitySaved } → 'full' | 'handle' | 'bio'.
 */
export function fieldOfBlock(err, ctx = {}) {
  const raw = String(err?.details?.field ?? err?.payload?.field ?? err?.payload?.details?.field ?? '').toLowerCase()
  if (raw === 'username' || raw === 'handle') return 'handle'
  if (['displayname', 'fname', 'lname', 'fullname', 'name'].includes(raw)) return 'full'
  if (['bio', 'profilebio'].includes(raw)) return 'bio'
  if (blockInfo(err).messageKey === 'mod.blockName') return ctx.handleChanged && !ctx.nameChanged ? 'handle' : 'full'
  /* The identity call (name, handle) is the FIRST one: a refusal there cannot be about the bio, and one on the profile call (second)
     can only be about the display name or the bio. */
  if (!ctx.identitySaved) return ctx.handleChanged && !ctx.nameChanged ? 'handle' : 'full'
  return 'bio'
}

/** The calm sentence for what a refused save left behind. `identitySaved`: the first call had already landed. */
export const savedNote = (identitySaved) => (identitySaved ? 'ui.savedPartly' : 'ui.savedNothing')
