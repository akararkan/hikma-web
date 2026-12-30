/* =========================================================
   Route table — generated from the per-domain handler modules.
   ---------------------------------------------------------
   Order matters: the first pattern that matches wins, so the
   domains are composed in the same order the fixture is merged.
   Regenerate with scratchpad/merge.mjs after adding a domain.
   ========================================================= */
import { routes as manage } from './manage.js'
import { routes as users } from './users.js'
import { routes as posts } from './posts.js'
import { routes as moderation } from './moderation.js'
import { routes as textmod } from './textmod.js'
import { routes as reels } from './reels.js'
import { routes as stories } from './stories.js'
import { routes as qna } from './qna.js'
import { routes as research } from './research.js'
import { routes as chat } from './chat.js'
import { routes as platform } from './platform.js'
import { routes as nsc } from './nsc.js'

import { routes as extra } from './extra.js'

export const routes = [
  ...manage,        // Your activity, manage side: its paths sit under /users/me/activity/, so it goes before the legacy activity handlers
  ...users,
  ...posts,
  /* Moderation sits ABOVE reels deliberately. Its own namespace
     (/admin/moderation/**) is unclaimed and could go anywhere, but its fake
     classifier has to screen a story BEFORE the fragment that owns story
     creation writes the row — and the registry has no fall-through, so the
     screening route must be reached first. It hands every clean story straight
     back to reels' handler; see the comment on storyCreateHandler(). */
  ...moderation,
  ...textmod,         // text moderation v2: the author's check, my decisions, appeals (distinct paths under /api/v1/moderation)
  ...stories,       // the playback contract, layered over reels' by-author handler (must not shadow it: distinct paths)
  ...reels,
  ...qna,
  ...research,
  ...chat,
  ...nsc,        // notifications v2 · share · links (distinct paths — must not shadow platform's legacy /notifications)
  ...platform,

  ...extra,
]
