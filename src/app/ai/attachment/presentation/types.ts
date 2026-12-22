import type { SceneNode, Vector } from '@kalka/scene-graph'

import type { ImageAttachmentMediaType } from '@/app/ai/attachment/image/types'

/** Something sent with a message, as the transcript shows it. */
interface Presentation<Kind extends string> {
  id: string
  messageId: string
  kind: Kind
  name: string
  preview: Blob
  originalSize: Vector
}

export interface ImagePresentation extends Presentation<'image'> {
  mediaType: ImageAttachmentMediaType
}

export interface NodePresentation extends Presentation<'node'> {
  nodeId: string
  nodeType: SceneNode['type']
}

export type AttachmentPresentation = ImagePresentation | NodePresentation
