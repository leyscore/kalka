import { useFileDialog } from '@vueuse/core'
import { computed, onScopeDispose, shallowRef } from 'vue'

import {
  createImagePreviewURL,
  isAttachableImageFile,
  isSVGFile,
  rasterizeSVGAttachment,
  revokeImagePreviewURL,
  validateImageAttachmentFile
} from '@/app/ai/attachment/image/prepare'
import {
  IMAGE_ATTACHMENT_MEDIA_TYPES,
  MAX_IMAGE_ATTACHMENTS,
  type ImageAttachmentDraft
} from '@/app/ai/attachment/image/types'

const TOO_MANY = `You can attach up to ${MAX_IMAGE_ATTACHMENTS} images.`

export function releaseImages(images: readonly ImageAttachmentDraft[]) {
  for (const { previewURL } of images) revokeImagePreviewURL(previewURL)
}

/** The images waiting to go with the message: chosen, pasted or dropped, up to the limit. */
export function useImageDrafts(reportError: (message: string) => void) {
  const images = shallowRef<ImageAttachmentDraft[]>([])
  const full = computed(() => images.value.length >= MAX_IMAGE_ATTACHMENTS)
  /** Says so when there is no room for one more. */
  function refuseWhenFull(): boolean {
    if (full.value) reportError(TOO_MANY)
    return full.value
  }
  /** Renewed each time the images are handed over, so one still being drawn joins no later message. */
  let message = Symbol('message')

  const dialog = useFileDialog({
    accept: [...IMAGE_ATTACHMENT_MEDIA_TYPES, 'image/svg+xml'].join(','),
    multiple: true,
    reset: true
  })
  dialog.onChange((chosen) => {
    if (chosen) void add([...chosen])
  })

  /** Attaches files in turn, SVGs drawn as PNGs first; one that cannot be attached says why. */
  async function add(files: File[]) {
    const intended = message
    // Without room nothing is drawn; the room is checked again after each drawing below.
    if (!refuseWhenFull()) {
      for (const file of files) {
        try {
          const picture = isSVGFile(file) ? await rasterizeSVGAttachment(file) : file
          if (intended !== message) return
          if (refuseWhenFull()) break
          const refusal = validateImageAttachmentFile(picture)
          if (refusal) reportError(refusal)
          else {
            const previewURL = createImagePreviewURL(picture)
            images.value = [...images.value, { file: picture, previewURL }]
          }
        } catch (error) {
          reportError(error instanceof Error ? error.message : String(error))
        }
      }
    }
    dialog.reset()
  }

  function remove(image: ImageAttachmentDraft) {
    releaseImages([image])
    images.value = images.value.filter((kept) => kept !== image)
    dialog.reset()
  }

  /** Hands the images over and starts empty. */
  function take(): ImageAttachmentDraft[] {
    const taken = images.value
    message = Symbol('message')
    images.value = []
    dialog.reset()
    return taken
  }

  /** Attaches pasted images in place of the paste; any other paste goes on as usual. */
  function paste(event: ClipboardEvent) {
    const pasted = [...(event.clipboardData?.files ?? [])].filter(isAttachableImageFile)
    if (pasted.length === 0) return
    event.preventDefault()
    void add(pasted)
  }

  onScopeDispose(() => releaseImages(take()))

  return {
    images,
    full,
    choose: () => dialog.open(),
    add,
    paste,
    remove,
    take,
    /** Takes back images that were not sent, ahead of any added since. */
    putBack(unsent: readonly ImageAttachmentDraft[]) {
      images.value = [...unsent, ...images.value]
    }
  }
}
