/* The owner's three-dots on a profile-grid tile (docs/post-actions BRIEF 4.1): hidden until the tile is hovered or any
   part of it has keyboard focus (always there on touch screens). It is a SIBLING of the tile's button, never inside it. For
   anybody who is not the author it draws nothing. */
import { CardMenu, CardMenuItem, CardMenuSeparator } from '../feed/CardMenu.jsx'
import { showToast } from '../ui.jsx'
import { usePostOwnerActions } from '../../lib/postActions/usePostActions.js'
import { usePostActionText } from '../../lib/postActionStrings.js'

export function GridTileMenu({ post }) {
  const t = usePostActionText()
  const { owner, edit, remove } = usePostOwnerActions(post)
  if (!owner) return null
  const copy = () => { navigator.clipboard?.writeText(`${window.location.origin}/posts/${post.id}`).then(() => showToast(t('post.linkCopied'))).catch(() => {}) }
  return (
    <div className="absolute start-1 top-1 z-10 opacity-0 transition-opacity focus-within:opacity-100 group-hover/tile:opacity-100 pointer-coarse:opacity-100 has-[[data-state=open]]:opacity-100" data-grid-menu>
      <CardMenu label={t('post.optionsFor')} className="size-9 bg-background/85 text-foreground shadow-sm backdrop-blur hover:bg-background sm:size-9">
        <CardMenuItem icon="edit" data-menu="edit" onSelect={edit}>{t('post.edit')}</CardMenuItem>
        <CardMenuItem icon="link" data-menu="copyLink" onSelect={copy}>{t('post.copyLink')}</CardMenuItem>
        <CardMenuSeparator/>
        <CardMenuItem icon="trash" danger data-menu="delete" onSelect={remove}>{t('post.delete')}</CardMenuItem>
      </CardMenu>
    </div>
  )
}
