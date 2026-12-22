import type {
  ComponentLibraryRevision,
  LibraryCatalog,
  LibrarySummary,
  PublishLibraryInput,
  SerializedComponentLibraryRevision
} from './model'
import { deserializeLibraryRevision, serializeLibraryRevision } from './portable'
import { createLibraryRevision } from './revision'

/** Every revision of a library, oldest first; the last one is the latest. */
type History = Map<string, SerializedComponentLibraryRevision>

/** A catalog that lasts as long as the object does, for tests and previews. */
export class MemoryLibraryCatalog implements LibraryCatalog {
  readonly #libraries = new Map<string, History>()

  async listLibraries(): Promise<LibrarySummary[]> {
    return [...this.#libraries.keys()].flatMap((libraryId) => {
      const manifest = this.#latest(libraryId)?.manifest
      if (!manifest) return []
      const { name, revisionId, publishedAt, assets } = manifest
      return [
        { libraryId, name, latestRevisionId: revisionId, publishedAt, assetCount: assets.length }
      ]
    })
  }

  async getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    const stored =
      revisionId === undefined
        ? this.#latest(libraryId)
        : this.#libraries.get(libraryId)?.get(revisionId)
    if (!stored) {
      throw new Error(`Library revision not found: ${libraryId}/${revisionId ?? 'latest'}`)
    }
    return deserializeLibraryRevision(stored)
  }

  async publishRevision(input: PublishLibraryInput): Promise<ComponentLibraryRevision> {
    this.#refuseStale(input)
    const revision = await createLibraryRevision(input)
    // Someone else may have published while this revision was being hashed.
    this.#refuseStale(input)
    const { libraryId, revisionId } = revision.manifest
    const history: History = this.#libraries.get(libraryId) ?? new Map()
    history.delete(revisionId)
    history.set(revisionId, serializeLibraryRevision(revision))
    this.#libraries.set(libraryId, history)
    return revision
  }

  #latest(libraryId: string): SerializedComponentLibraryRevision | undefined {
    return [...(this.#libraries.get(libraryId)?.values() ?? [])].at(-1)
  }

  #refuseStale({ libraryId, previousRevisionId }: PublishLibraryInput): void {
    const latest = this.#latest(libraryId)?.manifest.revisionId
    if (latest !== (previousRevisionId ?? undefined))
      throw new Error('Library revision conflict: latest revision has changed')
  }
}
