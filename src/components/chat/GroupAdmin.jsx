/* =========================================================
   Group administration — everything chat-groups v2 adds to the info panel.
   ---------------------------------------------------------
   Server-enforced, UI-greyed: every control reads `myPermissions` (useGroupSettings) and the server still answers 403 for
   anything it should refuse. Sections (each self-contained, each rendered only when it applies to me):

     GroupPermissionsSection  who can send media / links / polls / share invites · join approval · slow mode ·
                              new-member limits · history for new members · admins can promote
     GroupInviteSection       create links with expiry / use limit / needs-approval; copy; reset (revokes the others)
     JoinRequestsSection      approve / decline
     GroupPeopleSection       search the roster (Arabic / Kurdish keyboard variants alike), promote / demote / remove /
                              remove and ban / transfer ownership · the ban list with lift
     GroupAuditSection        who changed what, last 90 days, never message content
     GroupNotifSection        mute 8 h / 1 week / always, mentions only (mentions still ring through a mute)
     GroupSafetySection       report the group · leave quietly
     GallerySection           Media · Voice · Files · Links · Locations
     GroupInvitationsBlock    my pending invitations (accept / decline) — rendered by the Requests panel

   Everything uses the app's own list vocabulary (ci-*, rq-btn). Blue for state, red only for destructive actions.
   ========================================================= */
import React from 'react'
import { Icon, showToast, Avatar } from '../ui.jsx'
import { Loader } from '../states.jsx'
import { uiConfirm } from '../Dialog.jsx'
import { api } from '../../api/index.js'
import { REPORT_REASONS } from '../../api/settings.js'
import { Switch } from './Switch.jsx'
import { chatError } from './chatErrors.js'
import {
  SLOW_MODE_PRESETS, HISTORY_MODES, WHO_CAN, NEW_MEMBER_RESTRICT_PRESETS, INVITE_EXPIRY_PRESETS, INVITE_USE_PRESETS,
  MUTE_OPTIONS, memberActions, auditLabel, inviteUrl, DISAPPEARING_PRESETS,
} from '../../lib/chatGroups.js'
import { currentVideoLang } from '../../lib/videoLimit.js'
import { fmtBytes } from '../../lib/fileMeta.js'
import { middleEllipsis } from '../../lib/chatMedia.js'

const toast = (e, fallback) => showToast(chatError(e, fallback), 'err')

function Select({ value, onChange, options, label, disabled, valueKey = 'value' }) {
  return (
    <select className="ci-select" value={String(value ?? '')} aria-label={label} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {options.map(o => <option key={String(o[valueKey])} value={String(o[valueKey])}>{o.label}</option>)}
    </select>
  )
}

