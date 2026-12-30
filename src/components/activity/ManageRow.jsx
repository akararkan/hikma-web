/* =========================================================
   Your activity: one row (docs/activity-manage BRIEF 4.1, 4.2, 4.4). A thumbnail or the first words, the date, where it is (whose post)
   and a "..." menu that is different per tab. The row's main part is a real link to the thing (keyboard: Tab, Enter); the menu is
   its SIBLING, never inside the link. In Select mode the row gets a checkbox and the whole row toggles it. A post that is no longer
   available is a calm muted row with a Remove button; it carries no text of the post.
   ========================================================= */
import React from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Icon } from '../ui.jsx'
import { CardMenu, CardMenuItem, CardMenuSeparator } from '../feed/CardMenu.jsx'
import { useActivityText } from '../../lib/activityManageStrings.js'
import { rowMenuPlan, openPath } from '../../lib/activityManage/bulk.js'
import { whereLine, audienceLabel, kindLabel } from '../../lib/activityManage/labels.js'
import { shortDate } from '../../lib/activityManage/list.js'
import { editedTimeText } from '../../lib/postActions/format.js'

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'
const THUMB = 'grid size-14 flex-none place-items-center overflow-hidden rounded-card bg-muted text-muted-foreground [&_.ico]:size-5'
const KIND_ICON = { reel: 'video', story: 'story', comment: 'comment', reply: 'reply', post: 'doc' }

function Thumb({ row }) {
  const url = row.content?.thumbUrl
  const icon = KIND_ICON[row.tab === 'posts' ? row.kind : row.tab === 'comments' ? (row.content?.kind === 'reel' ? 'reel' : 'post') : row.kind] || 'doc'
  return (
    <span className={THUMB} aria-hidden="true">
      {url ? <img src={url} alt="" className="size-full object-cover" loading="lazy" decoding="async"/> : <Icon name={icon}/>}
    </span>
  )
}

/** The words of the row: the caption, the comment, or "Photo or video" for a post with no words. */
function titleOf(row, t) {
  if (row.tab === 'comments') return row.text
  if (row.tab === 'likes' && row.kind === 'comment') return row.comment?.text || ''
  return row.content?.caption || (row.kind === 'story' ? t('activity.kindStory') : t('activity.noText'))
}

const ICON_OF = { open: 'external', edit: 'edit', audience: 'lock', delete: 'trash', unlike: 'heart' }

function RowMenu({ row, title, onAction, t }) {
  const plan = rowMenuPlan(row)
  if (!plan.length) return null
  const label = (id) => (id === 'open' ? (row.tab === 'comments' ? t('activity.openPost') : t('activity.open')) : id === 'edit' ? t('activity.edit') : id === 'audience' ? t('activity.changeAudience') : id === 'delete' ? t('activity.delete') : t('activity.unlike'))
  return (
    <CardMenu label={`${t('activity.rowOptions')}: ${title}`.slice(0, 120)} className="-me-1">
      {plan.map((r, i) => (r.id === 'separator'
        ? <CardMenuSeparator key={`s${i}`}/>
        : <CardMenuItem key={r.id} icon={ICON_OF[r.id]} danger={!!r.danger} data-menu={r.id} onSelect={() => onAction(r.id, row)}>{label(r.id)}</CardMenuItem>))}
    </CardMenu>
  )
}

function ManageRowBase({ row, selecting, selected, onToggle, onAction, selfId, locale }) {
  const t = useActivityText()
  const title = row.available ? titleOf(row, t) : t('activity.unavailable')
  const date = shortDate(row.atMs, locale)
  const when = row.tab === 'likes' ? t('activity.likedOn', { date }) : date
  const full = row.atMs ? editedTimeText(row.at, locale) : ''
  const href = openPath(row, selfId)
  const parentPreview = row.tab === 'comments' || (row.tab === 'likes' && row.kind === 'comment') ? row.content?.caption : ''
  const meta = (row.tab === 'posts' ? [kindLabel(row.kind, t), audienceLabel(row.audience, t), when] : [whereLine(row, t), when]).filter(Boolean).join(' \u00b7 ')

  const check = selecting && row.canDelete !== false && (
    <span className="grid size-11 flex-none place-items-center">
      <Checkbox checked={selected} onCheckedChange={() => onToggle(row)} aria-label={t('activity.selectRow', { name: title.slice(0, 80) })} className="size-5 cursor-pointer"/>
    </span>
  )

  if (!row.available) {
    return (
      <li data-nb-row data-row-key={row.key} data-unavailable className={cn('flex items-center gap-3 border-b border-border bg-background px-4 py-3 sm:px-2', selected && 'bg-accent/50')}>
        {check}
        <span className={cn(THUMB, 'rounded-full')} aria-hidden="true"><Icon name="eyeoff"/></span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-callout text-muted-foreground">{t('activity.unavailable')}</span>
          {row.tab === 'comments' && row.text && <span className="line-clamp-1 text-footnote text-muted-foreground" dir="auto">{row.text}</span>}
          {when && <span className="text-footnote text-muted-foreground" title={full}>{when}</span>}
        </span>
        {!selecting && <Button type="button" variant="secondary" size="sm" className={cn('h-10 flex-none cursor-pointer', FOCUS)} onClick={() => onAction('remove', row)} aria-label={`${t('activity.remove')}: ${t('activity.unavailable')}`}>{t('activity.remove')}</Button>}
      </li>
    )
  }

  const body = (
    <>
      <Thumb row={row}/>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="line-clamp-2 break-words text-callout font-medium text-foreground" dir="auto">{title}</span>
        <span className="truncate text-sm text-muted-foreground" title={full}>{meta}</span>
        {parentPreview && <span className="line-clamp-1 break-words text-footnote text-muted-foreground" dir="auto">{parentPreview}</span>}
        {(row.reviewState || row.editedAt || row.content?.expiresAt) && (
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
            {row.reviewState === 'under_review' && <Badge variant="secondary" data-under-review>{t('activity.underReview')}</Badge>}
            {row.reviewState === 'removed' && <Badge variant="secondary">{t('activity.removedByModerators')}</Badge>}
            {row.editedAt && <span className="text-footnote text-muted-foreground">{t('activity.edited')}</span>}
            {row.content?.expiresAt && row.kind === 'story' && <span className="text-footnote text-muted-foreground">{t('activity.expires', { time: editedTimeText(row.content.expiresAt, locale) })}</span>}
          </span>
        )}
      </span>
    </>
  )
  const main = 'flex min-w-0 flex-1 items-center gap-3 rounded-card text-start'
  return (
    <li data-nb-row data-row-key={row.key} className={cn('flex items-center gap-2 border-b border-border bg-background px-4 py-3 sm:px-2', selected && 'bg-accent/50')}>
      {check}
      {selecting
        ? <div className={cn(main, 'cursor-pointer')} onClick={() => { if (row.canDelete !== false) onToggle(row) }}>{body}</div>
        : href
          ? <Link to={href} className={cn(main, FOCUS, 'hover:opacity-90')}>{body}</Link>
          : <div className={main}>{body}</div>}
      {!selecting && <RowMenu row={row} title={title} onAction={onAction} t={t}/>}
    </li>
  )
}

export const ManageRow = React.memo(ManageRowBase)
