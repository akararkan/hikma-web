/* A labelled field: visible label, an optional hint, one error line. The control gets the ids it needs
   (aria-describedby to the hint and the error, aria-invalid) through a render function, so every step wires them the same way. */
import { Label } from '@/components/ui/label'

export function Field({ id, label, hint, error, optional, optionalText, children }) {
  const hintId = hint ? `${id}-hint` : undefined
  const errId = error ? `${id}-err` : undefined
  const describedBy = [errId, hintId].filter(Boolean).join(' ') || undefined
  return (
    <div className="grid gap-1.5">
      {label ? (
        <Label htmlFor={id} className="text-sm font-medium">
          {label}{optional ? <span className="font-normal text-muted-foreground"> · {optionalText}</span> : null}
        </Label>
      ) : null}
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })}
      {error ? <p id={errId} className="text-footnote text-danger">{error}</p> : null}
      {hint ? <p id={hintId} className="text-footnote text-muted-foreground">{hint}</p> : null}
    </div>
  )
}
