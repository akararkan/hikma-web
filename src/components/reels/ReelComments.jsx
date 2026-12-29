/* =========================================================
   Reels viewer — comments.

   From 900 px: a side panel BESIDE the video (20rem, 24rem from 1200 px); the reel keeps playing and nothing covers
   it. Below: a bottom drawer. Same content in both. State and every API call live in Reels.jsx; this file draws.

   · Order: the round CommentSort menu in the header (Most relevant / Newest / Oldest — owner, 2026-12-29). The
     creator's pinned comment comes first in every order.
   · A comment and a reply both show `@username`; a row with no handle (a live row from the thin realtime wire)
     shows the name it has.
   · Comment parity with a post: like, reply, edit and delete for the owner, pin for the creator, report for the rest.
   ========================================================= */
import { cn } from '@/lib/utils'
import { Drawer, DrawerContent, DrawerTitle } from '@/components/ui/drawer'
import { Icon, Avatar, Verify, linkify, fmt } from '../ui.jsx'
import { MentionBox } from '../MentionBox.jsx'
import { CommentSort } from '../nibras/CommentSort.jsx'
import { ModerationAlert } from '../Moderation.jsx'
import { ModeratedText } from '../textmod/ModeratedText.jsx'
import { authorOf } from '../../lib/userView.js'
import { formatCount, reelText, shortDateLabel } from '../../lib/reelFormat.js'
import { useMinWidth } from './useMinWidth.js'
import { JoinRow } from '../guest/JoinRow.jsx'

const ICON_BTN = 'grid size-9 flex-none place-items-center rounded-full outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-[1.125rem]'
const META_BTN = 'min-h-8 rounded-sm text-footnote font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring'

function Who({ u }) {
  return (
    <b className="min-w-0 truncate font-semibold text-foreground">
      {u.handle && u.handle !== 'member' ? <bdi dir="ltr">@{u.handle}</bdi> : <bdi>{u.full}</bdi>}
    </b>
  )
}

function LikeButton({ row, label, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={!!row.liked} aria-label={label}
      className={cn('flex min-h-9 min-w-9 flex-none flex-col items-center gap-0.5 self-start rounded-md pt-1 outline-none transition-transform active:scale-90 focus-visible:ring-2 focus-visible:ring-ring [&_.ico]:size-4',
        row.liked ? 'text-like [&_.ico]:fill-like' : 'text-muted-foreground hover:text-foreground')}>
      <Icon name="heart"/><small className="text-xs font-semibold tabular-nums">{row.likes ? fmt(row.likes) : ''}</small>
    </button>
  )
}

