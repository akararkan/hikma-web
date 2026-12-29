/* /unavailable — where a notification (or any deep link) lands when its target cannot be opened. */
import { Page } from '@/components/nibras/kit'
import { UnavailableCard } from '../components/Unavailable.jsx'

export function UnavailablePage() {
  return <Page className="grid min-h-[70dvh] place-items-center px-4"><UnavailableCard signedIn/></Page>
}
