import { createDatabaseShelf } from '@/app/document/recovery/shelves/database'
import { createMemoryShelf } from '@/app/document/recovery/shelves/memory'
import { recoverySourcePath } from '@/app/document/recovery/source-path'
import type {
  RecoverySnapshot,
  RecoverySnapshotInput,
  RecoverySnapshotMeta,
  SnapshotShelf
} from '@/app/document/recovery/types'
import { createTaskQueue } from '@/app/runtime/mutex'

function snapshotOf(input: RecoverySnapshotInput): RecoverySnapshot {
  const { id, documentName, figBytes } = input
  return {
    formatVersion: 1,
    id,
    documentName: documentName || 'Untitled',
    ...recoverySourcePath(input),
    figBytes,
    byteLength: figBytes.byteLength,
    updatedAt: new Date().toISOString()
  }
}

/** Every snapshot `from` still gives up, moved to `to`. */
async function carryOver(from: SnapshotShelf, to: SnapshotShelf): Promise<void> {
  try {
    for (const { id } of await from.rows()) {
      const snapshot = await from.find(id)
      if (snapshot) await to.put(snapshot)
    }
  } catch (error) {
    console.warn('[Recovery] Some snapshots could not be read from the database:', error)
  }
}

/**
 * The snapshots recovery keeps, one operation at a time. When the shelf fails, its snapshots move
 * to the spare one, which serves from then on.
 */
export function createRecoveryStore(
  shelf: SnapshotShelf,
  spare?: (cause: unknown) => SnapshotShelf
) {
  const enqueue = createTaskQueue()
  let serving = shelf

  function ask<T>(question: (shelf: SnapshotShelf) => Promise<T>): Promise<T> {
    return enqueue(async () => {
      try {
        return await question(serving)
      } catch (error) {
        if (!spare || serving !== shelf) throw error
        const replacement = spare(error)
        await carryOver(shelf, replacement)
        serving = replacement
        return question(serving)
      }
    })
  }

  /** What is dropped must be gone from the first shelf too: it is read again at the next start. */
  function drop(id?: string): Promise<void> {
    return enqueue(async () => {
      await shelf.drop(id)
      if (serving !== shelf) await serving.drop(id)
    })
  }

  return {
    /** What is kept, the last changed first. */
    async list(): Promise<RecoverySnapshotMeta[]> {
      const rows = await ask((from) => from.rows())
      return rows.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    },
    read: (id: string): Promise<RecoverySnapshot | null> => ask((from) => from.find(id)),
    /** Keeps the document as it is now, over what was kept under its ID. */
    async write(input: RecoverySnapshotInput): Promise<RecoverySnapshotMeta> {
      const snapshot = snapshotOf(input)
      await ask((to) => to.put(snapshot))
      const { figBytes: _bytes, ...row } = snapshot
      return row
    },
    remove: (id: string): Promise<void> => drop(id),
    clear: (): Promise<void> => drop()
  }
}

export type RecoveryStore = ReturnType<typeof createRecoveryStore>

let inUse: RecoveryStore | null = null
let onlyInMemory = false

function memoryInstead(cause?: unknown): SnapshotShelf {
  if (!onlyInMemory)
    console.warn('[Recovery] No database here: snapshots last as long as this page', cause)
  onlyInMemory = true
  return createMemoryShelf()
}

/** The app's recovery store: this browser's database, or memory where there is none. */
export function getRecoveryStore(): RecoveryStore {
  inUse ??=
    typeof indexedDB === 'undefined'
      ? createRecoveryStore(memoryInstead())
      : createRecoveryStore(createDatabaseShelf(), memoryInstead)
  return inUse
}

/** Whether snapshots end with this page, because the browser kept none in its database. */
export function isRecoveryStoreMemoryFallback(): boolean {
  return onlyInMemory
}

export function resetRecoveryStoreForTests(store?: RecoveryStore): void {
  inUse = store ?? null
  onlyInMemory = false
}
