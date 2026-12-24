import type { ConversationStore } from '@/app/ai/chat/history/types'
import type { EditorStore } from '@/app/editor/active-store'

/** What tells one open document from another, and what it is called. */
export interface ChatDocumentEditor
  extends
    Pick<EditorStore, 'getStorageBinding' | 'getDocumentFilePath'>,
    Pick<EditorStore, 'getSourceIdentity' | 'getRecoveryId'> {
  state: Pick<EditorStore['state'], 'documentName'>
}

/** The identity each file opened in a browser was given, once the chat database knows it. */
const knownFiles = new WeakMap<FileSystemFileHandle, string>()

/** Where the document is saved, when its place has a lasting name. */
function savedPlace(editor: ChatDocumentEditor): string | null {
  const binding = editor.getStorageBinding()
  if (binding) return `storage:${JSON.stringify([binding.providerId, binding.documentId])}`
  const path = editor.getDocumentFilePath()
  return path ? `file:${path}` : null
}

/**
 * The document an editor shows, as conversations are filed under it. A tab's runtime ID would
 * not do: it changes with each opening, while a recovery ID survives an untitled recovery.
 */
export function chatDocumentId(editor: ChatDocumentEditor): string {
  const place = savedPlace(editor)
  if (place) return place
  const { handle } = editor.getSourceIdentity()
  const known = handle && knownFiles.get(handle)
  return known || `recovery:${editor.getRecoveryId()}`
}

/** The same, after asking the store which file a browser's handle stands for. */
export async function resolveChatDocumentId(
  editor: ChatDocumentEditor,
  resolveFile: ConversationStore['resolveFile']
): Promise<string> {
  const { handle } = editor.getSourceIdentity()
  if (handle && !savedPlace(editor) && !knownFiles.has(handle)) {
    knownFiles.set(handle, await resolveFile(handle))
  }
  return chatDocumentId(editor)
}
