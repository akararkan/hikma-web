/* Who reacted — /posts/:id/reactors.
   Only people YOU may see: the server drops anyone you have blocked or muted,
   deactivated accounts, and anyone whose own activity-sharing setting does not
   include you, so this list never shows more than the "people you follow liked
   this" line did. People you know come first, strongest relationship first. */
import { useNavigate, useParams } from 'react-router-dom'
import { Page, PageHeader } from '@/components/nibras/kit'
import { ReactorsList } from '../components/feed/FeedDialogs.jsx'
import { BackButton } from './FollowRequestsPage.jsx'

export function ReactorsPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  return (
    <Page>
      <PageHeader title="Reactions" back={<BackButton label="Back to the post" onClick={() => navigate(`/posts/${id}`)}/>}/>
      {/* The list itself is the feed's own component (also shown in its dialog); this page is its frame. */}
      <div className="nbp-reactors px-4 sm:px-0"><ReactorsList postId={id} limit={100}/></div>
    </Page>
  )
}