/* ------------------------------------------------------------------ permissions */
export function GroupPermissionsSection({ group }) {
  const { settings, perms, update, loading } = group
  const [busy, setBusy] = React.useState(false)
  if (loading || !settings || !perms.changeSettings) return null

  const save = async (patch) => {
    setBusy(true)
    try { await update(patch) } catch (e) { toast(e, 'Could not save that setting') } finally { setBusy(false) }
  }
  const row = (icon, title, sub, control) => (
    <div className="ci-row">
      <Icon name={icon}/>
      <div className="ci-row-body"><div className="ci-row-title">{title}</div>{sub && <div className="ci-row-sub">{sub}</div>}</div>
      {control}
    </div>
  )

  return (
    <div className="ci-section">
      <div className="ci-label">More group controls</div>
      {row('image', 'Who can send photos, files and voice', null,
        <Select value={settings.whoCanSendMedia || 'ALL_MEMBERS'} options={WHO_CAN} label="Who can send media" disabled={busy} onChange={(v) => save({ whoCanSendMedia: v })}/>)}
      {row('link', 'Who can send links', null,
        <Select value={settings.whoCanSendLinks || 'ALL_MEMBERS'} options={WHO_CAN} label="Who can send links" disabled={busy} onChange={(v) => save({ whoCanSendLinks: v })}/>)}
      {row('qna', 'Who can create polls', null,
        <Select value={settings.whoCanCreatePolls || 'ALL_MEMBERS'} options={WHO_CAN} label="Who can create polls" disabled={busy} onChange={(v) => save({ whoCanCreatePolls: v })}/>)}
      {row('share', 'Who can share the invite link', 'Admins only is the safe default.',
        <Select value={settings.whoCanShareInvite || 'ADMINS_ONLY'} options={WHO_CAN} label="Who can share the invite link" disabled={busy} onChange={(v) => save({ whoCanShareInvite: v })}/>)}
      {row('shield', 'Approve new members', 'People joining by link wait for an admin to approve them.',
        <Switch on={!!settings.requireJoinApproval} label="Approve new members" disabled={busy} onChange={(v) => save({ requireJoinApproval: v })}/>)}
      {row('hourglass', 'Slow mode', 'Members can post once per window. Admins are exempt.',
        <Select value={settings.slowModeSeconds || 0} options={SLOW_MODE_PRESETS.map(p => ({ value: p.seconds, label: p.label }))}
          label="Slow mode" disabled={busy} onChange={(v) => save({ slowModeSeconds: Number(v) })}/>)}
      {row('userminus', 'New-member limits', 'Newcomers cannot send links or media for this long.',
        <Select value={settings.newMemberRestrictMinutes || 0} options={NEW_MEMBER_RESTRICT_PRESETS.map(p => ({ value: p.minutes, label: p.label }))}
          label="New-member limits" disabled={busy} onChange={(v) => save({ newMemberRestrictMinutes: Number(v) })}/>)}
      {row('clock', 'History for new members', HISTORY_MODES.find(h => h.value === (settings.historyMode || 'OFF'))?.hint,
        <Select value={settings.historyMode || 'OFF'} options={HISTORY_MODES} label="History for new members" disabled={busy} onChange={(v) => save({ historyMode: v })}/>)}
    </div>
  )
}

