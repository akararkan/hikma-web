/* One post for a visitor (/posts/:id, reached from the canonical /p/:id): the post card, all its media with dots, tags, the author card,
   read-only comments and the join row. Hidden, private, removed and never-existed all end at the same "This content isn't available". */
import React from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { Page } from '@/components/nibras/kit'
import { PostCard } from '../../components/PostCard.jsx'
import { GuestState } from '../../components/guest/GuestState.jsx'
import { GuestComments } from '../../components/guest/GuestComments.jsx'
import { api } from '../../api/index.js'
import { usePublicList } from '../../lib/guest/usePublicList.js'

export function GuestPostPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const focus = params.get('focus')
  const one = usePublicList(async () => ({ items: [await api.guest.post(id)], next: null }), [id])
  const post = one.items[0]
  const commentsRef = React.useRef(null)
  /* A replay may bring a person back with ?focus=comment: bring the comment area into view. */
  React.useEffect(() => { if (post && focus === 'comment') commentsRef.current?.scrollIntoView({ block: 'center' }) }, [post, focus])
  if (one.state !== 'ready' || !post) return <Page><GuestState state={one.state} error={one.error} onRetry={one.retry}/></Page>
  return (
    <Page width="content">
      <PostCard post={post} observeView={false} inlineComments={false} onOpenComments={() => commentsRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })}/>
      <div ref={commentsRef}><GuestComments postId={post.id}/></div>
    </Page>
  )
}

export default GuestPostPage
