/* =========================================================
   Settings — /settings/:tab (deep-linkable)
   The full settings surface over the backend Settings module:
   profile & cosmetics, the privacy resolver, audiences, muted
   & keywords, presence, discovery/QR, the notification matrix
   + DND, messages & media cosmetics, storage, security (2FA,
   sessions, login history), data export & deletion, the
   Safety Center, and app policies. From 900 px: a grouped
   section list beside the open section (max 44rem). Below: the
   mobile pattern — a list screen, then the section screen with
   a back button. Each section is a stack of group cards. Panels for the new module
   live in ../components/settings/*; the pre-module panels
   (profile, close friends, email prefs…) remain below.
   ========================================================= */
import React from 'react'
import { useNavigate, useParams, useLocation, Link } from 'react-router-dom'
import { Icon, Avatar, showToast } from '../components/ui.jsx'
import { useImageViewer } from '../components/useImageViewer.jsx'
import { useAuth } from '../context/AuthContext.jsx'
import { validateFiles } from '../lib/fileMeta.js'
import { api } from '../api/index.js'
import { describeUploadError } from '../api/uploadErrors.js'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  SetCard, Stack, ToggleRow, ControlRow, Field, Pick, ItemRow, Skeleton, Loader, EmptyState,
  ROW, ACTIONS, FORM_GRID, DANGER_OUTLINE,
} from '../components/settings/shared.jsx'
import { uiConfirm, SettingsDialogHost, useMinWidth } from '../components/settings/dialogs.jsx'
import { SettingsSearch } from '../components/settings/SettingsSearch.jsx'
import { OverviewPanel } from '../components/settings/OverviewPanel.jsx'
import { AppearancePanel, AccessibilityPanel } from '../components/settings/AppearancePanel.jsx'
import { LanguagePanel } from '../components/settings/LanguagePanel.jsx'
import { PrivacyPanel } from '../components/settings/PrivacyPanel.jsx'
import { AudiencePanel } from '../components/settings/AudiencePanel.jsx'
import { MutedPanel, KeywordsPanel } from '../components/settings/MutedPanel.jsx'
import { PresencePanel, DiscoveryPanel } from '../components/settings/PresencePanel.jsx'
import { NotificationsMatrixPanel, DndPanel, PushTokensPanel } from '../components/settings/NotificationsPanel.jsx'
import { NotificationControls } from '../components/settings/NotificationControls.jsx'
import { MessagesPanel } from '../components/settings/MessagesPanel.jsx'
import { MediaPanel, StoragePanel } from '../components/settings/MediaStoragePanel.jsx'
import { TwoFactorPanel, EmailVerifyPanel, PhonePanel, SecurityScorePanel } from '../components/settings/SecurityExtraPanel.jsx'
import { SessionsPanel, LoginHistoryPanel } from '../components/settings/SessionsPanel.jsx'
import { DataExportPanel, DangerZonePanel } from '../components/settings/DataPanel.jsx'
import { RecentlyDeletedCard } from '../components/postActions/RecentlyDeletedCard.jsx'
import { SafetyReportsPanel, StrikesPanel } from '../components/settings/SafetyPanel.jsx'
import { writeToast } from '../lib/textmod/outcome.js'
import { MyDecisionsPanel } from '../components/textmod/MyDecisionsPanel.jsx'
import { AboutPanel } from '../components/settings/AboutPanel.jsx'
import { ConsentPanel } from '../components/settings/ConsentPanel.jsx'
import { InterestsPanel } from '../components/settings/InterestsPanel.jsx'
import { ContactsDiscoveryPanel } from '../components/settings/ContactsDiscoveryPanel.jsx'
import { MediaLabPanel } from '../components/settings/MediaLabPanel.jsx'
import { ModerationAlert } from '../components/Moderation.jsx'
import { isModerationError } from '../lib/moderation.js'
import { checkFields, nudgeFields, fieldOfBlock, savedNote } from '../lib/textmod/identity.js'
import { textmodText } from '../lib/textmodStrings.js'

/* Platform enums (USER_API §5.3-5.4) + a label helper shared by the link/contact editors. */
const LINK_PLATFORMS = ['PERSONAL_WEBSITE','TWITTER','GITHUB','LINKEDIN','ORCID','GOOGLE_SCHOLAR','RESEARCHGATE','YOUTUBE','FACEBOOK','INSTAGRAM','TELEGRAM','OTHER']
const CONTACT_PLATFORMS = ['EMAIL','TELEGRAM','WHATSAPP','PHONE','VIBER','SIGNAL','SKYPE','OTHER']
const LANGUAGES = [['EN','English'],['AR','العربية'],['KU','کوردی']]
const platformLabel = (p) => !p ? 'Link' : String(p).toLowerCase().split('_').filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ')

