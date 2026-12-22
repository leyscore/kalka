import type { DBSchema, IDBPTransaction, StoreNames } from 'idb'

import type { ConversationMeta } from '@/app/ai/chat/history/types'
import type { RunTrace, TraceAsset } from '@/app/ai/chat/trace/types'
import { APP_DATABASE_NAMES, connectAppDatabase, defineAppDatabase } from '@/app/storage/idb'

type ById<Value> = { key: string; value: Value }

export interface ChatDatabase extends DBSchema {
  conversations: ById<ConversationMeta> & { indexes: { document: string } }
  /** Typed as unknown because `toStorableBlobs` changes the shape of the messages. */
  messages: ById<unknown>
  /** The conversation last open in each document, by the document. */
  selected: ById<string>
  /** Conversations removed, so that a save still under way does not bring one back. */
  deleted: ById<true>
  files: ById<FileSystemFileHandle>
  /** Each run a conversation sent, removed with the conversation (`@/app/ai/chat/trace`). */
  runs: { key: [string, string]; value: RunTrace; indexes: { conversation: string } }
  /** Instructions and tool sets runs share, under their fingerprints. */
  traceAssets: ById<TraceAsset>
}

type Stores = StoreNames<ChatDatabase>[]

const definition = defineAppDatabase<ChatDatabase>({
  name: APP_DATABASE_NAMES.chats,
  version: 4,
  callbacks: {
    // Each block takes a database one version further, so an old one passes through them all.
    upgrade(database, from) {
      if (from < 1) {
        const conversations = database.createObjectStore('conversations', { keyPath: 'id' })
        conversations.createIndex('document', 'documentId')
        database.createObjectStore('messages')
        database.createObjectStore('selected')
      }
      if (from < 2) database.createObjectStore('deleted')
      if (from < 3) database.createObjectStore('files')
      if (from < 4) {
        const runs = database.createObjectStore('runs', { keyPath: ['conversationId', 'runId'] })
        runs.createIndex('conversation', 'conversationId')
        database.createObjectStore('traceAssets')
      }
    }
  }
})

/** The chat database: one connection, and transactions that commit whole or not at all. */
export function openChatDatabase() {
  const connection = connectAppDatabase(definition)

  async function within<Names extends Stores, Mode extends 'readonly' | 'readwrite', Result>(
    names: Names,
    mode: Mode,
    work: (transaction: IDBPTransaction<ChatDatabase, Names, Mode>) => Promise<Result>
  ): Promise<Result> {
    const transaction = (await connection.open()).transaction(names, mode)
    try {
      const result = await work(transaction)
      await transaction.done
      return result
    } catch (error) {
      // What failed may have ended the transaction already; either way none of it is kept.
      const ended = transaction.done.catch(() => undefined)
      try {
        transaction.abort()
      } catch {
        console.warn('[Chat history] A transaction had already ended when it failed')
      }
      await ended
      throw error
    }
  }

  return {
    open: () => connection.open(),
    /** Reads one state of the named stores. `work` awaits nothing but the transaction's requests. */
    read: <Names extends Stores, Result>(
      names: Names,
      work: (transaction: IDBPTransaction<ChatDatabase, Names>) => Promise<Result>
    ) => within(names, 'readonly', work),
    /** Changes the named stores together. `work` awaits nothing but the transaction's requests. */
    change: <Names extends Stores, Result>(
      names: Names,
      work: (transaction: IDBPTransaction<ChatDatabase, Names, 'readwrite'>) => Promise<Result>
    ) => within(names, 'readwrite', work)
  }
}