/* ------------------------------------------------------------------ invite links */
export function GroupInviteSection({ convoId, group }) {
  const { perms, settings } = group
  const [expiry, setExpiry] = React.useState(168)
  const [uses, setUses] = React.useState(0)
  const [approval, setApproval] = React.useState(false)
  const [links, setLinks] = React.useState([])               // links created in THIS session — the server shows a token once
  const [busy, setBusy] = React.useState(false)
  if (!perms.createInviteLink && !perms.resetInviteLink) return null

  const make = async (rotate) => {
    if (rotate && !(await uiConfirm({ title: 'Reset the invite link?', message: 'Every existing link stops working.', danger: true, confirmLabel: 'Reset' }))) return
    setBusy(true)
    try {
      const body = { expiresInHours: expiry || undefined, maxUses: uses || undefined, requiresApproval: approval }
      const r = rotate ? await api.chatGroups.rotateInvite(convoId, body) : await api.chatGroups.createInvite(convoId, body)
      const token = r?.token
      if (token) setLinks(prev => [{ token, url: r.shareUrl || inviteUrl(token), expiresAt: r.expiresAt, maxUses: r.maxUses }, ...(rotate ? [] : prev)])
      showToast(rotate ? 'Invite link reset' : 'Invite link created')
    } catch (e) { toast(e, 'Could not create the link') } finally { setBusy(false) }
  }
  const copy = async (url) => { try { await navigator.clipboard.writeText(url); showToast('Link copied') } catch { showToast('Could not copy the link') } }

  return (
    <div className="ci-section">
      <div className="ci-label">Invite links</div>
      <div className="ci-row">
        <Icon name="clock"/>
        <div className="ci-row-body"><div className="ci-row-title">Expires</div></div>
        <Select value={expiry} options={INVITE_EXPIRY_PRESETS.map(p => ({ value: p.hours, label: p.label }))} label="Link expiry" onChange={(v) => setExpiry(Number(v))}/>
      </div>
      <div className="ci-row">
        <Icon name="users"/>
        <div className="ci-row-body"><div className="ci-row-title">Use limit</div></div>
        <Select value={uses} options={INVITE_USE_PRESETS.map(p => ({ value: p.uses, label: p.label }))} label="Use limit" onChange={(v) => setUses(Number(v))}/>
      </div>
      <div className="ci-row">
        <Icon name="shield"/>
        <div className="ci-row-body">
          <div className="ci-row-title">Needs approval</div>
          <div className="ci-row-sub">{settings?.requireJoinApproval ? 'The group already approves every new member.' : 'People using this link wait for an admin.'}</div>
        </div>
        <Switch on={approval} label="Needs approval" onChange={setApproval}/>
      </div>
      <div className="ci-invite-actions" style={{ padding: '4px 16px 10px' }}>
        {perms.createInviteLink && <button type="button" className="rq-btn primary" disabled={busy} onClick={() => make(false)}>Create link</button>}
        {perms.resetInviteLink && <button type="button" className="rq-btn danger" disabled={busy} onClick={() => make(true)}>Reset all links</button>}
      </div>
      {links.map(l => (
        <div className="ci-invite" key={l.token}>
          <div className="ci-invite-token" dir="ltr">{l.url}</div>
          <div className="ci-row-sub">Shown once — copy it now.</div>
          <div className="ci-invite-actions"><button type="button" className="rq-btn primary" onClick={() => copy(l.url)}>Copy link</button></div>
        </div>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ join requests */
export function JoinRequestsSection({ convoId, group }) {
  const { perms } = group
  const [rows, setRows] = React.useState(null)
  const [busy, setBusy] = React.useState(null)

  const load = React.useCallback(async () => {
    try { setRows(await api.chatGroups.joinRequests(convoId)) } catch { setRows([]) }
  }, [convoId])
  React.useEffect(() => { if (perms.approveJoinRequests) load() }, [perms.approveJoinRequests, load, group.raw?.pendingJoinRequests])

  if (!perms.approveJoinRequests || !rows?.length) return null
  const decide = async (r, ok) => {
    setBusy(r.userId)
    try {
      await (ok ? api.chatGroups.approveRequest(convoId, r.userId) : api.chatGroups.declineRequest(convoId, r.userId))
      setRows(prev => prev.filter(x => x.userId !== r.userId))
      showToast(ok ? 'Approved' : 'Declined')
    } catch (e) { toast(e, 'Could not update the request') } finally { setBusy(null) }
  }
  return (
    <div className="ci-section">
      <div className="ci-label">Join requests <span className="ci-label-n">· {rows.length}</span></div>
      {rows.map(r => (
        <div className="ci-row" key={r.userId}>
          <Icon name="user"/>
          <div className="ci-row-body">
            <div className="ci-row-title" dir="auto"><bdi>{r.fullName || r.username}</bdi></div>
            {r.username && <div className="ci-row-sub" dir="ltr"><bdi dir="ltr">@{r.username}</bdi></div>}
          </div>
          <button type="button" className="rq-btn primary" disabled={busy === r.userId} onClick={() => decide(r, true)}>Approve</button>
          <button type="button" className="rq-btn" disabled={busy === r.userId} onClick={() => decide(r, false)}>Decline</button>
        </div>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ people: search, roles, bans */
export function GroupPeopleSection({ convo, group, myId, onChanged }) {
  const { perms, settings } = group
  const staff = perms.isStaff
  const [q, setQ] = React.useState('')
  const [rows, setRows] = React.useState(null)
  const [bans, setBans] = React.useState(null)
  const [busy, setBusy] = React.useState(null)

  React.useEffect(() => {
    if (!q.trim()) return undefined
    let alive = true
    const t = setTimeout(async () => {
      try { const r = await api.chatGroups.searchMembers(convo.id, q.trim(), { lang: currentVideoLang(), limit: 20 }); if (alive) setRows(r) }
      catch { if (alive) setRows([]) }
    }, 250)
    return () => { alive = false; clearTimeout(t) }
  }, [q, convo.id])

  const loadBans = React.useCallback(async () => { try { setBans(await api.chatGroups.bans(convo.id)) } catch { setBans([]) } }, [convo.id])
  React.useEffect(() => { if (perms.banMembers) loadBans() }, [perms.banMembers, loadBans])

  const act = async (m, kind) => {
    const name = m.fullName || m.username || 'this member'
    setBusy(m.userId)
    try {
      if (kind === 'remove') {
        if (!(await uiConfirm({ title: `Remove ${name}?`, message: 'They lose access to the group.', danger: true, confirmLabel: 'Remove' }))) return
        await api.chatGroups.removeMember(convo.id, m.userId)
      } else if (kind === 'ban') {
        if (!(await uiConfirm({ title: `Remove and ban ${name}?`, message: 'They cannot rejoin with a link.', danger: true, confirmLabel: 'Remove and ban' }))) return
        await api.chatGroups.removeMember(convo.id, m.userId, { ban: true })
        loadBans()
      } else if (kind === 'promote') await api.chat.members.setRole(convo.id, m.userId, 'ADMIN')
      else if (kind === 'demote') await api.chat.members.setRole(convo.id, m.userId, 'MEMBER')
      else if (kind === 'transfer') {
        if (!(await uiConfirm({ title: `Make ${name} the owner?`, message: 'You become an admin. This cannot be undone by you.', danger: true, confirmLabel: 'Transfer ownership' }))) return
        await api.chat.members.transferOwner(convo.id, m.userId)
      }
      showToast('Done')
      setRows(prev => prev?.filter(r => r.userId !== m.userId || !['remove', 'ban'].includes(kind)))
      onChanged?.()
    } catch (e) { toast(e, 'Could not do that') } finally { setBusy(null) }
  }

  const unban = async (b) => {
    try { await api.chatGroups.unban(convo.id, b.userId); setBans(prev => prev.filter(x => x.userId !== b.userId)); showToast('Ban lifted') }
    catch (e) { toast(e, 'Could not lift the ban') }
  }

  return (
    <div className="ci-section">
      <div className="ci-label">Find a member</div>
      <div className="ci-row" style={{ gap: 8 }}>
        <Icon name="search"/>
        <input className="field" style={{ flex: 1 }} dir="auto" placeholder="Search members" aria-label="Search members" value={q} onChange={e => setQ(e.target.value)}/>
      </div>
      {q.trim() && rows == null && <Loader label="Searching…"/>}
      {q.trim() && rows?.length === 0 && <p className="ci-note">No one matches “{q}”.</p>}
      {q.trim() && rows?.map(m => {
        const a = memberActions({ myRole: convo.myRole, theirRole: m.role, adminsCanPromote: !!settings?.adminsCanPromote, isMe: String(m.userId) === String(myId) })
        return (
          <div className="ci-row" key={m.userId}>
            <Avatar initials={(m.fullName || m.username || '?').slice(0, 2)} size={32}/>
            <div className="ci-row-body">
              <div className="ci-row-title" dir="auto"><bdi>{m.fullName || m.username}</bdi> {m.role !== 'MEMBER' && <span className="ci-chip">{m.role === 'OWNER' ? 'Owner' : 'Admin'}</span>}</div>
            </div>
            {staff && (
              <span className="ci-row-actions">
                {a.promote && <button className="rq-btn" disabled={busy === m.userId} onClick={() => act(m, 'promote')}>Make admin</button>}
                {a.demote && <button className="rq-btn" disabled={busy === m.userId} onClick={() => act(m, 'demote')}>Remove admin</button>}
                {a.remove && <button className="rq-btn danger" disabled={busy === m.userId} onClick={() => act(m, 'remove')}>Remove</button>}
                {a.ban && <button className="rq-btn danger" disabled={busy === m.userId} onClick={() => act(m, 'ban')}>Ban</button>}
                {a.transfer && <button className="rq-btn" disabled={busy === m.userId} onClick={() => act(m, 'transfer')}>Make owner</button>}
              </span>
            )}
          </div>
        )
      })}

      {perms.banMembers && !!bans?.length && (
        <>
          <div className="ci-label" style={{ marginTop: 12 }}>Banned <span className="ci-label-n">· {bans.length}</span></div>
          {bans.map(b => (
            <div className="ci-row" key={b.userId}>
              <Icon name="block"/>
              <div className="ci-row-body"><div className="ci-row-title" dir="auto"><bdi>{b.fullName || b.username || b.userId}</bdi></div></div>
              <button type="button" className="rq-btn" onClick={() => unban(b)}>Lift ban</button>
            </div>
          ))}
        </>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ audit log */
export function GroupAuditSection({ convoId, group }) {
  const [open, setOpen] = React.useState(false)
  const [rows, setRows] = React.useState(null)
  const [more, setMore] = React.useState(true)
  const load = async (beforeId) => {
    try {
      const r = await api.chatGroups.audit(convoId, { beforeId, limit: 30 })
      setRows(prev => (beforeId ? [...(prev || []), ...r] : r)); setMore(r.length >= 30)
    } catch (e) { toast(e, 'Could not load the log'); setRows(prev => prev || []) }
  }
  if (!group.perms.viewAuditLog) return null
  return (
    <div className="ci-section">
      <button type="button" className="ci-row click" aria-expanded={open}
        onClick={() => { setOpen(o => !o); if (!rows) load() }}>
        <Icon name="list"/>
        <div className="ci-row-body">
          <div className="ci-row-title">Admin log</div>
          <div className="ci-row-sub">Who changed what in the last 90 days. No message text.</div>
        </div>
        <Icon name={open ? 'chevup' : 'chevdown'} className="sm"/>
      </button>
      {open && (rows == null ? <Loader label="Loading…"/> : (
        <>
          {!rows.length && <p className="ci-note">Nothing yet.</p>}
          {rows.map(r => (
            <div className="ci-row" key={r.id}>
              <Icon name="dot"/>
              <div className="ci-row-body">
                <div className="ci-row-title">{auditLabel(r.action)}</div>
                <div className="ci-row-sub">{new Date(r.createdAt).toLocaleString()}</div>
              </div>
            </div>
          ))}
          {more && !!rows.length && <button type="button" className="rq-btn" style={{ margin: '6px 16px' }} onClick={() => load(rows[rows.length - 1].id)}>Load more</button>}
        </>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ notifications */
export function GroupNotifSection({ convoId, convo }) {
  const [mute, setMute] = React.useState(convo?.muted ? 'always' : 'off')
  /* Server-backed since BF1: the conversation carries `mentionsOnly`, so the switch opens in its real position. */
  const [mentionsOnly, setMentionsOnly] = React.useState(!!convo?.mentionsOnly)
  const [busy, setBusy] = React.useState(false)
  const serverMentionsOnly = !!convo?.mentionsOnly
  const [seen, setSeen] = React.useState(serverMentionsOnly)
  if (seen !== serverMentionsOnly) { setSeen(serverMentionsOnly); setMentionsOnly(serverMentionsOnly) }
  const save = async (m, mo) => {
    setBusy(true)
    try { await api.chatGroups.setNotificationPrefs(convoId, { mute: m, mentionsOnly: mo }); showToast('Saved') }
    catch (e) { toast(e, 'Could not save'); return false } finally { setBusy(false) }
    return true
  }
  return (
    <div className="ci-section">
      <div className="ci-label">Mute and mentions</div>
      <div className="ci-row">
        <Icon name="bell"/>
        <div className="ci-row-body">
          <div className="ci-row-title">Mute notifications</div>
          <div className="ci-row-sub">When you are mentioned, you are still notified.</div>
        </div>
        <Select value={mute} options={[{ value: 'off', label: 'Not muted' }, ...MUTE_OPTIONS.filter(o => o.value !== 'off')]}
          label="Mute" disabled={busy} onChange={async (v) => { setMute(v); await save(v, mentionsOnly) }}/>
      </div>
      <div className="ci-row">
        <Icon name="at"/>
        <div className="ci-row-body">
          <div className="ci-row-title">Mentions only</div>
          <div className="ci-row-sub">Only messages that mention you make a sound.</div>
        </div>
        <Switch on={mentionsOnly} label="Mentions only" disabled={busy} onChange={async (v) => { setMentionsOnly(v); if (!(await save(mute, v))) setMentionsOnly(!v) }}/>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ report group + quiet leave */
function ReportGroupDialog({ convoId, onClose }) {
  const [reason, setReason] = React.useState('OTHER')
  const [details, setDetails] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const send = async () => {
    setBusy(true)
    try { await api.chatGroups.reportGroup(convoId, { reason, details: details.trim() }); showToast('Thanks — moderators will review this group.'); onClose() }
    catch (e) { toast(e, 'Could not send the report') } finally { setBusy(false) }
  }
  return (
    <div className="ch-modal-overlay" role="dialog" aria-modal="true" aria-label="Report this group" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div className="ch-modal fm-modal">
        <div className="ch-modal-head"><h3><Icon name="flag" className="sm"/>Report this group</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" className="sm"/></button></div>
        <div className="ch-modal-body fm-modal-body fm-form">
          <label className="fm-field"><span>Reason</span>
            <select className="field" value={reason} onChange={e => setReason(e.target.value)}>
              {REPORT_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select></label>
          <label className="fm-field"><span>Details <small>optional</small></span>
            <textarea className="field" rows={3} maxLength={1000} dir="auto" value={details} onChange={e => setDetails(e.target.value)}/></label>
          <p className="ci-note">Moderators review it. Your name is never shown to the people in the group.</p>
          <div className="fm-actions"><button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="btn btn-primary" onClick={send} disabled={busy}>Send report</button></div>
        </div>
      </div>
    </div>
  )
}

export function GroupSafetySection({ convo, group, onLeft }) {
  const [reporting, setReporting] = React.useState(false)
  const quietLeave = async () => {
    const ok = await uiConfirm({ title: 'Leave quietly?', message: 'Only the admins are told that you left.', confirmLabel: 'Leave quietly', danger: true })
    if (!ok) return
    try { await api.chatGroups.leave(convo.id, { quiet: true }); showToast('You left the group'); onLeft?.() }
    catch (e) { toast(e, 'Could not leave the group') }
  }
  const canLeave = convo.myStatus === 'ACTIVE' || convo.myStatus === 'RESTRICTED' || !convo.myStatus
  return (
    <>
      <div className="ci-section">
        <button type="button" className="ci-row click" onClick={() => setReporting(true)}>
          <Icon name="flag"/>
          <div className="ci-row-body"><div className="ci-row-title">Report this group</div>
            <div className="ci-row-sub">Moderators review it. Your name is never shown to the people in it.</div></div>
        </button>
        {canLeave && convo.myRole !== 'OWNER' && (
          <button type="button" className="ci-row click danger" onClick={quietLeave}>
            <Icon name="logout"/>
            <div className="ci-row-body"><div className="ci-row-title">Leave quietly</div>
              <div className="ci-row-sub">Only admins are told. {group?.perms?.isStaff ? '' : 'Others see nothing in the timeline.'}</div></div>
          </button>
        )}
      </div>
      {reporting && <ReportGroupDialog convoId={convo.id} onClose={() => setReporting(false)}/>}
    </>
  )
}

/* ------------------------------------------------------------------ gallery */
const TABS = [['media', 'Media'], ['voice', 'Voice'], ['files', 'Files'], ['links', 'Links'], ['locations', 'Locations']]

export function GallerySection({ convoId, onOpenMedia, onJumpTo }) {
  const [tab, setTab] = React.useState('media')
  const [state, setState] = React.useState({ items: null, next: null, more: false, busy: false })
  const loadFirst = React.useCallback(async (t) => {
    setState({ items: null, next: null, more: false, busy: true })
    try {
      const r = await api.chatGroups.gallery(convoId, t, { limit: 30 })
      setState({ items: r.items, next: r.nextCursor, more: r.hasMore, busy: false })
    } catch { setState({ items: [], next: null, more: false, busy: false }) }
  }, [convoId])
  React.useEffect(() => { loadFirst(tab) }, [tab, loadFirst])

  const loadMore = async () => {
    setState(s => ({ ...s, busy: true }))
    try {
      const r = await api.chatGroups.gallery(convoId, tab, { cursor: state.next, limit: 30 })
      setState(s => ({ items: [...s.items, ...r.items], next: r.nextCursor, more: r.hasMore, busy: false }))
    } catch { setState(s => ({ ...s, busy: false })) }
  }

  const items = state.items || []
  const visuals = items.flatMap(m => (m.media || []).filter(x => x.kind === 'IMAGE' || x.kind === 'VIDEO'))
  return (
    <div className="ci-section">
      <div className="ci-label">Gallery</div>
      <div className="gl-tabs" role="tablist" aria-label="Shared items">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={'gl-tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {state.items == null && <Loader label="Loading…"/>}
      {state.items && !items.length && <p className="ci-note">Nothing shared here yet.</p>}

      {tab === 'media' && !!visuals.length && (
        <div className="ci-grid">
          {visuals.map((m, i) => (
            <button key={(m.storageKey || m.url || '') + i} type="button" className="ci-grid-item" onClick={() => onOpenMedia?.(visuals, i)}
              aria-label={m.kind === 'VIDEO' ? 'Open video' : 'Open image'}>
              {m.kind === 'VIDEO' ? <video src={m.url || undefined} poster={m.thumbnailUrl || undefined} muted preload="metadata"/> : <img src={m.thumbnailUrl || m.url || undefined} alt="" loading="lazy"/>}
            </button>
          ))}
        </div>
      )}
      {tab !== 'media' && items.map(m => {
        const file = (m.media || [])[0]
        return (
          <button key={m.id} type="button" className="ci-row click" onClick={() => onJumpTo?.(m.id)}>
            <Icon name={tab === 'voice' ? 'mic' : tab === 'files' ? 'doc' : tab === 'links' ? 'link' : 'pin'}/>
            <div className="ci-row-body">
              <div className="ci-row-title" dir="auto"><bdi>
                {tab === 'files' ? middleEllipsis(file?.fileName || 'File', 30)
                  : tab === 'locations' ? (m.location?.name || 'Location')
                  : tab === 'voice' ? `Voice message${file?.durationMs ? ` · ${Math.round(file.durationMs / 1000)} s` : ''}`
                  : (m.body || '').slice(0, 80)}
              </bdi></div>
              <div className="ci-row-sub">{[m.sender?.full || m.sender?.handle, file?.bytes ? fmtBytes(file.bytes) : null, m.createdAt ? new Date(m.createdAt).toLocaleDateString() : null].filter(Boolean).join(' · ')}</div>
            </div>
          </button>
        )
      })}
      {state.more && <button type="button" className="rq-btn" style={{ margin: '6px 16px' }} disabled={state.busy} onClick={loadMore}>{state.busy ? 'Loading…' : 'Load more'}</button>}
    </div>
  )
}

/* ------------------------------------------------------------------ my invitations (rendered by the Requests panel) */
export function GroupInvitationsBlock({ onJoined }) {
  const [rows, setRows] = React.useState(null)
  const [busy, setBusy] = React.useState(null)
  React.useEffect(() => { api.chatGroups.invitations().then(setRows).catch(() => setRows([])) }, [])
  if (!rows?.length) return null
  const decide = async (r, ok) => {
    setBusy(r.conversationId)
    try {
      if (ok) { await api.chatGroups.acceptInvitation(r.conversationId); onJoined?.(r.conversationId) } else await api.chatGroups.declineInvitation(r.conversationId)
      setRows(prev => prev.filter(x => x.conversationId !== r.conversationId))
    } catch (e) { toast(e, 'This invitation is no longer valid.') } finally { setBusy(null) }
  }
  return (
    <div className="ci-section">
      <div className="ci-label">Group invitations <span className="ci-label-n">· {rows.length}</span></div>
      {rows.map(r => (
        <div className="ci-row" key={r.conversationId}>
          <Icon name="users"/>
          <div className="ci-row-body">
            <div className="ci-row-title" dir="auto"><bdi>{r.groupTitle || 'A group'}</bdi></div>
            <div className="ci-row-sub">{r.kind === 'REJOIN' ? 'You left this group — confirm to rejoin.' : `Invited by @${r.inviterUsername || 'someone'}`}</div>
          </div>
          <button type="button" className="rq-btn primary" disabled={busy === r.conversationId} onClick={() => decide(r, true)}>{r.kind === 'REJOIN' ? 'Rejoin' : 'Accept'}</button>
          <button type="button" className="rq-btn" disabled={busy === r.conversationId} onClick={() => decide(r, false)}>Decline</button>
        </div>
      ))}
    </div>
  )
}

export { DISAPPEARING_PRESETS }
