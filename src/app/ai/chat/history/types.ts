import type { Chat } from '@ai-sdk/vue'
import type { UIMessage } from 'ai'

import type { ACPAgentID } from '@kalka/core/constants'

import type { AgentChoice } from '@/app/ai/acp/offer'
import type { AttachmentPresentation } from '@/app/ai/attachment/presentation/types'
import type { ToolChange } from '@/app/ai/tools/changes/types'

import type { ChatDocumentEditor } from './document'

/** The model and effort chosen for each coding agent. */
export type AgentChoices = Partial<Record<ACPAgentID, AgentChoice>>

/** What answers: a model called directly, a coding agent, or Pi, and the model set up for it. */
export interface Answerer {
  backend: 'direct' | 'acp' | 'harness'
  profileId: string | null
  /** Absent in conversations saved before agents had a choice; those follow the latest one. */
  agentChoices?: AgentChoices
}

/** The document a conversation is about, by its lasting name and the one people read. */
interface ConversationDocument {
  documentId: string
  documentName: string
}

/** A conversation as the history lists it. */
export interface ConversationMeta extends Answerer, ConversationDocument {
  id: string
  title: string
  /** A title the person wrote is never replaced by a generated one. */
  titleSource: 'fallback' | 'generated' | 'manual'
  createdAt: string
  updatedAt: string
  /** The app closed while a reply was still being written. */
  interrupted: boolean
}

export interface Conversation extends ConversationMeta {
  messages: ConversationMessage[]
}

/** A message with what the chat shows of it that the model does not read. */
export interface ConversationMessage {
  message: UIMessage
  attachments: AttachmentPresentation[]
  /** What each call changed; absent in conversations saved before that was recorded. */
  toolChanges?: ToolChange[]
  /** What the person wrote, when the model was sent more. */
  displayText?: string
}

export interface ConversationStore {
  list: (documentId?: string) => Promise<ConversationMeta[]>
  read: (id: string) => Promise<Conversation | null>
  write: (conversation: Conversation) => Promise<void>
  rename: (id: string, title: string) => Promise<void>
  remove: (id: string) => Promise<void>

  /** The id a file's conversations are kept under. */
  resolveFile: (handle: FileSystemFileHandle) => Promise<string>
  reassignDocument: (from: string, to: string, name: string) => Promise<void>
  getSelected: (documentId: string) => Promise<string | null>
  select: (documentId: string, id: string) => Promise<void>
}

/** The part of a chat the history follows. */
export type HistoryChat = Pick<Chat<UIMessage>, 'messages' | 'status' | 'stop'>

/** What the history needs from the app around it. */
export interface HistoryRuntime<TChat extends HistoryChat> {
  getEditor: () => ChatDocumentEditor
  ensureChat: (messages?: UIMessage[], sessionId?: string) => Promise<TChat | null>
  resetChat: () => Promise<void>
  /** Who would answer now, for a conversation that starts. */
  answerer: () => Answerer
}
