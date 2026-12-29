/* The error summary at the top of a step. One live region (role=alert), so a screen reader hears what is wrong as soon as it
   appears; each line that belongs to a field is a button that moves focus to that field. The same sentence also sits under the
   field (aria-describedby) — the summary is the overview, the field line is the place. */
import { Icon } from '../../ui.jsx'
import { useSignupText } from '@/lib/signupStrings'
import { focusField } from './focus.js'

/** errors: [{ field?: 'dom-id', message }] */
export function ErrorSummary({ errors }) {
  const { t } = useSignupText()
  const list = (errors || []).filter(e => e?.message)
  return (
    <div role="alert" aria-live="assertive" aria-atomic="true">
      {list.length > 0 && (
        <div className="grid gap-1.5 rounded-card bg-danger-soft px-3 py-2.5 text-sm text-danger">
          <p className="flex items-center gap-2 font-semibold [&_.ico]:size-4 [&_.ico]:flex-none"><Icon name="alert"/>{list.length > 1 ? t('errorsHeadingMany') : t('errorsHeading')}</p>
          <ul className="grid gap-1 ps-6">
            {list.map((e, i) => (
              <li key={`${e.field || 'form'}-${i}`}>
                {e.field
                  ? <button type="button" onClick={() => focusField(e.field)} className="min-h-6 rounded-sm text-start underline underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring">{e.message}</button>
                  : e.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
