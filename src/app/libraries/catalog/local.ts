import type { DBSchema } from 'idb'

import {
  createLibraryRevision,
  deserializeLibraryRevision,
  serializeLibraryRevision,
  type ComponentLibraryRevision,
  type LibraryCatalog,
  type LibrarySummary,
  type PublishLibraryInput,
  type SerializedComponentLibraryRevision
} from '@kalka/core/library'

import {
  APP_DATABASE_NAMES,
  connectAppDatabase,
  defineAppDatabase,
  type AppDatabase
} from '@/app/storage/idb'

import { refuseStale, summaryOf } from './latest'

/** Every revision kept on this device, and how to list each library. */
interface LibrarySchema extends DBSchema {
  latest: { key: string; value: LibrarySummary }
  revisions: {
    key: [libraryId: string, revisionId: string]
    value: { libraryId: string; revisionId: string; revision: SerializedComponentLibraryRevision }
    indexes: { 'by-library': string }
  }
}

const libraries = defineAppDatabase<LibrarySchema>({
  name: APP_DATABASE_NAMES.libraries,
  version: 1,
  callbacks: {
    upgrade(database) {
      const present = database.objectStoreNames
      if (!present.contains('latest')) database.createObjectStore('latest')
      if (present.contains('revisions')) return
      database
        .createObjectStore('revisions', { keyPath: ['libraryId', 'revisionId'] })
        .createIndex('by-library', 'libraryId')
    }
  }
})

/** Libraries in the browser's own database: those published here, and copies of shared ones. */
export class LocalLibraryCatalog implements LibraryCatalog {
  readonly #database: AppDatabase<LibrarySchema>

  constructor(databaseName: string = libraries.name) {
    this.#database = connectAppDatabase({ ...libraries, name: databaseName })
  }

  async listLibraries(): Promise<LibrarySummary[]> {
    const database = await this.#database.open()
    return database.getAll('latest')
  }

  async getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    const database = await this.#database.open()
    const wanted = revisionId ?? (await database.get('latest', libraryId))?.latestRevisionId
    const stored = wanted && (await database.get('revisions', [libraryId, wanted]))
    if (stored) return deserializeLibraryRevision(stored.revision)
    throw new Error(`Library revision not found: ${libraryId}/${revisionId ?? 'latest'}`)
  }

  async publishRevision(input: PublishLibraryInput): Promise<ComponentLibraryRevision> {
    const revision = await createLibraryRevision(input)
    await this.#store(revision, (latest) => {
      refuseStale(input, latest)
      return true
    })
    return revision
  }

  /** Keeps a copy of a shared library's revision, to open it without the network. */
  async cacheRevision(revision: ComponentLibraryRevision, isLatest = true): Promise<void> {
    await this.#store(revision, () => isLatest)
  }

  /**
   * Writes a revision and, in the same transaction, makes it the latest when `becomesLatest` says
   * so. Nothing is written when that throws.
   */
  async #store(
    revision: ComponentLibraryRevision,
    becomesLatest: (latest: LibrarySummary | undefined) => boolean
  ): Promise<void> {
    const summary = summaryOf(revision)
    const { libraryId, latestRevisionId: revisionId } = summary
    // Copied before the transaction opens, which would close while waiting for it.
    const record = { libraryId, revisionId, revision: serializeLibraryRevision(revision) }
    const database = await this.#database.open()
    const transaction = database.transaction(['latest', 'revisions'], 'readwrite')
    const latest = transaction.objectStore('latest')
    const moves = becomesLatest(await latest.get(libraryId))
    await Promise.all([
      transaction.objectStore('revisions').put(record),
      moves && latest.put(summary, libraryId),
      transaction.done
    ])
  }
}
