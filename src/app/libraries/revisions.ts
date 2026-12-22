import type { ComponentLibraryRevision, LibraryCatalog } from '@kalka/core/library'

/**
 * The revisions read or published since the app started. A revision never changes once it has an
 * id, so one that was read is not read again.
 */
export class LibraryRevisions {
  readonly #catalog: LibraryCatalog
  readonly #byLibrary = new Map<string, Map<string, ComponentLibraryRevision>>()

  constructor(catalog: LibraryCatalog) {
    this.#catalog = catalog
  }

  /** The named revision, or the latest one, which is always asked of the catalog. */
  async get(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    const known = revisionId && this.#byLibrary.get(libraryId)?.get(revisionId)
    return known || this.keep(await this.#catalog.getRevision(libraryId, revisionId))
  }

  /**
   * The named revision, or null when it cannot be read: a document may come from someone whose
   * libraries are not on this device, which must not stop work with the others.
   */
  async tryGet(libraryId: string, revisionId: string): Promise<ComponentLibraryRevision | null> {
    try {
      return await this.get(libraryId, revisionId)
    } catch (cause) {
      console.warn(`[Libraries] Cannot read revision ${revisionId} of ${libraryId}:`, cause)
      return null
    }
  }

  keep(revision: ComponentLibraryRevision): ComponentLibraryRevision {
    const { libraryId, revisionId } = revision.manifest
    const known = this.#byLibrary.get(libraryId) ?? new Map<string, ComponentLibraryRevision>()
    this.#byLibrary.set(libraryId, known.set(revisionId, revision))
    return revision
  }
}
