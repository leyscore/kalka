import type { FileUIPart } from 'ai'

import { revokeImagePreviewURL } from '@/app/ai/attachment/image/prepare'
import {
  imageDraftPresentations,
  preparedImagePresentations
} from '@/app/ai/attachment/image/presentation'
import { snapshotNode } from '@/app/ai/attachment/node/snapshot'
import {
  deleteMessageAttachments,
  setMessageAttachments
} from '@/app/ai/attachment/presentation/store'
import { setVisibleMessageText } from '@/app/ai/chat/presentation'
import { prepareSubmittedImages } from '@/app/ai/chat/submission/images'
import type { ChatInstance, ChatSubmission } from '@/app/ai/chat/submission/types'
import type { EditorStore } from '@/app/editor/active-store'

/** The request as the chat takes it, under the id its message already shows with. */
interface AttachedRequest {
  messageId: string
  text: string
  files?: FileUIPart[]
}

/**
 * Shows a message with its layers and images at once, then prepares what the agent reads of
 * them. A failure takes the message back out, so the composer can restore the draft. The
 * message previews its images from their files, so the composer's previews go with `sending`.
 */
export async function showAttachments(
  chat: ChatInstance,
  editor: EditorStore,
  { modelText, displayText, images, nodes }: ChatSubmission
): Promise<{ request: AttachedRequest; sending: () => void }> {
  const messageId = crypto.randomUUID()
  // Layer attachments are pictured with Skia, loaded the first time a message carries one.
  if (nodes.length > 0) await editor.loadCanvasKit()
  const layers = nodes.flatMap((node) => snapshotNode(editor, messageId, node) ?? [])

  chat.messages = [
    ...chat.messages,
    { id: messageId, role: 'user', parts: [{ type: 'text', text: modelText }] }
  ]
  setVisibleMessageText(messageId, displayText)
  setMessageAttachments(messageId, [...layers, ...imageDraftPresentations(messageId, images)])
  if (images.length === 0) return { request: { messageId, text: modelText }, sending() {} }

  try {
    const { prepared, text, files } = await prepareSubmittedImages(editor, modelText, images)
    return {
      request: { messageId, text, files },
      sending() {
        const pictures = preparedImagePresentations(messageId, images, prepared)
        setMessageAttachments(messageId, [...layers, ...pictures])
        for (const image of images) revokeImagePreviewURL(image.previewURL)
      }
    }
  } catch (error) {
    chat.messages = chat.messages.filter((message) => message.id !== messageId)
    deleteMessageAttachments(messageId)
    throw error
  }
}
