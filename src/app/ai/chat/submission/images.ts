import type { FileUIPart } from 'ai'
import { fromUint8Array } from 'js-base64'

import {
  analyzeAttachedImages,
  designMessageWithImageFindings
} from '@/app/ai/attachment/image/analyze'
import { prepareImageAttachment } from '@/app/ai/attachment/image/prepare'
import type { ImageAttachmentDraft } from '@/app/ai/attachment/image/types'
import { isACPModelProfile, resolveAIModelRole } from '@/app/ai/models/store'
import type { EditorStore } from '@/app/editor/active-store'

/** Whether the chat talks to a coding agent, which reads images itself, rather than a model. */
function designAgentReadsImages(): boolean {
  return isACPModelProfile(resolveAIModelRole('design')?.profile ?? null)
}

/**
 * Prepares a message's images for the chat. A coding agent gets the images themselves, as
 * files; a model gets what the Vision model found in them, since it may not read images.
 */
export async function prepareSubmittedImages(
  editor: EditorStore,
  text: string,
  images: ImageAttachmentDraft[],
  agentReadsImages: () => boolean = designAgentReadsImages
) {
  const prepared = await Promise.all(images.map(({ file }) => prepareImageAttachment(file)))
  if (!agentReadsImages()) {
    const findings = await analyzeAttachedImages(editor, text, prepared)
    const names = images.map(({ file }) => file.name)
    return { prepared, text: designMessageWithImageFindings(text, names, findings), files: [] }
  }
  const files = prepared.map(({ mediaType, data }, index): FileUIPart => ({
    type: 'file',
    mediaType,
    filename: images[index]?.file.name,
    url: `data:${mediaType};base64,${fromUint8Array(data)}`
  }))
  return { prepared, text, files }
}
