import type { DBSchema } from 'idb'

import {
  APP_DATABASE_NAMES,
  binaryStorage,
  connectAppDatabase,
  defineAppDatabase,
  readStoredBinary,
  type StoredBinary
} from '@/app/storage/idb'

import type { DocumentRow } from './row'

/** The files kept of a document: itself and its picture. */
export type FileKind = 'fig' | 'thumb'

/** Changes that are kept together or not at all. */
export interface ShelfWriter {
  row(id: string): Promise<DocumentRow | undefined>
  putRow(row: DocumentRow): Promise<unknown>
  putFile(kind: FileKind, id: string, bytes: Uint8Array): Promise<unknown>
  remove(from: 'meta' | FileKind, id: string): Promise<unknown>
}

/**
 * Where rows and files are kept, knowing nothing of what they mean. `write` runs one change at a
 * time on what it touches, which must wait for nothing but the shelf: a browser commits a
 * transaction as soon as nothing is asked of it.
 */
export interface DocumentShelf {
  rows(): Promise<DocumentRow[]>
  row(id: string): Promise<DocumentRow | undefined>
  file(kind: FileKind, id: string): Promise<Uint8Array | null>
  write<Result>(
    files: FileKind[],
    change: (writer: ShelfWriter) => Promise<Result>
  ): Promise<Result>
}

interface DocumentDatabase extends DBSchema {
  meta: { key: string; value: DocumentRow }
  fig: { key: string; value: StoredBinary }
  thumb: { key: string; value: StoredBinary }
}

const documentDatabase = defineAppDatabase<DocumentDatabase>({
  name: APP_DATABASE_NAMES.localCanvas,
  version: 1,
  callbacks: {
    upgrade(database) {
      const stores = database.objectStoreNames
      if (!stores.contains('meta')) database.createObjectStore('meta', { keyPath: 'id' })
      for (const kind of ['fig', 'thumb'] as const) {
        if (!stores.contains(kind)) database.createObjectStore(kind)
      }
    }
  }
})

export function createDatabaseShelf(): DocumentShelf {
  const database = connectAppDatabase(documentDatabase)
  return {
    rows: async () => (await database.open()).getAll('meta'),
    row: async (id) => (await database.open()).get('meta', id),
    file: async (kind, id) => readStoredBinary(await (await database.open()).get(kind, id)),

    async write(files, change) {
      const stored = await binaryStorage()
      const transaction = (await database.open()).transaction(['meta', ...files], 'readwrite')
      // Listened to from the start: when a request fails, `done` rejects before it is awaited.
      const over = transaction.done.then(
        () => true,
        () => true
      )
      try {
        const result = await change({
          row: (id) => transaction.objectStore('meta').get(id),
          putRow: (row) => transaction.objectStore('meta').put(row),
          putFile: (kind, id, bytes) => transaction.objectStore(kind).put(stored(bytes), id),
          remove: (from, id) => transaction.objectStore(from).delete(id)
        })
        await transaction.done
        return result
      } catch (error) {
        if (!(await Promise.race([over, false]))) transaction.abort()
        throw error
      }
    }
  }
}

/** A shelf that lasts as long as the page, for browsers that keep nothing. */
export function createMemoryShelf(): DocumentShelf {
  const rows = new Map<string, DocumentRow>()
  const files = { fig: new Map<string, Uint8Array>(), thumb: new Map<string, Uint8Array>() }
  let last: Promise<unknown> = Promise.resolve()

  const writer: ShelfWriter = {
    row: async (id) => rows.get(id),
    putRow: async (row) => rows.set(row.id, { ...row }),
    putFile: async (kind, id, bytes) => files[kind].set(id, bytes.slice()),
    remove: async (from, id) => (from === 'meta' ? rows : files[from]).delete(id)
  }
  return {
    rows: async () => [...rows.values()],
    row: (id) => writer.row(id),
    file: async (kind, id) => files[kind].get(id)?.slice() ?? null,
    write(_files, change) {
      const written = last.then(() => change(writer))
      last = written.catch(() => undefined)
      return written
    }
  }
}
