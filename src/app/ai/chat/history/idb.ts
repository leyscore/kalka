import { fromStorableBlobs, toStorableBlobs } from '@/app/ai/chat/history/blobs'
import { openChatDatabase } from '@/app/ai/chat/history/database'
import type { Conversation, ConversationStore } from '@/app/ai/chat/history/types'

/** Tabs opening the same file at once take turns, so they agree on one identity for it. */
const FILE_IDENTITY_LOCK = 'kalka-chat-file-identity'

async function sameFile(saved: FileSystemFileHandle, handle: FileSystemFileHandle) {
  try {
    return await saved.isSameEntry(handle)
  } catch {
    console.warn('[Chat history] Could not compare a saved file handle')
    return false
  }
}

/** Saved conversations: a list row and a transcript each, always written together. */
export function createConversationStore(): ConversationStore {
  const database = openChatDatabase()

  return {
    async list(documentId) {
      const opened = await database.open()
      const rows = await (documentId === undefined
        ? opened.getAll('conversations')
        : opened.getAllFromIndex('conversations', 'document', documentId))
      return rows.toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    },

    async read(id) {
      const [meta, stored] = await database.read(['conversations', 'messages'], (transaction) =>
        Promise.all([
          transaction.objectStore('conversations').get(id),
          transaction.objectStore('messages').get(id)
        ])
      )
      if (!meta) return null
      // Written only by `write` below, from `Conversation['messages']`.
      const messages = fromStorableBlobs(stored ?? []) as Conversation['messages']
      return { ...meta, messages }
    },

    async write({ messages, ...meta }) {
      // Before the transaction opens: waiting on a Blob's bytes inside it would end it.
      const transcript = await toStorableBlobs(messages)
      await database.change(['conversations', 'messages', 'deleted'], async (transaction) => {
        const { id } = meta
        if (await transaction.objectStore('deleted').get(id)) {
          throw new Error('Conversation was deleted')
        }
        const rows = transaction.objectStore('conversations')
        const saved = await rows.get(id)
        // A snapshot taken before the document moved or the person renamed the conversation
        // must not undo either.
        const kept = saved && { documentId: saved.documentId, documentName: saved.documentName }
        const renamed = saved?.titleSource === 'manual' && {
          title: saved.title,
          titleSource: saved.titleSource
        }
        await rows.put({ ...meta, ...kept, ...renamed })
        await transaction.objectStore('messages').put(transcript, id)
      })
    },

    async rename(id, title) {
      const name = title.trim()
      if (!name) return
      await database.change(['conversations'], async (transaction) => {
        const rows = transaction.objectStore('conversations')
        const saved = await rows.get(id)
        if (saved) await rows.put({ ...saved, title: name, titleSource: 'manual' })
      })
    },

    async remove(id) {
      await database.change(
        ['conversations', 'messages', 'selected', 'deleted', 'runs'],
        async (transaction) => {
          await transaction.objectStore('deleted').put(true, id)
          await transaction.objectStore('conversations').delete(id)
          await transaction.objectStore('messages').delete(id)
          const runs = transaction.objectStore('runs')
          for (const run of await runs.index('conversation').getAllKeys(id)) await runs.delete(run)
          const selected = transaction.objectStore('selected')
          const [documents, choices] = await Promise.all([selected.getAllKeys(), selected.getAll()])
          for (const [index, document] of documents.entries()) {
            if (choices[index] === id) await selected.delete(document)
          }
        }
      )
    },

    resolveFile(handle) {
      return navigator.locks.request(FILE_IDENTITY_LOCK, async () => {
        const [ids, handles] = await database.read(['files'], (transaction) => {
          const files = transaction.objectStore('files')
          return Promise.all([files.getAllKeys(), files.getAll()])
        })
        // Comparing handles is asynchronous, so it waits until the transaction is over.
        for (const [index, id] of ids.entries()) {
          const saved = handles.at(index)
          if (saved && (await sameFile(saved, handle))) return id
        }
        const id = `browser-file:${crypto.randomUUID()}`
        await (await database.open()).put('files', handle, id)
        return id
      })
    },

    async reassignDocument(from, to, documentName) {
      await database.change(['conversations', 'selected'], async (transaction) => {
        const rows = transaction.objectStore('conversations')
        for (const row of await rows.index('document').getAll(from)) {
          await rows.put({ ...row, documentId: to, documentName })
        }
        const selected = transaction.objectStore('selected')
        const choice = await selected.get(from)
        if (choice) await selected.put(choice, to)
        if (from !== to) await selected.delete(from)
      })
    },

    async getSelected(documentId) {
      return (await (await database.open()).get('selected', documentId)) ?? null
    },

    async select(documentId, id) {
      await database.change(['conversations', 'selected'], async (transaction) => {
        const saved = await transaction.objectStore('conversations').get(id)
        if (saved?.documentId !== documentId) {
          throw new Error('Conversation belongs to a different document')
        }
        await transaction.objectStore('selected').put(id, documentId)
      })
    }
  }
}
