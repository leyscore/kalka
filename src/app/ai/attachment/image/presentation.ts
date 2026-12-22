import {
  isImageAttachmentMediaType,
  type ImageAttachmentDraft,
  type PreparedImageAttachment
} from '@/app/ai/attachment/image/types'
import type { ImagePresentation } from '@/app/ai/attachment/presentation/types'

function imagePresentation(
  messageId: string,
  image: Pick<ImagePresentation, 'name' | 'preview' | 'mediaType' | 'originalSize'>
): ImagePresentation {
  return { id: crypto.randomUUID(), messageId, kind: 'image', ...image }
}

/** Images as a message shows them while they are prepared; their size is not known yet. */
export function imageDraftPresentations(
  messageId: string,
  images: readonly ImageAttachmentDraft[]
): ImagePresentation[] {
  return images.map(({ file }) =>
    imagePresentation(messageId, {
      name: file.name,
      preview: file,
      mediaType: isImageAttachmentMediaType(file.type) ? file.type : 'image/png',
      originalSize: { x: 0, y: 0 }
    })
  )
}

/** Images as a sent message keeps them, named after the files they came from. */
export function preparedImagePresentations(
  messageId: string,
  drafts: readonly ImageAttachmentDraft[],
  images: readonly PreparedImageAttachment[]
): ImagePresentation[] {
  return images.map(({ blob, mediaType, originalWidth, originalHeight }, index) =>
    imagePresentation(messageId, {
      name: drafts.at(index)?.file.name ?? `Image ${index + 1}`,
      preview: blob,
      mediaType,
      originalSize: { x: originalWidth, y: originalHeight }
    })
  )
}
