/* =========================================================
   ProfileDetails — the public profile detail block shared by /profile (own) and /u/:id (others). A profile is a name, a
   bio, and links and contacts (owner, 2026-12-26), so this shows the join date, profile views, links, contacts and
   attachments. Academic title, institution, madhhab, location, website, ORCID and specializations are not shown.
   Empty sections are omitted. Non-public links / contacts are already filtered server-side on public profiles.
   ========================================================= */
import { Icon, fmt } from './ui.jsx'
import FileChip from './FileChip.jsx'

const hostOf = (url) => url.replace(/^https?:\/\//, '').replace(/\/$/, '')
/* Only web addresses become links; anything else (javascript:, data:…) is not rendered as one. */
const isWeb = (url) => /^https?:\/\/[^\s/]+\.[^\s/]+/i.test(String(url || ''))

const ROW = 'flex min-h-11 min-w-0 items-center gap-3 rounded-lg px-2 py-1.5'
const TILE = 'grid size-9 flex-none place-items-center rounded-full bg-accent text-accent-foreground [&_.ico]:size-4'

function Group({ title, children }) {
  return (
    <div>
      <h2 className="pb-1 text-footnote font-semibold text-muted-foreground">{title}</h2>
      <ul className="grid gap-x-4 sm:grid-cols-2">{children}</ul>
    </div>
  )
}

function Lines({ label, sub, ltr }) {
  return (
    <span className="flex min-w-0 flex-col">
      <b className="truncate text-sm font-semibold text-foreground" dir="auto">{label}</b>
      <span className="truncate text-footnote text-muted-foreground">{ltr ? <bdi dir="ltr">{sub}</bdi> : sub}</span>
    </span>
  )
}

export function ProfileDetails({ u, className = '' }) {
  const facts = [
    u.joinedAt      && { icon: 'star',    text: `Joined ${u.joinedAt}` },
    (u.profileViews > 0) && { icon: 'eye', text: `${fmt(u.profileViews)} profile views` },
  ].filter(Boolean)

  const links = (u.links || []).filter(l => isWeb(l.url))
  const contacts = u.contacts || []
  const files = u.attachments || []
  if (!facts.length && !links.length && !contacts.length && !files.length) return null

  return (
    <section className={'flex flex-col gap-3 ' + className}>
      {facts.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {facts.map((f, i) => <span key={i} className="inline-flex items-center gap-1.5 [&_.ico]:size-3.5"><Icon name={f.icon}/>{f.text}</span>)}
        </div>
      )}

      {links.length > 0 && (
        <Group title="Links">
          {links.map(l => (
            <li key={l.id} className="min-w-0">
              <a href={l.url} target="_blank" rel="noreferrer noopener"
                className={ROW + ' -mx-2 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring'}>
                <span className={TILE}><Icon name="link"/></span>
                <Lines label={l.label} sub={hostOf(l.url)} ltr/>
              </a>
            </li>
          ))}
        </Group>
      )}

      {contacts.length > 0 && (
        <Group title="Contacts">
          {contacts.map(c => (
            <li key={c.id} className="min-w-0">
              <span className={ROW + ' -mx-2'}>
                <span className={TILE}><Icon name="at"/></span>
                <Lines label={c.label} sub={c.value} ltr/>
              </span>
            </li>
          ))}
        </Group>
      )}

      {files.length > 0 && (
        <div>
          <h2 className="pb-1 text-footnote font-semibold text-muted-foreground">Attachments</h2>
          <ul className="flex flex-col gap-2">
            {/* Shared chip: real type badge (PDF/DOCX/ZIP…) instead of one
                generic doc glyph — same renderer as chat and post cards. */}
            {files.map(a => (
              <li key={a.id} className="flex min-w-0 flex-col gap-1">
                <FileChip name={a.name} size={a.size} href={a.url}/>
                {a.description && <span className="text-footnote text-muted-foreground">{a.description}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
