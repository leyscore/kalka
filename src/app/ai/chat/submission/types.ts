import type { Chat } from '@ai-sdk/vue'
import type { UIMessage } from 'ai'

import type { ImageAttachmentDraft } from '@/app/ai/attachment/image/types'
import type { ReferencedNode } from '@/app/ai/chat/context'

/** A message as the composer hands it over. */
export interface ChatSubmission {
  /** What the person wrote, as the chat shows it. */
  displayText: string
  /** The same with the layers it names, for the model. */
  modelText: string
  nodes: ReferencedNode[]
  images: ImageAttachmentDraft[]
}

type Driven = 'messages' | 'status' | 'sendMessage' | 'regenerate' | 'stop'
/** What submissions use of the AI SDK's chat. */
export type ChatInstance = Pick<Chat<UIMessage>, Driven>
