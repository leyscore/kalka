import type { DBSchema } from 'idb'

import type { RecoverySnapshotMeta, SnapshotShelf } from '@/app/document/recovery/types'
import {
  APP_DATABASE_NAMES,
  binaryStorage,
  connectAppDatabase,
  defineAppDatabase,
  readStoredBinary,
  type StoredBinary
} from '@/app/storage/idb'

/** A snapshot is two rows under its ID, so listing them reads no document. */
interface RecoveryDatabase extends DBSchema {
  meta: { key: string; value: RecoverySnapshotMeta }
  fig: { key: string; value: StoredBinary }
}

const TABLES = ['meta', 'fig'] as const

const recoveryDatabase = defineAppDatabase<RecoveryDatabase>({
  name: APP_DATABASE_NAMES.recovery,
  version: 1,
  callbacks: {
    upgrade(database) {
      const made = database.objectStoreNames
      if (!made.contains('meta')) database.createObjectStore('meta', { keyPath: 'id' })
      if (!made.contains('fig')) database.createObjectStore('fig')
    }
  }
})

/** Snapshots in this browser's database, which outlive the page and a crash. */
export function createDatabaseShelf(): SnapshotShelf {
  const connection = connectAppDatabase(recoveryDatabase)
  const open = () => connection.open()
  return {
    rows: async () => (await open()).getAll('meta'),
    async find(id) {
      const both = (await open()).transaction(TABLES)
      const [row, stored] = await Promise.all([
        both.objectStore('meta').get(id),
        both.objectStore('fig').get(id),
        both.done
      ])
      const figBytes = await readStoredBinary(stored)
      return row && figBytes ? { ...row, figBytes } : null
    },
    async put({ figBytes, ...row }) {
      const database = await open()
      const toStored = await binaryStorage()
      const both = database.transaction(TABLES, 'readwrite')
      await Promise.all([
        both.objectStore('meta').put(row),
        both.objectStore('fig').put(toStored(figBytes), row.id),
        both.done
      ])
    },
    async drop(id) {
      const both = (await open()).transaction(TABLES, 'readwrite')
      const emptied = TABLES.map((table) => {
        const rows = both.objectStore(table)
        return id === undefined ? rows.clear() : rows.delete(id)
      })
      await Promise.all([...emptied, both.done])
    }
  }
}
