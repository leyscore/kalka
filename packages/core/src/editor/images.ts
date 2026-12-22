import type { Fill, SceneGraph } from '@kalka/scene-graph'

import { TRANSPARENT } from '#core/constants'
import { computeImageHash } from '#core/figma-api'

/** Keeps an image file, or a video, in the document; returns the name paints give it. */
export function storeImage(graph: SceneGraph, bytes: Uint8Array): string {
  const hash = computeImageHash(bytes)
  graph.images.set(hash, bytes)
  return hash
}

/** A paint that covers a layer with an image, or with a video and the image it starts from. */
export const coveringFill = (media: Pick<Fill, 'imageHash' | 'videoHash'>): Fill => ({
  ...media,
  type: media.videoHash ? 'VIDEO' : 'IMAGE',
  imageScaleMode: 'FILL',
  color: TRANSPARENT,
  visible: true,
  opacity: 1
})
