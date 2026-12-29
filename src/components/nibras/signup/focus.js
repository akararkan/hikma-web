/* Move focus to a field by id (after a failed submit: the first field with an error). One frame later, so a field that is
   re-rendered with aria-invalid is the one that gets the focus. Radix triggers and plain inputs are both focusable by id. */
export function focusField(id) {
  if (typeof document === 'undefined' || !id) return
  requestAnimationFrame(() => document.getElementById(id)?.focus())
}
