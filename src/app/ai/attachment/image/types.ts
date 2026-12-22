export const MAX_IMAGE_ATTACHMENTS = 4

export const IMAGE_ATTACHMENT_MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

/** The images vision models read. */
export type ImageAttachmentMediaType = (typeof IMAGE_ATTACHMENT_MEDIA_TYPES)[number]

export function isImageAttachmentMediaType(value: string): value is ImageAttachmentMediaType {
  return IMAGE_ATTACHMENT_MEDIA_TYPES.some((mediaType) => mediaType === value)
}

/** An image in the composer, before its message is sent. */
export interface ImageAttachmentDraft {
  file: File
  previewURL: string
}

/** An image as it is sent: decoded, shrunk to fit, and encoded again. */
export interface PreparedImageAttachment {
  data: Uint8Array
  blob: Blob
  mediaType: ImageAttachmentMediaType
  originalWidth: number
  originalHeight: number
  width: number
  height: number
}
