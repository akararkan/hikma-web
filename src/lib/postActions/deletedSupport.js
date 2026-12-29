/* Does this server have Recently deleted? One cheap probe, remembered for the tab: a 404 (an older backend) means the feature
   is hidden everywhere (the Activity row, the Settings card); any other answer, or an error that is not a 404, keeps it shown. */
import { isNotFound } from '../../api/errors.js'

let known = null            // null = not asked, true / false = the answer
let pending = null
const subs = new Set()

export function probeDeleted(list) {
  if (known !== null) return Promise.resolve(known)
  if (!pending) {
    pending = Promise.resolve().then(() => list({ limit: 1 }))
      .then(() => true, (e) => !isNotFound(e))
      .then((ok) => { known = ok; pending = null; for (const f of [...subs]) f(); return ok })
  }
  return pending
}
export const deletedKnown = () => known
export const subscribeDeletedKnown = (fn) => { subs.add(fn); return () => subs.delete(fn) }
/** The page found out for itself (it got a 404 or an answer): tell every link. */
export const setDeletedKnown = (v) => { known = !!v; for (const f of [...subs]) f() }
export const resetDeletedSupport = () => { known = null; pending = null }
