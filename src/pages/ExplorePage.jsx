/* =========================================================
   Explore page — /explore

   Two modes, chosen by the URL:

     · no query  → ExploreDiscover: the discovery surface — sticky search, filter pills, a mosaic of photos / albums /
                   reels / videos (feed v2 trending) with trending tags, people, reels, questions and research slotted
                   between rows. See explore/ExploreDiscover.jsx.
     · ?q= / ?type= / ?sound=  → ExploreResults: the classic unified search (posts, reels, questions, ANSWERS, research,
                   people, sounds) that every older link, the top bar and the /search page's "also in Nibras" tabs
                   still point at. Unchanged behaviour.

   Both are kept in their own modules so the discovery grid can be tuned without touching the search page's paging and
   race-handling (which is load-bearing — see the header of explore/ExploreResults.jsx).
   ========================================================= */
import { useSearchParams } from 'react-router-dom'
import ExploreDiscover from './explore/ExploreDiscover.jsx'
import ExploreResults from './explore/ExploreResults.jsx'
import { isSearchMode } from '../lib/exploreTiles.js'

export function ExplorePage() {
  const [params] = useSearchParams()
  return isSearchMode(params) ? <ExploreResults/> : <ExploreDiscover/>
}

export default ExplorePage
