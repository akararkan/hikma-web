/* Renders nothing; runs the ?focus= replay (lib/guest/useFocusParam.js) for the screen it sits in. A component, not a hook call, so a page
   with early returns can mount it only once it has loaded. */
import { useFocusParam } from '../../lib/guest/useFocusParam.js'

export function FocusOnce({ handlers, ready = true }) {
  useFocusParam(handlers, ready)
  return null
}
