import { notificationMessages } from '@/app/i18n/notifications'
import { openSettings } from '@/app/settings/open'
import { toast } from '@/app/shell/ui'

import { drawingKeys } from './keys'
import { DrawingKeyError } from './request'
import { drawingServiceOf, type DrawingServiceID } from './services'

const LONGEST_REASON = 240

/** The key of a service; without one, says so, opens the settings to give it, and returns null. */
export async function keyOrAsk(service: DrawingServiceID): Promise<string | null> {
  const key = await drawingKeys.read(service)
  if (key) return key
  const { name } = drawingServiceOf(service)
  toast.error(notificationMessages.get().vectorizeCredentialRequired({ provider: name }))
  openSettings('media')
  return null
}

/** Tells why a drawing did not come, in `words`; a refused key opens the settings to replace it. */
export function tellDrawingFailure(error: unknown, words: (reason: string) => string): void {
  if (error instanceof DrawingKeyError) {
    toast.error(notificationMessages.get().vectorizeCredentialFailed({ error: error.message }))
    openSettings('media')
    return
  }
  const reason = error instanceof Error ? error.message : ''
  const shown = reason.length > LONGEST_REASON ? `${reason.slice(0, LONGEST_REASON)}…` : reason
  toast.error(words(shown || 'Network request failed'))
}
