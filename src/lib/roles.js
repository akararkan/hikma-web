/* =========================================================
   Roles and content-edit rights — the client side of the RBAC policy
   (backend docs/security/RBAC.md).

   There are exactly two platform roles: USER and ADMIN.
     · Everyone signed in can publish everything (post, reel, story,
       research, question, answer). There are NO account types — no
       scholar, no researcher, no staff tiers.
     · ADMIN moderates (take down / hide / restore with a reason). ADMIN
       NEVER edits what somebody else published.
     · "Verified" is a separate server flag (a badge), not a role.

   A server that still sends a legacy role string (SCHOLAR, RESEARCHER,
   MODERATOR, SUPPORT, ANALYST, SUPER_ADMIN …) is read as USER — only the
   literal ADMIN is elevated. Fail closed: never grant on an unknown value.
   ========================================================= */

export const ROLES = Object.freeze({ USER: 'USER', ADMIN: 'ADMIN' })

/** Any value → 'ADMIN' | 'USER'. Case-insensitive; everything unknown is USER. */
export function normalizeRole(role) {
  return String(role == null ? '' : role).trim().toUpperCase() === 'ADMIN' ? ROLES.ADMIN : ROLES.USER
}

/**
 * Does `user` hold one of the roles in `wanted`? Only the two real roles can match: an unknown role named in a gate
 * (MODERATOR, SCHOLAR, SUPER_ADMIN …) matches NOBODY, so an old gate can never be satisfied by a plain USER.
 */
export function holdsRole(user, ...wanted) {
  const mine = normalizeRole(user?.role)
  return wanted.flat().some(r => {
    const want = String(r).toUpperCase()
    return (want === ROLES.ADMIN || want === ROLES.USER) && want === mine
  })
}

/** The "Verified" mark: a server flag, or a non-empty badges[] the server pre-computed. Never derived from a role. */
export function isVerifiedFlag(dto) {
  if (!dto) return false
  if (typeof dto.verified === 'boolean') return dto.verified
  if (typeof dto.isVerified === 'boolean') return dto.isVerified
  return Array.isArray(dto.badges) && dto.badges.length > 0
}

const sameId = (a, b) => a != null && b != null && String(a) === String(b)

/**
 * May `user` EDIT this piece of content? Owner only — even for ADMIN.
 * A boolean `canEdit` from the server wins when present (the server is the authority); otherwise the author's
 * id is compared with the signed-in user's id. `item` may carry the author as `author`, `authorId` or `userId`.
 */
export function canEditContent(user, item) {
  if (!user || !item) return false
  if (typeof item.canEdit === 'boolean') return item.canEdit
  const author = item.author?.id ?? item.author ?? item.authorId ?? item.userId ?? item.ownerId
  return sameId(author, user.id)
}

/** May `user` take the content down (hide/remove) as a moderation action? Owner may delete their own; ADMIN may moderate. */
export function canModerateContent(user) {
  return !!user && normalizeRole(user.role) === ROLES.ADMIN
}
