import { toast } from '@/app/shell/ui'

import { askForDrawingKey } from './ask'
import { drawingKeys } from './keys'
import { DrawingKeyError } from './request'
import type { DrawingServiceID } from './services'

const LONGEST_REASON = 240

/** The key of a service, asked for on the spot when there is none; null if it is not given. */
export async function keyOrAsk(service: DrawingServiceID): Promise<string | null> {
  const key = await drawingKeys.read(service)
  if (key) return key
  await askForDrawingKey(service, 'waiting')
  return drawingKeys.read(service)
}

/** Tells why a drawing did not come, in `words`; a refused key is asked for again. */
export function tellDrawingFailure(
  service: DrawingServiceID | null,
  error: unknown,
  words: (reason: string) => string
): void {
  if (service && error instanceof DrawingKeyError) {
    void askForDrawingKey(service, 'refused')
    return
  }
  const reason = error instanceof Error ? error.message : ''
  const shown = reason.length > LONGEST_REASON ? `${reason.slice(0, LONGEST_REASON)}…` : reason
  toast.error(words(shown || 'Network request failed'))
}
