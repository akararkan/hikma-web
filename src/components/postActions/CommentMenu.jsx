/* The three-dots menu of a comment or reply (docs/post-actions BRIEF 4.1): the author gets Edit and Delete (Delete last,
   separated, destructive); everybody else gets Copy and Report. A guest never sees the author's rows. */
import { CardMenu, CardMenuItem, CardMenuSeparator } from '../feed/CardMenu.jsx'
import { commentMenuPlan } from '../../lib/postActions/policy.js'
import { usePostActionText } from '../../lib/postActionStrings.js'

export function CommentMenu({ owner = false, canReport = true, onEdit, onDelete, onReport, onCopy, className = '' }) {
  const t = usePostActionText()
  const plan = commentMenuPlan({ owner, canReport: canReport && typeof onReport === 'function' })
  return (
    <CardMenu label={t('post.commentOptions')} className={'size-9 sm:size-8 ' + className}>
      {plan.map((r, i) => {
        switch (r.id) {
          case 'edit': return <CardMenuItem key={r.id} icon="edit" data-menu="edit" onSelect={onEdit}>{t('post.edit')}</CardMenuItem>
          case 'copy': return <CardMenuItem key={r.id} icon="link" data-menu="copy" onSelect={onCopy}>{t('post.copyText')}</CardMenuItem>
          case 'report': return <CardMenuItem key={r.id} icon="flag" data-menu="report" onSelect={onReport}>{t('post.report')}</CardMenuItem>
          case 'delete': return <CardMenuItem key={r.id} icon="trash" danger data-menu="delete" onSelect={onDelete}>{t('post.delete')}</CardMenuItem>
          case 'separator': return <CardMenuSeparator key={`s${i}`}/>
          default: return null
        }
      })}
    </CardMenu>
  )
}
