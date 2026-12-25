import { shallowRef } from 'vue'

import type { DrawingServiceID } from './services'

/** Why the key is asked for: something waits to be drawn with it, or the service refused the last. */
export type KeyReason = 'waiting' | 'refused'

interface KeyRequest {
  service: DrawingServiceID
  reason?: KeyReason
  /** The window is gone, with a key saved or not. */
  done: () => void
}

/** The key asked for in a small window over the design; null when none is. */
export const drawingKeyRequest = shallowRef<KeyRequest | null>(null)

/** Asks for a service's key where the person is. Ends once they have answered or closed it. */
export function askForDrawingKey(service: DrawingServiceID, reason?: KeyReason): Promise<void> {
  drawingKeyRequest.value?.done()
  return new Promise((resolve) => {
    const request: KeyRequest = {
      service,
      reason,
      done() {
        if (drawingKeyRequest.value === request) drawingKeyRequest.value = null
        resolve()
      }
    }
    drawingKeyRequest.value = request
  })
}
