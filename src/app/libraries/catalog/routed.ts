import {
  isLibraryRevisionIntegrityError,
  type ComponentLibraryRevision,
  type LibraryCatalog,
  type LibrarySummary,
  type PublishLibraryInput
} from '@kalka/core/library'

import type { LocalLibraryCatalog } from './local'

export type LibraryCatalogSource = 'local' | 'storage'

const warn = (what: string) => (cause: unknown) => console.warn(`[Libraries] ${what}:`, cause)

/**
 * The catalog of the source a person picked. Shared libraries leave a copy on the device as they
 * are read, which stands in for them while the storage cannot be reached.
 */
export class RoutedLibraryCatalog implements LibraryCatalog {
  readonly #local: LocalLibraryCatalog
  /** The shared storage, while it is the source. */
  #shared: LibraryCatalog | null = null

  constructor(local: LocalLibraryCatalog) {
    this.#local = local
  }

  get source(): LibraryCatalogSource {
    return this.#shared ? 'storage' : 'local'
  }

  useLocal(): void {
    this.#shared = null
  }

  useStorage(shared: LibraryCatalog): void {
    this.#shared = shared
  }

  async listLibraries(): Promise<LibrarySummary[]> {
    return this.#sharedOrCopy(
      (shared) => shared.listLibraries(),
      () => this.#local.listLibraries()
    )
  }

  async getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    return this.#sharedOrCopy(
      async (shared) => {
        const revision = await shared.getRevision(libraryId, revisionId)
        await this.#keepCopy(revision, revisionId === undefined)
        return revision
      },
      () => this.#local.getRevision(libraryId, revisionId)
    )
  }

  async publishRevision(input: PublishLibraryInput): Promise<ComponentLibraryRevision> {
    if (!this.#shared) return this.#local.publishRevision(input)
    const revision = await this.#shared.publishRevision(input)
    await this.#keepCopy(revision, true)
    return revision
  }

  /** Reads from the picked source, or from the device's copies when the storage is out of reach. */
  async #sharedOrCopy<T>(
    read: (shared: LibraryCatalog) => Promise<T>,
    readCopy: () => Promise<T>
  ): Promise<T> {
    if (!this.#shared) return readCopy()
    try {
      return await read(this.#shared)
    } catch (cause) {
      // A revision that was tampered with is not one that is out of reach.
      if (isLibraryRevisionIntegrityError(cause)) throw cause
      warn('Shared libraries are out of reach, using the copies on this device')(cause)
      return readCopy()
    }
  }

  /** A full disk loses the copy, never the revision, which the shared storage has. */
  async #keepCopy(revision: ComponentLibraryRevision, isLatest: boolean): Promise<void> {
    await this.#local
      .cacheRevision(revision, isLatest)
      .catch(warn('Could not keep a copy of a shared library'))
  }
}