function ProfilePanel({ me }) {
  const { refreshUser } = useAuth()
  const [full, setFull] = React.useState(me.full || '')
  const [handle, setHandle] = React.useState(me.handle || '')
  const [bio, setBio] = React.useState(me.bio || '')
  const [lang, setLang] = React.useState(me.contentLanguage || 'EN')
  const [forHire, setForHire] = React.useState(!!me.isForHire)
  const [priv, setPriv] = React.useState(!!me.profileLocked)
  const [busy, setBusy] = React.useState(false)
  const [errs, setErrs] = React.useState({})            // text moderation v2: a refusal per field { full, handle, bio }
  const avatarRef = React.useRef(null); const coverRef = React.useRef(null)
  const { openable, viewer } = useImageViewer()   // the thumbnails here open full-size too

  // Fail fast (image-only, 10MB profile cap) before any bytes move; the server re-checks.
  const takeImage = (e, context) => {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return null
    const { ok, errors } = validateFiles([f], context)
    errors.forEach(({ reason }) => showToast(`${f.name}: ${reason}`))
    return ok[0] || null
  }
  /* The NSFW image gate can refuse either upload (400 MEDIA_NSFW_BLOCKED —
     don't re-pick the same photo) or ask for a retry (503 while screening is
     down). Both carry a user-safe server sentence — show it, not a shrug. */
  const uploadToast = (e, fallback) => showToast(describeUploadError(e)?.message || fallback, 'err')
  const pickAvatar = (e) => { const f = takeImage(e, 'avatar'); if (!f) return; api.users.uploadAvatar(f).then(() => { showToast('Photo updated'); refreshUser() }).catch(err => uploadToast(err, 'Could not upload photo')) }   // §10.4
  const pickCover  = (e) => { const f = takeImage(e, 'cover'); if (!f) return; api.users.uploadCover(f).then(() => { showToast('Cover updated'); refreshUser() }).catch(err => uploadToast(err, 'Could not upload cover')) }   // §10.6

  const save = async () => {
    setBusy(true); setErrs({})
    let identitySaved = false
    const uname = handle.replace(/^@/, '').split('@')[0].trim()   // username is never an email (§8.1 charset)
    const ctx = { handleChanged: !!uname && uname !== me.handle, nameChanged: full.trim() !== (me.full || '').trim(), bioChanged: bio !== (me.bio || '') }
    try {
      /* Text moderation v2, step 1: ask about EVERY changed name, handle and bio BEFORE the first write, so a refusal can never leave a
         half-saved profile. A block stops here with the sentence under the right field; a bio the server would nudge gets the nudge once. */
      const fields = [
        ...(ctx.nameChanged && full.trim() ? [{ key: 'full', surface: 'display_name', text: full.trim() }] : []),
        ...(ctx.handleChanged ? [{ key: 'handle', surface: 'username', text: uname }] : []),
        ...(ctx.bioChanged && bio.trim() ? [{ key: 'bio', surface: 'bio', text: bio }] : []),
      ]
      if (fields.length) {
        const { blocked, nudge } = await checkFields(fields)
        if (Object.keys(blocked).length) { setErrs(blocked); showToast(textmodText('ui.savedNothing'), 'err'); return }
        if ((await nudgeFields(fields, nudge)) === 'edit') return
      }
      const parts = full.trim().split(/\s+/)
      const fname = parts[0] || '', lname = parts.slice(1).join(' ') || parts[0] || ''
      const idRes = await api.users.updateIdentity({                                                  // §9.5 — User-side identity
        fname, lname,
        ...(uname && uname !== me.handle ? { username: uname } : {}),
        preferredLanguage: lang,
      })
      identitySaved = true
      /* A profile is a name, a bio, and links and contacts (owner, 2026-12-26). Tagline, academic title,
         institution, madhhab, location, website, ORCID and specializations are no longer edited here, and are not
         sent, so nothing already stored is overwritten. */
      const profRes = await api.users.updateProfile({                                                // §10.3 — UserProfile-side
        displayName: full.trim(), profileBio: bio, contentLanguage: lang,
        isForHire: forHire, isProfileLocked: priv,
      })
      await refreshUser()
      /* A HELD bio or name is a normal 2xx with `held: true`: saved, but visible to its author alone until it clears. Never "Profile saved". */
      const done = writeToast(idRes?.held ? idRes : profRes, 'Profile saved')
      showToast(done.text, done.kind)
    } catch (e) {
      if (isModerationError(e)) {
        /* The check failed open and the write refused: say which field, and what was (not) saved. The first call refusing saves nothing;
           the second refusing leaves the first saved, and the screen says so instead of pretending. */
        setErrs({ [fieldOfBlock(e, { ...ctx, identitySaved })]: e })
        showToast(textmodText(savedNote(identitySaved)), 'err')
        if (identitySaved) refreshUser?.()
      } else {
        showToast(e?.code === 'USERNAME_ALREADY_EXISTS' ? 'That handle is taken' : (e?.message || 'Could not save'))
      }
    } finally { setBusy(false) }
  }

  return (
    <SetCard id="profile" icon="user" title="Public profile">
      <div className={cn(ROW, 'flex-wrap')}>
        <span {...openable(me.profileImage, { className: 'flex flex-none rounded-full', label: 'View your profile photo' })}>
          <Avatar initials={me.initials} color={me.avc} size={64} src={me.profileImage}/>
        </span>
        <div className="min-w-0 flex-[1_1_10rem]">
          <div className="text-callout font-medium text-foreground">Profile picture</div>
          <p className="text-footnote text-muted-foreground">JPG, PNG or WebP. Square images work best.</p>
        </div>
        <input ref={avatarRef} type="file" hidden accept="image/*" onChange={pickAvatar}/>
        <input ref={coverRef} type="file" hidden accept="image/*" onChange={pickCover}/>
        <div className="flex flex-none gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => coverRef.current?.click()}><Icon name="image"/>Cover</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => avatarRef.current?.click()}><Icon name="upload"/>Upload</Button>
        </div>
      </div>
      <div className={cn(FORM_GRID, 'border-t border-separator')}>
        <Field label="Full name" error={errs.full && <ModerationAlert error={errs.full} onDismiss={() => setErrs(x => ({ ...x, full: null }))}/>}><Input value={full} onChange={e => { setErrs(x => ({ ...x, full: null })); setFull(e.target.value) }} autoComplete="name"/></Field>
        <Field label="Handle" error={errs.handle && <ModerationAlert error={errs.handle} onDismiss={() => setErrs(x => ({ ...x, handle: null }))}/>}><Input dir="ltr" value={'@'+handle.replace(/^@/, '')} onChange={e => { setErrs(x => ({ ...x, handle: null })); setHandle(e.target.value) }} autoCapitalize="none" spellCheck={false}/></Field>
        <Field label="Bio" className="sm:col-span-2" error={errs.bio && <ModerationAlert error={errs.bio} onDismiss={() => setErrs(x => ({ ...x, bio: null }))}/>}><Textarea className="min-h-24" value={bio} onChange={e => { setErrs(x => ({ ...x, bio: null })); setBio(e.target.value) }}/></Field>
        <Field label="Content language"><Pick className="w-full" value={lang} onChange={setLang} options={LANGUAGES}/></Field>
      </div>
      <ToggleRow title="Available for hire" desc="Show an “Available for hire” badge on your profile."
        on={forHire} onToggle={() => setForHire(v => !v)}/>
      <ToggleRow title="Private profile" desc="Only followers can see your posts and research."
        on={priv} onToggle={() => setPriv(v => !v)}/>
      <div className={ACTIONS}>
        <Button type="button" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</Button>
      </div>
      {viewer}
    </SetCard>
  )
}