function EditRow({ c, onSave }) {
  return (
    <>
      <div className="mt-1 flex items-center gap-1.5">
        <input className="nbr-field" dir="auto" value={c.editValue} autoFocus aria-label="Edit comment"
          onChange={e => c.onEditChange(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') onSave(); if (e.key === 'Escape') { e.stopPropagation(); c.cancelEdit() } }}/>
        <button type="button" className={cn(ICON_BTN, 'bg-primary text-primary-foreground hover:bg-primary disabled:opacity-40')} disabled={c.editBusy || !c.editValue.trim()} onClick={onSave} aria-label="Save edit"><Icon name="check"/></button>
        <button type="button" className={cn(ICON_BTN, 'text-muted-foreground')} onClick={c.cancelEdit} aria-label="Cancel edit"><Icon name="close"/></button>
      </div>
      {c.editErr && <ModerationAlert error={c.editErr} onRetry={onSave} onDismiss={c.clearEditErr}/>}
    </>
  )
}

function Body({ c, onClose, titleSlot }) {
  const { reel, user, lang, digits, now, timeZone, cmts, isSelf } = c
  return (
    <>
      <header className="flex flex-none items-center gap-2 border-b border-border px-4 py-3">
        {titleSlot}
        <span className="text-footnote tabular-nums text-muted-foreground">{formatCount(reel.comments, { lang, digits })}</span>
        <div className="ms-auto flex items-center gap-1">
          {(cmts?.length > 1 || !!c.cNext) && <CommentSort value={c.order} onChange={c.setOrder}/>}
          <button type="button" className={cn(ICON_BTN, 'text-muted-foreground max-sm:size-11')} onClick={onClose} aria-label="Close comments"><Icon name="close"/></button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-width:thin]" data-reel-comments-list>
        {cmts == null ? (
          <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading comments…">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="flex gap-2.5">
                <span className="size-8 flex-none rounded-full bg-skeleton"/>
                <span className="flex flex-1 flex-col gap-2 pt-1"><span className="h-3 w-2/5 rounded-sm bg-skeleton"/><span className="h-3 w-11/12 rounded-sm bg-skeleton"/></span>
              </div>
            ))}
          </div>
        ) : !cmts.length ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-5"><Icon name="comment"/></span>
            <p className="text-sm text-muted-foreground">No comments yet — be the first.</p>
          </div>
        ) : cmts.map(row => {
          const cu = authorOf(row)
          /* Live-synthesized rows carry no author id (the thin wire has no actorId) — never navigate to /u/undefined,
             never show owner/report actions we cannot honestly resolve. */
          const real = !!row.id && !String(row.id).startsWith('tmp-')
          const mine = real && !!user?.id && String(row.author) === String(user.id)
          const pinned = row.pinned || (c.cPinned && String(row.id) === String(c.cPinned))
          const replies = c.repliesMap[row.id]
          const replyN = row.replyCount || replies?.length || 0
          return (
            <div key={row.id} className="flex gap-2.5" data-reel-comment>
              <button type="button" disabled={!row.author} onClick={() => c.openProfile(row.author)} tabIndex={-1} aria-hidden="true" className="flex-none self-start rounded-full leading-none">
                <Avatar initials={cu.initials} color={cu.avc} size={32} src={cu.profileImage}/>
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-1.5 text-sm">
                  <Who u={cu}/>
                  {cu.verified && <Verify/>}
                  {pinned && <span className="inline-flex items-center gap-0.5 text-xs font-bold text-link [&_.ico]:size-3"><Icon name="pin"/>Pinned</span>}
                  {String(row.id).startsWith('tmp-')
                    ? (row._failed
                      ? <button type="button" className="text-xs font-bold text-danger" onClick={() => c.retrySend(row)}>Not sent · {reelText('retry', lang)}</button>
                      : <span className="text-xs text-muted-foreground">Sending…</span>)
                    : <span className="text-xs text-muted-foreground">{row.createdAt ? shortDateLabel(row.createdAt, { now, lang, timeZone, digits }) : row.time}</span>}
                </div>
                {c.editingId === row.id
                  ? <EditRow c={c} onSave={() => c.saveEdit(row.id)}/>
                  : <ModeratedText item={row} own={mine}><p dir="auto" className="mt-0.5 text-callout leading-relaxed text-foreground [overflow-wrap:anywhere]">{linkify(row.body)}</p></ModeratedText>}
                {real && c.editingId !== row.id && (
                  <div className="mt-0.5 flex flex-wrap gap-x-3.5">
                    <button type="button" className={META_BTN} onClick={() => c.startReply(row.id, cu.handle)}>Reply</button>
                    {mine && <button type="button" className={META_BTN} onClick={() => c.startEdit(row)}>Edit</button>}
                    {(mine || isSelf) && <button type="button" className={cn(META_BTN, 'text-danger hover:text-danger')} onClick={() => c.delCmt(row.id)}>Delete</button>}
                    {isSelf && <button type="button" className={META_BTN} onClick={() => c.togglePin(row.id)}>{c.cPinned && String(c.cPinned) === String(row.id) ? 'Unpin' : 'Pin'}</button>}
                    {!mine && row.author && <button type="button" className={META_BTN} onClick={() => c.report(row, 'this comment')}>Report</button>}
                  </div>
                )}
                {real && replyN > 0 && (
                  <button type="button" className={cn(META_BTN, 'mt-1 inline-flex items-center gap-2 font-bold before:h-px before:w-6 before:bg-border')} aria-expanded={!!c.openReplies[row.id]} onClick={() => c.toggleReplies(row.id)}>
                    {c.openReplies[row.id] ? 'Hide replies' : `View ${replyN} ${replyN === 1 ? 'reply' : 'replies'}`}
                  </button>
                )}
                {c.openReplies[row.id] && (replies || []).map((r, ri) => {
                  const ru = authorOf(r)
                  const rReal = !!r.id && !String(r.id).startsWith('tmp-')
                  const rMine = rReal && !!user?.id && String(r.author) === String(user.id)
                  return (
                    <div key={r.id || ri} className="mt-2.5 flex gap-2" data-reel-reply>
                      <button type="button" disabled={!r.author} onClick={() => c.openProfile(r.author)} tabIndex={-1} aria-hidden="true" className="flex-none self-start rounded-full leading-none">
                        <Avatar initials={ru.initials} color={ru.avc} size={24} src={ru.profileImage}/>
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-1.5 text-sm"><Who u={ru}/>{ru.verified && <Verify/>}<span className="text-xs text-muted-foreground">{r.time}</span></div>
                        {c.editingId === r.id
                          ? <EditRow c={c} onSave={() => c.saveEdit(r.id, row.id)}/>
                          : <ModeratedText item={r} own={rMine}><p dir="auto" className="mt-0.5 text-sm leading-relaxed text-foreground [overflow-wrap:anywhere]">{linkify(r.body)}</p></ModeratedText>}
                        {rReal && c.editingId !== r.id && (
                          <div className="mt-0.5 flex flex-wrap gap-x-3.5">
                            <button type="button" className={META_BTN} onClick={() => c.startReply(row.id, ru.handle)}>Reply</button>
                            {rMine && <button type="button" className={META_BTN} onClick={() => c.startEdit(r)}>Edit</button>}
                            {rMine && <button type="button" className={cn(META_BTN, 'text-danger hover:text-danger')} onClick={() => c.delReply(row.id, r.id)}>Delete</button>}
                            {!rMine && r.author && <button type="button" className={META_BTN} onClick={() => c.report(r, 'this reply')}>Report</button>}
                          </div>
                        )}
                      </div>
                      {rReal && <LikeButton row={r} label={r.liked ? 'Unlike reply' : 'Like reply'} onClick={() => c.likeCmt(r.id, row.id)}/>}
                    </div>
                  )
                })}
              </div>
              {real && <LikeButton row={row} label={row.liked ? 'Unlike comment' : 'Like comment'} onClick={() => c.likeCmt(row.id)}/>}
            </div>
          )
        })}
        {c.cNext && cmts && (
          <button type="button" onClick={c.moreComments}
            className="mx-auto min-h-9 flex-none rounded-pill bg-muted px-4 text-sm font-semibold text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">{reelText('loadMore', lang)}</button>
        )}
      </div>

      {c.cErr && <div className="flex-none px-3"><ModerationAlert error={c.cErr} onDismiss={c.clearErr}/></div>}
      {/* One composer, two targets: a banner says which. Cancelling the reply keeps whatever was typed. */}
      {c.replyTo && (
        <div className="flex flex-none items-center gap-1.5 px-4 pt-2 text-footnote font-semibold text-muted-foreground [&_.ico]:size-3.5">
          <Icon name="reply"/>Replying to <bdi dir="ltr">@{c.replyTo.handle}</bdi>
          <button type="button" className={cn(ICON_BTN, 'ms-auto size-8')} onClick={c.cancelReply} aria-label="Cancel reply"><Icon name="close"/></button>
        </div>
      )}
      {c.guest ? (
        <JoinRow action={c.replyTo ? 'reply' : 'comment'} target={c.replyTo ? { kind: 'comment', id: String(c.replyTo.commentId) } : { kind: 'reel', id: String(c.reel.id) }}/>
      ) : !c.enabled ? (
        <div role="status" className="flex-none border-t border-border px-4 py-4 text-center text-sm text-muted-foreground">{reelText('commentsOff', lang)}</div>
      ) : (
        <div className="flex flex-none items-center gap-2.5 border-t border-border px-3 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-3">
          <Avatar initials={(user?.full || 'Y').slice(0, 1).toUpperCase()} size={32} src={user?.profileImage}/>
          <MentionBox className="nbr-field" dir="auto" aria-label={c.replyTo ? `Reply to @${c.replyTo.handle}` : 'Add a comment'}
            placeholder={c.replyTo ? `Reply to @${c.replyTo.handle}…` : 'Add a comment…'} value={c.cText}
            onChange={e => c.onText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') c.post() }}/>
          {c.cText.length > c.max - 50 && <span aria-live="polite" className={cn('flex-none text-xs tabular-nums', c.cText.length > c.max ? 'font-bold text-danger' : 'text-muted-foreground')}>{c.max - c.cText.length}</span>}
          <button type="button" disabled={c.cBusy || !c.cText.trim() || c.cText.length > c.max} onClick={c.post} aria-label={c.replyTo ? 'Post reply' : 'Post comment'}
            className="grid size-11 flex-none place-items-center rounded-full bg-primary text-primary-foreground outline-none transition-transform active:scale-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover disabled:opacity-40 rtl:[&_.ico]:-scale-x-100 [&_.ico]:size-[1.125rem]"><Icon name="send"/></button>
        </div>
      )}
    </>
  )
}

export function ReelComments({ c, onClose }) {
  const side = useMinWidth(900)
  if (side) {
    return (
      <aside aria-label="Comments" data-reel-comments="panel"
        className="flex w-80 flex-none flex-col border-s border-border bg-popover text-popover-foreground lg:w-96">
        <Body c={c} onClose={onClose} titleSlot={<h2 className="text-lg font-semibold">Comments</h2>}/>
      </aside>
    )
  }
  return (
    <Drawer open onOpenChange={(open) => { if (!open) onClose() }}>
      <DrawerContent aria-describedby={undefined} data-reel-comments="drawer"
        className="nb h-[70dvh] max-h-[70dvh] rounded-t-dialog border-border bg-popover text-popover-foreground">
        <Body c={c} onClose={onClose} titleSlot={<DrawerTitle className="text-lg font-semibold">Comments</DrawerTitle>}/>
      </DrawerContent>
    </Drawer>
  )
}

export default ReelComments
