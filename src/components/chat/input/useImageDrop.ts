import { useDropZone } from '@vueuse/core'
import { toValue, type MaybeRefOrGetter, type Ref } from 'vue'

import { isAttachableImageFile } from '@/app/ai/attachment/image/prepare'

interface ImageDropOptions {
  enabled: MaybeRefOrGetter<boolean>
  onImages: (files: File[]) => void
}

/** While dragging, only the kind and type of each item can be read; the files come with the drop. */
function isImageItem({ kind, type }: DataTransferItem): boolean {
  return kind === 'file' && type.startsWith('image/')
}

/**
 * Hands over the images dropped anywhere on `target`. The event goes on to the window, which
 * opens documents: a drag without an image, such as a `.fig`, and the rest of a mixed drop.
 */
export function useImageDrop(
  target: Ref<HTMLElement | null>,
  { enabled, onImages }: ImageDropOptions
) {
  const zone = useDropZone(target, {
    checkValidity: (items) => toValue(enabled) && [...items].some(isImageItem),
    onDrop(files) {
      const images = files?.filter(isAttachableImageFile) ?? []
      if (images.length) onImages(images)
    }
  })
  return { dragging: zone.isOverDropZone }
}