/* The soft round plate in front of a link / contact row. */
function RowIcon({ name }) {
  return <span className="grid size-9 flex-none place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-4"><Icon name={name}/></span>
}

/* External links manager — POST/DELETE /users/me/links (§9.7-9.9). */
function LinksPanel({ me }) {
  const { refreshUser } = useAuth()
  const [links, setLinks] = React.useState(() => me.links || [])
  const [platform, setPlatform] = React.useState('PERSONAL_WEBSITE')
  const [url, setUrl] = React.useState('')
  const [desc, setDesc] = React.useState('')
  React.useEffect(() => { if (me.id && me.id !== 'me') api.users.profile(me.id).then(u => setLinks(u.links || [])).catch(() => {}) }, [me.id])
  const add = () => {
    const u = url.trim(); if (!u) return
    const label = desc.trim() || platformLabel(platform)
    api.users.addLink({ platform, url: u, description: label, isPublic: true, displayOrder: links.length })
      .then(l => { setLinks(ls => [...ls, { id: l?.id || u, platform, url: u, label }]); setUrl(''); setDesc(''); showToast('Link added'); refreshUser?.() })
      .catch(() => showToast('Could not add link'))
  }
  const remove = (id) => { setLinks(ls => ls.filter(l => l.id !== id)); api.users.removeLink(id).then(() => refreshUser?.()).catch(() => {}); showToast('Link removed') }
  return (
    <SetCard id="links" icon="link" title="Links"
      sub="External profiles — ORCID, GitHub, your site. Shown publicly on your profile.">
      {links.map(l => (
        <ItemRow key={l.id} leading={<RowIcon name="link"/>} title={l.label || platformLabel(l.platform)}
          sub={<bdi dir="ltr">{(l.url || '').replace(/^https?:\/\//, '')}</bdi>}>
          <Button type="button" variant="outline" size="sm" onClick={() => remove(l.id)}>Remove</Button>
        </ItemRow>
      ))}
      <div className={cn(FORM_GRID, links.length > 0 && 'border-t border-separator')}>
        <Field label="Platform"><Pick className="w-full" value={platform} onChange={setPlatform} options={LINK_PLATFORMS.map(p => [p, platformLabel(p)])}/></Field>
        <Field label="Label (optional)"><Input value={desc} onChange={e => setDesc(e.target.value)} placeholder="e.g. My research profile"/></Field>
        <Field label="URL" className="sm:col-span-2"><Input dir="ltr" type="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://…" onKeyDown={e => { if (e.key==='Enter') add() }}/></Field>
      </div>
      <div className={ACTIONS}><Button type="button" size="sm" disabled={!url.trim()} onClick={add}><Icon name="follow"/>Add link</Button></div>
    </SetCard>
  )
}

/* Contact handles manager — POST/DELETE /users/me/contacts (§9.10-9.12). Default-private. */
function ContactsPanel({ me }) {
  const { refreshUser } = useAuth()
  const [contacts, setContacts] = React.useState(() => me.contacts || [])
  const [platform, setPlatform] = React.useState('EMAIL')
  const [value, setValue] = React.useState('')
  const [pub, setPub] = React.useState(false)
  React.useEffect(() => { if (me.id && me.id !== 'me') api.users.profile(me.id).then(u => setContacts(u.contacts || [])).catch(() => {}) }, [me.id])
  const add = () => {
    const v = value.trim(); if (!v) return
    api.users.addContact({ platform, value: v, isPublic: pub })
      .then(c => { setContacts(cs => [...cs, { id: c?.id || v, platform, label: platformLabel(platform), value: v }]); setValue(''); showToast('Contact added'); refreshUser?.() })
      .catch(() => showToast('Could not add contact'))
  }
  const remove = (id) => { setContacts(cs => cs.filter(c => c.id !== id)); api.users.removeContact(id).then(() => refreshUser?.()).catch(() => {}); showToast('Contact removed') }
  return (
    <SetCard id="contacts" icon="at" title="Contacts"
      sub="Direct-message handles. Private by default — toggle public to show one on your profile.">
      {contacts.map(c => (
        <ItemRow key={c.id} leading={<RowIcon name="at"/>} title={c.label || platformLabel(c.platform)} sub={<bdi>{c.value}</bdi>}>
          <Button type="button" variant="outline" size="sm" onClick={() => remove(c.id)}>Remove</Button>
        </ItemRow>
      ))}
      <div className={cn(FORM_GRID, contacts.length > 0 && 'border-t border-separator')}>
        <Field label="Platform"><Pick className="w-full" value={platform} onChange={setPlatform} options={CONTACT_PLATFORMS.map(p => [p, platformLabel(p)])}/></Field>
        <Field label="Handle / address"><Input value={value} onChange={e => setValue(e.target.value)} placeholder="@handle or address" onKeyDown={e => { if (e.key==='Enter') add() }}/></Field>
      </div>
      <ToggleRow title="Show publicly" desc="Off keeps this visible only to you."
        on={pub} onToggle={() => setPub(v => !v)}/>
      <div className={ACTIONS}><Button type="button" size="sm" disabled={!value.trim()} onClick={add}><Icon name="follow"/>Add contact</Button></div>
    </SetCard>
  )
}

/* A person in one of the people lists (close friends, blocked, restricted). */
function PersonRow({ u, size = 40, children }) {
  return (
    <ItemRow leading={<Avatar initials={u.initials} color={u.avc} size={size} src={u.profileImage}/>}
      title={u.full} sub={<bdi dir="ltr">@{u.handle}</bdi>}>
      {children}
    </ItemRow>
  )
}

function CloseFriendsPanel() {
  const [list, setList] = React.useState([])
  const [q, setQ] = React.useState('')
  const [results, setResults] = React.useState([])
  const ids = new Set(list.map(u => u.id))
  React.useEffect(() => { api.closeFriends.list().then(r => setList(r || [])).catch(() => {}) }, [])
  const searchUsers = (term) => { setQ(term); if (term.trim()) api.users.searchList(term, { size: 6 }).then(setResults).catch(() => {}); else setResults([]) }
  const add = (u) => { setList(l => [...l, u]); api.closeFriends.add(u.id).then(() => showToast(`Added ${u.full.split(' ')[0]}`)).catch(() => showToast('They must be following you first')) }
  const remove = (u) => { setList(l => l.filter(x => x.id !== u.id)); api.closeFriends.remove(u.id).catch(() => {}); showToast('Removed') }
  return (
    <SetCard id="close-friends" icon="users" title="Close friends"
      sub="Your inner circle. Stories set to Close friends are shown only to people on this list.">
      <div className="py-3">
        <Input type="search" className="max-sm:h-11" aria-label="Search people to add"
          placeholder="Search people to add…" value={q} onChange={e => searchUsers(e.target.value)}/>
      </div>
      {q && results.filter(u => !ids.has(u.id)).map(u => (
        <PersonRow key={u.id} u={u} size={36}>
          <Button type="button" size="sm" onClick={() => add(u)}><Icon name="follow"/>Add</Button>
        </PersonRow>
      ))}
      {list.length ? list.map(u => (
        <PersonRow key={u.id} u={u}>
          <Button type="button" variant="outline" size="sm" onClick={() => remove(u)}>Remove</Button>
        </PersonRow>
      )) : <EmptyState icon="users" title="No close friends yet" sub="Add people to share close-friends stories with."/>}
    </SetCard>
  )
}

function BlockedPanel() {
  const [list, setList] = React.useState(null)
  React.useEffect(() => { api.users.blocked().then(setList).catch(() => setList([])) }, [])
  const unblock = (u) => { setList(l => l.filter(x => x.id !== u.id)); api.users.unblock(u.id).catch(() => {}); showToast('Unblocked') }
  const sub = 'Blocked people can’t see your posts, follow you, or message you. Blocking is mutual and severs any follows in both directions.'
  if (list === null) return <SetCard id="blocked" icon="block" title="Blocked people" sub={sub}><Skeleton rows={3}/></SetCard>
  return (
    <SetCard id="blocked" icon="block" title="Blocked people" sub={sub}>
      {list.length ? list.map(u => (
        <PersonRow key={u.id} u={u}>
          <Button type="button" variant="outline" size="sm" onClick={() => unblock(u)}>Unblock</Button>
        </PersonRow>
      )) : <EmptyState icon="block" title="You haven’t blocked anyone"/>}
    </SetCard>
  )
}

function EmailPrefsPanel() {
  const [prefs, setPrefs] = React.useState(null)
  React.useEffect(() => { api.users.emailPrefs().then(setPrefs).catch(() => setPrefs({ master:true, social:true, mentions:true, system:true, trending:true })) }, [])
  const toggle = (key) => {
    setPrefs(p => {
      const next = { ...p, [key]: !p[key] }
      api.users.updateEmailPrefs({ [key]: next[key] }).catch(() => {})
      return next
    })
  }
  if (!prefs) return <SetCard id="emails" icon="mail" title="Email preferences"><Skeleton rows={5}/></SetCard>
  const rows = [
    ['master', 'All emails', 'Master switch — turn off to stop all outbound emails.'],
    ['social', 'Social', 'Follows, blocks, and other social interactions.'],
    ['mentions', 'Mentions', 'When someone @mentions you.'],
    ['system', 'System', 'Announcements and account warnings.'],
    ['trending', 'Trending digest', 'Daily roundup of what people are talking about.'],
  ]
  const test = () => api.users.testEmail().then(r => showToast(r?.queued ? `Test email sent to ${r.to}` : (r?.reason || 'No email on file'))).catch(() => showToast('Could not send'))   // §16.3
  const unsub = () => api.users.unsubscribeAll().then(() => { showToast('Unsubscribed from all emails'); setPrefs(p => ({ ...p, master:false })) }).catch(() => showToast('Could not unsubscribe', 'err'))   // §16.4
  return (
    <SetCard id="emails" icon="mail" title="Email preferences"
      sub="Which emails Nibras may send you. These five categories are the mail switch; the per-event grid in Notifications covers in-app and push.">
      {rows.map(([k, title, desc]) => (
        <ToggleRow key={k} title={title} desc={desc} on={!!prefs[k]} onToggle={() => toggle(k)}/>
      ))}
      <div className={ACTIONS}>
        <Button type="button" variant="outline" size="sm" onClick={test}><Icon name="bell"/>Send test email</Button>
        <Button type="button" variant="outline" size="sm" className={DANGER_OUTLINE} onClick={unsub}>Unsubscribe from all</Button>
      </div>
    </SetCard>
  )
}

function RestrictedPanel() {
  const [list, setList] = React.useState(null)
  React.useEffect(() => { api.users.restricted().then(setList).catch(() => setList([])) }, [])   // §11.10
  const unrestrict = (u) => { setList(l => l.filter(x => x.id !== u.id)); api.users.unrestrict(u.id).catch(() => {}); showToast('Restriction removed') }
  const sub = 'Restricted people can still see your content, but their comments are visible only to themselves. They are never told.'
  if (list === null) return <SetCard id="restricted" icon="eye" title="Restricted people" sub={sub}><Skeleton rows={3}/></SetCard>
  return (
    <SetCard id="restricted" icon="eye" title="Restricted people" sub={sub}>
      {list.length ? list.map(u => (
        <PersonRow key={u.id} u={u}>
          <Button type="button" variant="outline" size="sm" onClick={() => unrestrict(u)}>Unrestrict</Button>
        </PersonRow>
      )) : <EmptyState icon="eye" title="No restricted people"/>}
    </SetCard>
  )
}

function SecurityPanel() {
  const { logoutEverywhere } = useAuth()
  const [cur, setCur] = React.useState(''); const [next, setNext] = React.useState(''); const [busy, setBusy] = React.useState(false)
  const change = async () => {
    if (next.length < 8) { showToast('New password must be at least 8 characters', 'err'); return }
    setBusy(true)
    try { await api.auth.changePassword(cur, next); setCur(''); setNext(''); showToast('Password updated') }   // §8.6
    catch (e) { showToast(e?.code === 'INVALID_CREDENTIALS' ? 'Current password is wrong' : (e?.message || 'Could not update password'), 'err') }
    finally { setBusy(false) }
  }
  /* §8.5. The confirm used to promise "You stay signed in here" — the backend
     revokes every refresh token including this one, and logoutEverywhere()
     clears the local session too, so the copy now says what actually happens. */
  const logoutAll = async () => {
    const ok = await uiConfirm({
      title: 'Sign out everywhere?',
      message: 'Every active session ends immediately — on every browser, phone and tablet, including this one. You will need to sign in again.',
      confirmLabel: 'Sign out everywhere', danger: true, icon: 'logout',
    })
    if (ok) logoutEverywhere()
  }
  return (
    <SetCard id="password" icon="lock" title="Password">
      <div className={FORM_GRID}>
        <Field label="Current password"><Input type="password" autoComplete="current-password" value={cur} onChange={e => setCur(e.target.value)} placeholder="••••••••"/></Field>
        <Field label="New password" hint="At least 8 characters."><Input type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} placeholder="At least 8 characters"/></Field>
      </div>
      <div className={cn(ACTIONS, 'justify-between')}>
        <p className="min-w-0 flex-[1_1_12rem] text-footnote text-muted-foreground">Changing your password signs out every other device.</p>
        <Button type="button" disabled={busy || !cur || !next} onClick={change}>{busy ? 'Updating…' : 'Update password'}</Button>
      </div>
      <ControlRow title="Sign out everywhere" desc="Ends every session, including this one.">
        <Button type="button" variant="outline" size="sm" className={DANGER_OUTLINE} onClick={logoutAll}><Icon name="logout"/>Sign out all</Button>
      </ControlRow>
    </SetCard>
  )
}

/* ---------- the grouped, routed frame ---------- */

const NAV = [
  { group: 'Account', items: [
    ['overview', 'grid', 'Overview'],
    ['profile', 'user', 'Profile'],
    ['interests', 'feed', 'What I want to see'],
    ['appearance', 'sparkle', 'Appearance'],
  ]},
  { group: 'Privacy', items: [
    ['privacy', 'lock', 'Privacy'],
    ['audience', 'users', 'Audiences'],
    ['muted', 'mute', 'Muted & hidden'],
    ['blocked', 'block', 'Blocked'],
    ['presence', 'eye', 'Presence'],
    ['discovery', 'globe', 'Discovery'],
    ['consent', 'checks', 'Permissions'],
  ]},
  { group: 'Notifications', items: [
    ['notifications', 'bell', 'Notifications'],
    ['emails', 'mail', 'Emails'],
  ]},
  { group: 'Chat & media', items: [
    ['messages', 'message', 'Messages'],
    ['media', 'image', 'Media & storage'],
  ]},
  { group: 'Security', items: [
    ['security', 'shield', 'Security'],
    ['sessions', 'clock', 'Sessions'],
  ]},
  { group: 'Data & support', items: [
    ['data', 'download', 'Your data'],
    ['safety', 'flag', 'Safety Center'],
    ['about', 'info', 'About'],
  ]},
]
const SLUGS = new Set(NAV.flatMap(g => g.items.map(([slug]) => slug)))
/** slug → {group, label, icon}, for the section heading and the breadcrumb. */
const NAV_BY_SLUG = Object.fromEntries(
  NAV.flatMap(g => g.items.map(([slug, icon, label]) => [slug, { group: g.group, icon, label }])),
)

/** Deep links address a CARD, not just a tab: /settings/security#two-factor
 *  scrolls it into view, moves focus to it (so a keyboard user lands where the
 *  link pointed) and flashes its outline once so the eye finds it too. */
function useCardAnchor(tab) {
  const { hash } = useLocation()
  React.useEffect(() => {
    if (!hash || hash.length < 2) return undefined
    const id = decodeURIComponent(hash.slice(1))
    /* The panel may still be fetching; retry across a few frames rather than
       failing silently on the first paint. */
    let tries = 0
    let raf = 0
    let timer = 0
    const find = () => {
      const el = document.getElementById(id)
      if (!el) {
        if (tries++ < 40) raf = requestAnimationFrame(find)
        return
      }
      el.scrollIntoView({ block: 'start', behavior: 'smooth' })
      el.focus({ preventScroll: true })
      el.classList.add('nbs-flash')
      timer = setTimeout(() => el.classList.remove('nbs-flash'), 1600)
    }
    raf = requestAnimationFrame(find)
    return () => { cancelAnimationFrame(raf); clearTimeout(timer) }
  }, [hash, tab])
}

const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-ring'

/* The section list on a wide screen: one column of links, the open one on `bg-accent`. */
function SideNav({ tab }) {
  return (
    <nav aria-label="Settings sections" className="flex flex-col gap-0.5 pb-6">
      {NAV.map(({ group, items }) => (
        <React.Fragment key={group}>
          <div className="px-3 pb-1 pt-4 text-xs font-semibold text-muted-foreground first:pt-1">{group}</div>
          {items.map(([slug, ic, lab]) => {
            const on = tab === slug
            return (
              <Link key={slug} to={`/settings/${slug}`} aria-current={on ? 'page' : undefined}
                className={cn('flex h-10 items-center gap-3 rounded-md px-3 text-callout font-medium transition-colors [&_.ico]:size-[1.125rem] [&_.ico]:flex-none', FOCUS,
                  on ? 'bg-accent text-accent-foreground' : 'text-foreground hover:bg-accent/60 [&_.ico]:text-muted-foreground')}>
                <Icon name={ic}/><span className="truncate">{lab}</span>
              </Link>
            )
          })}
        </React.Fragment>
      ))}
    </nav>
  )
}

/* The list screen below 900 px — the mobile settings hub: the account card, then grouped rows with a chevron. */
function ListScreen({ me }) {
  return (
    <div className="flex flex-col gap-1 px-4 pb-24 sm:px-6">
      <header className="flex min-h-16 items-center py-3">
        <h1 className="text-2xl font-bold leading-tight text-foreground">Settings</h1>
      </header>
      <SettingsSearch/>
      <Link to="/settings/profile" state={{ fromList: true }} data-nb-row
        className={cn('mt-4 flex items-center gap-3 rounded-card border border-border bg-card p-3 transition-colors hover:bg-accent/40', FOCUS)}>
        <Avatar initials={me.initials} color={me.avc} size={56} src={me.profileImage}/>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg font-semibold text-foreground">{me.full || me.handle || 'Your account'}</span>
          <span className="block truncate text-footnote text-muted-foreground">{me.handle ? <><bdi dir="ltr">@{me.handle}</bdi> · </> : null}Edit profile</span>
        </span>
        <span className="flex-none text-muted-foreground [&_.ico]:size-4 rtl:[&_.ico]:-scale-x-100"><Icon name="chevright"/></span>
      </Link>
      <nav aria-label="Settings sections" className="flex flex-col">
        {NAV.map(({ group, items }) => (
          <section key={group} aria-label={group}>
            <h2 className="px-1 pb-2 pt-6 text-footnote font-semibold text-muted-foreground">{group}</h2>
            <div className="overflow-hidden rounded-card border border-border bg-card">
              {items.map(([slug, ic, lab]) => (
                <Link key={slug} to={`/settings/${slug}`} state={{ fromList: true }} data-nb-row
                  className={cn('flex min-h-14 items-center gap-3 border-t border-separator px-3 text-callout font-medium text-foreground transition-colors first:border-t-0 hover:bg-accent/40 focus-visible:ring-inset', FOCUS)}>
                  <span className="grid size-8 flex-none place-items-center rounded-sm bg-accent text-accent-foreground [&_.ico]:size-[1.125rem]"><Icon name={ic}/></span>
                  <span className="min-w-0 flex-1 truncate">{lab}</span>
                  <span className="flex-none text-muted-foreground [&_.ico]:size-4 rtl:[&_.ico]:-scale-x-100"><Icon name="chevright"/></span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </nav>
    </div>
  )
}

export function SettingsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { tab: rawTab } = useParams()
  const { hash, state: navState } = useLocation()
  /* From 900 px: the section list and the open section side by side. Below: the list is its own screen. */
  const wide = useMinWidth(900)
  const known = SLUGS.has(rawTab)
  const tab = known ? rawTab : (wide ? 'overview' : null)
  const meta = tab ? NAV_BY_SLUG[tab] : null
  const headRef = React.useRef(null)

  /* URL, highlight and content must agree: a typo like /settings/securty used to
     render one section while the address bar said something else. On a wide
     screen the bare /settings opens the first section; on a narrow one it IS
     the list screen. */
  const target = known ? null : (wide ? '/settings/overview' : (rawTab ? '/settings' : null))
  React.useEffect(() => {
    if (target) navigate(target, { replace: true })
  }, [target, navigate])

  /* Changing section is a navigation: name the page, move the reader to the new
     heading, and start at the top — unless a #card anchor owns the scroll. */
  React.useEffect(() => {
    document.title = meta ? `${meta.label} · Settings · Nibras` : 'Settings · Nibras'
    if (hash) return
    window.scrollTo({ top: 0 })
    headRef.current?.focus({ preventScroll: true })
  }, [tab, meta, hash])

  useCardAnchor(tab)

  // Hook-phase placeholder only — the render below is guarded on `user`.
  const me = user || { initials:'', avc:'' }

  // No invented "@you" identity on the corrupt-cache race — loader instead.
  if (!user) {
    return <div className="nb mx-auto w-full max-w-[44rem] px-4 py-6 sm:px-6"><Loader label="Loading settings…"/></div>
  }

  const body = tab && {
    overview: <OverviewPanel/>,
    profile: <Stack><ProfilePanel me={me}/><LinksPanel me={me}/><ContactsPanel me={me}/></Stack>,
    interests: <InterestsPanel/>,
    appearance: <Stack><AppearancePanel/><LanguagePanel/><AccessibilityPanel/></Stack>,
    privacy: <PrivacyPanel/>,
    audience: <Stack><CloseFriendsPanel/><AudiencePanel/></Stack>,
    muted: <Stack><MutedPanel/><KeywordsPanel/><RestrictedPanel/></Stack>,
    blocked: <BlockedPanel/>,
    presence: <PresencePanel/>,
    discovery: <Stack><DiscoveryPanel/><ContactsDiscoveryPanel/></Stack>,
    consent: <ConsentPanel/>,
    notifications: <Stack><NotificationControls/><NotificationsMatrixPanel/><DndPanel/><PushTokensPanel/></Stack>,
    emails: <EmailPrefsPanel/>,
    messages: <MessagesPanel/>,
    media: <Stack><MediaPanel/><MediaLabPanel/><StoragePanel/></Stack>,
    // Card order mirrors the checkup list: two_factor, then recovery/email_verified (one card).
    security: <Stack><SecurityScorePanel/><TwoFactorPanel/><EmailVerifyPanel/><SecurityPanel/><PhonePanel/></Stack>,
    sessions: <Stack><SessionsPanel/><LoginHistoryPanel/></Stack>,
    data: <Stack><DataExportPanel/><RecentlyDeletedCard/><DangerZonePanel/></Stack>,
    safety: <Stack><SafetyReportsPanel/><MyDecisionsPanel/><StrikesPanel/></Stack>,
    about: <AboutPanel/>,
  }[tab]

  /* Back from a section on a narrow screen: step back in history when the list is what is behind us,
     otherwise (a deep link, a refresh) go to the list. */
  const back = () => { if (navState?.fromList) navigate(-1); else navigate('/settings') }

  if (!wide && !tab) {
    return (
      <div className="nb nb-settings mx-auto w-full max-w-[44rem]">
        <ListScreen me={me}/>
        <SettingsDialogHost/>
      </div>
    )
  }

  return (
    <div className="nb nb-settings mx-auto flex w-full max-w-[66rem] items-start md:gap-8 md:px-6">
      {wide && (
        <aside className="sticky top-0 flex max-h-dvh w-64 flex-none flex-col self-start overflow-y-auto pe-1 [scrollbar-width:thin]">
          <header className="flex min-h-16 items-center px-3 py-3">
            <h1 className="text-2xl font-bold leading-tight text-foreground">Settings</h1>
          </header>
          <div className="px-1 pb-2"><SettingsSearch/></div>
          <SideNav tab={tab}/>
        </aside>
      )}

      <div className="min-w-0 flex-1 pb-24 md:max-w-[44rem]">
        <header className="sticky top-14 z-20 flex min-h-16 items-center gap-2 bg-background/90 px-2 py-3 backdrop-blur sm:top-0 md:static md:bg-transparent md:px-1 md:backdrop-blur-none">
          {!wide && (
            <Button type="button" variant="ghost" size="icon-lg" aria-label="Back to settings" onClick={back}
              className="flex-none rtl:[&_.ico]:-scale-x-100 [&_.ico]:size-5">
              <Icon name="chevleft"/>
            </Button>
          )}
          {meta && (
            <div className="min-w-0 flex-1">
              {wide && <p className="text-footnote font-medium text-muted-foreground">{meta.group}</p>}
              {React.createElement(wide ? 'h2' : 'h1', {
                ref: headRef, tabIndex: -1,
                className: 'truncate text-2xl font-bold leading-tight text-foreground outline-none',
              }, meta.label)}
            </div>
          )}
        </header>
        <div className="px-4 pt-2 md:px-0">{body}</div>
      </div>
      <SettingsDialogHost/>
    </div>
  )
}
