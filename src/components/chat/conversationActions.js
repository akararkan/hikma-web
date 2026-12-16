/* =========================================================
   What DELETE /conversations/{id} actually does — in one place.
   ---------------------------------------------------------
   The endpoint is overloaded, and the outcomes are wildly
   different in blast radius (conversations.md §DELETE):

     · GROUP + you are the OWNER
         → soft-deletes it FOR EVERYONE. Every member loses
           access and it vanishes from their inboxes.
           Irreversible.
     · GROUP + you are not the owner   ┐  "delete conversation for me"
     · DIRECT (either participant)     ┘
         → clears and hides the thread ON YOUR SIDE ONLY, via a
           per-member `clearedBeforeMessageId` high-water mark. It
           drops out of the inbox AND the archived list, is
           unpinned, unread is zeroed — and it comes BACK on its own
           (showing only messages newer than the clear point) the
           moment the other side sends again. The peer/group is
           untouched.

   One call site labelling any of this "Hide group" would let an
   owner destroy a room while believing they were tidying their
   inbox, so every surface derives its copy from here instead of
   writing its own. Distinct from `POST /archive`, which merely
   moves a conversation to the archived list where it is still
   visible.
   ========================================================= */

/**
 * @param {object} convo  a view conversation (needs isGroup / myRole / peer)
 * @returns {{destroysForEveryone: boolean, leavesForGood: boolean, label: string,
 *            title: string, message: string, confirmLabel: string, toast: string,
 *            sub: string}}  `sub` is the one-line version, for a settings row
 */
export function deleteIntentOf(convo) {
  const ownsRoom = !!convo?.isGroup && convo?.myRole === 'OWNER'
  if (ownsRoom) {
    return {
      destroysForEveryone: true,
      leavesForGood: false,
      label: 'Delete group',
      title: 'Delete this group?',
      message: `“${convo.displayTitle}” will be deleted for everyone. All ${
        convo.memberCount || 0
      } members lose access and it disappears from their inboxes. This cannot be undone.`,
      confirmLabel: 'Delete for everyone',
      toast: 'Group deleted',
      sub: `Deletes it for all ${convo.memberCount || 0} members.`,
    }
  }

  if (convo?.isGroup) {
    return {
      destroysForEveryone: false,
      leavesForGood: false,
      label: 'Clear and hide',
      title: 'Clear this group for you?',
      message: 'The group stays exactly as it is for everyone else — this only clears it '
        + 'from your side. It comes back, showing just the newer messages, as soon as '
        + 'someone posts again. To actually leave, use “Leave group”.',
      confirmLabel: 'Clear for me',
      toast: 'Conversation cleared',
      sub: 'Clears it on your side only.',
    }
  }

  const who = convo?.peer?.full || convo?.peer?.handle || 'They'
  return {
    destroysForEveryone: false,
    leavesForGood: false,
    label: 'Delete chat',
    title: 'Delete this chat for you?',
    message: `This clears the conversation on your side only. ${who} keeps their copy and is `
      + 'not notified. The chat re-appears, showing only newer messages, if they write again.',
    confirmLabel: 'Delete for me',
    toast: 'Conversation cleared',
    sub: 'Removes it from your inbox.',
  }
}

/* =========================================================
   …and POST /conversations/{id}/clear — delete's gentle sibling.
   ---------------------------------------------------------
   Clear advances YOUR per-member floor to the newest message and
   nothing else: the thread empties on your side, the row keeps
   its place in the inbox, the other side notices nothing, and new
   messages land normally. It is "delete for me" without the
   hiding.
   ========================================================= */

/**
 * @param {object} convo  a view conversation
 * @returns {{allowed: boolean, label: string, title: string, message: string,
 *            confirmLabel: string, toast: string, sub: string}}
 */
export function clearIntentOf(convo) {
  const who = convo?.peer?.full || convo?.peer?.handle || 'The other side'
  return {
    allowed: !!convo,
    label: 'Clear chat',
    title: 'Clear this chat?',
    message: convo?.isGroup
      ? 'This clears the messages on your side only — the group and its history stay '
        + 'untouched for everyone else. The conversation stays in your list, empty, '
        + 'and new messages arrive normally.'
      : `This clears the messages on your side only. ${who} keeps their copy and is `
        + 'not notified. The chat stays in your list, empty, and new messages arrive normally.',
    confirmLabel: 'Clear for me',
    toast: 'Chat cleared',
    sub: 'Empties it on your side; the chat stays in your list.',
  }
}

/* =========================================================
   …and what POST /conversations/{id}/leave does — same idea.
   ---------------------------------------------------------
   Who is allowed to press it:

     · GROUP member       → status LEFT, a `MEMBER_LEFT` system
                            message, the group carries on.
     · GROUP sole owner   → allowed, and the server soft-deletes
                            the group in the same transaction.
     · GROUP owner with company → `400`: transfer ownership or
                            delete the group. Not offered.
     · DIRECT             → no such concept.

   `allowed: false` means "do not render the control": a button
   whose only possible outcome is a 4xx is worse than no button.
   ========================================================= */

/**
 * @param {object} convo  a view conversation
 * @returns {{allowed: boolean, label: string, title: string, message: string,
 *            confirmLabel: string, toast: string, sub: string}}
 */
export function leaveIntentOf(convo) {
  const owner = convo?.myRole === 'OWNER'
  /* The owner of a group MAY leave when nobody else is left (the server
     retires the group with them). */
  const allowed = !!convo?.isGroup && (!owner || (convo.memberCount || 0) <= 1)

  return {
    allowed,
    label: 'Leave group',
    title: 'Leave group',
    message: `Leave “${convo?.displayTitle}”? You will stop receiving its messages.`
      + (owner ? ' You are the last member, so the group is retired with you.' : ''),
    confirmLabel: 'Leave',
    toast: 'You left the group',
    sub: owner
      ? 'You’re the last member — the group retires with you.'
      : 'You’ll stop receiving its messages.',
  }
}

/**
 * Why I cannot post into this conversation — or `null` when I can.
 *
 * The precedence is the backend's own, in its order: membership first, then
 * restriction, then the group's send mode. Getting the order wrong tells a
 * removed member they are "restricted", which is both wrong and alarming.
 *
 * This lives here, shared, because **two** surfaces need the same answer and
 * they used to disagree. The composer asked the full question; the forward
 * picker asked only "am I an ACTIVE member?" — so it happily offered admins-only
 * groups as forward targets, and the forward bounced
 * with `403 ADMINS_ONLY` after the user had already chosen. Forward re-runs
 * **full send permission against the target** (messages.md §2.3), so the picker
 * has to apply the identical test.
 *
 * Affordance only — the server re-checks every send. The point is not to
 * enforce anything, it is to never offer a door that is locked.
 *
 * @param {object} convo view conversation
 * @returns {string|null} human-readable reason, or null if sending is allowed
 */
export function sendBlockReason(convo) {
  if (!convo) return null
  if (convo.myStatus === 'LEFT' || convo.myStatus === 'REMOVED') {
    return 'You are no longer a member of this conversation.'
  }
  if (convo.myStatus === 'RESTRICTED') {
    return 'You are restricted from posting in this conversation.'
  }
  if (convo.isGroup && convo.settings?.sendMode === 'ADMINS_ONLY' && convo.myRole === 'MEMBER') {
    return 'Only admins can post in this group.'
  }
  return null
}

/** Convenience predicate for list filters. */
export const canSendIn = (convo) => sendBlockReason(convo) === null

export default deleteIntentOf
