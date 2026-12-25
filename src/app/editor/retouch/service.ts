import type { DrawingRequest } from '@/app/editor/drawing-services/request'

/** What a service is asked to do to an image, and what makes the new image from its answer. */
export interface Retouching {
  request: DrawingRequest
  apply: (drawn: Uint8Array<ArrayBuffer>) => Promise<Uint8Array<ArrayBuffer>>
}
