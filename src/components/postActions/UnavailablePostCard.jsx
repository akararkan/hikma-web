/* A saved (or shared) post that was deleted since: a calm card in the post's place, never an error screen
   (docs/post-actions BRIEF 4.4). It carries no text of the deleted post; Saved offers "Remove from saved". */
import { Button } from '@/components/ui/button'
import { Icon } from '../ui.jsx'
import { usePostActionText } from '../../lib/postActionStrings.js'

export function UnavailablePostCard({ id, onRemove, className = '' }) {
  const t = usePostActionText()
  return (
    <article data-nb-row data-post-unavailable={id} className={'flex items-center gap-3 bg-background px-4 py-4 sm:px-2 ' + className}>
      <span className="grid size-11 flex-none place-items-center rounded-full bg-muted text-muted-foreground" aria-hidden="true"><Icon name="eyeoff"/></span>
      <p className="min-w-0 flex-1 text-sm text-foreground" role="status">{t('post.unavailable')}</p>
      {onRemove && <Button type="button" variant="secondary" size="sm" className="h-10 flex-none cursor-pointer" onClick={() => onRemove(id)}>{t('post.removeFromSaved')}</Button>}
    </article>
  )
}
