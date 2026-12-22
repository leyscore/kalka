import {
  createLibraryRevision,
  validateLibraryRevision,
  type ComponentLibraryRevision,
  type LibraryCatalog,
  type LibrarySummary,
  type PublishLibraryInput
} from '@kalka/core/library'

import type { LibraryObjectStore } from '@/app/integrations/storage'

import { refuseStale, summaryOf } from './latest'
import { decodeLatest, decodeRevision, encodeLatest, encodeRevision } from './revision-json'

const ROOT = 'kalka/libraries/'
const LATEST_FILE = '/manifest.json'
const jsonFile = (bytes: Uint8Array) => ({ bytes, contentType: 'application/json' })

const latestPath = (libraryId: string) => `${ROOT}${libraryId}${LATEST_FILE}`
const revisionPath = (libraryId: string, revisionId: string) =>
  `${ROOT}${libraryId}/revisions/${revisionId}.json`

/**
 * Libraries in the storage a team shares. A revision is a file that never changes; a second file
 * per library names the latest one and is swapped only if nobody else swapped it meanwhile.
 */
export class StorageLibraryCatalog implements LibraryCatalog {
  readonly #files: LibraryObjectStore

  constructor(files: LibraryObjectStore) {
    this.#files = files
  }

  async listLibraries(): Promise<LibrarySummary[]> {
    const files = await this.#files.listObjects(ROOT)
    const latest = files.filter(({ key }) => key.endsWith(LATEST_FILE))
    const contents = await Promise.all(latest.map(({ key }) => this.#files.getObject(key)))
    return contents
      .flatMap((bytes) => (bytes ? [decodeLatest(bytes)] : []))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  async getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    const wanted = revisionId ?? (await this.#latestRevisionId(libraryId))
    const bytes = await this.#files.getObject(revisionPath(libraryId, wanted))
    if (!bytes) throw new Error(`Library revision not found: ${libraryId}/${wanted}`)
    const revision = decodeRevision(bytes)
    const { manifest } = revision
    if (manifest.libraryId !== libraryId || manifest.revisionId !== wanted)
      throw new Error('Library revision identity mismatch')
    await validateLibraryRevision(revision)
    return revision
  }

  async publishRevision(input: PublishLibraryInput): Promise<ComponentLibraryRevision> {
    const path = latestPath(input.libraryId)
    const { bytes = null, etag = null } = this.#files.getRevision
      ? ((await this.#files.getRevision(path)) ?? {})
      : { bytes: await this.#files.getObject(path) }
    refuseStale(input, bytes && decodeLatest(bytes))
    if (bytes && !etag)
      throw new Error('Storage provider does not support conditional library publication')

    const revision = await createLibraryRevision(input)
    // What nobody could open again is refused here, before anyone is pointed to it.
    await validateLibraryRevision(revision)
    const { libraryId, revisionId } = revision.manifest
    await this.#files.putObject(
      revisionPath(libraryId, revisionId),
      jsonFile(encodeRevision(revision))
    )
    const unchanged = etag ? { ifMatch: etag } : { ifNoneMatch: '*' as const }
    await this.#files.putObject(path, jsonFile(encodeLatest(summaryOf(revision))), unchanged)
    return revision
  }

  async #latestRevisionId(libraryId: string): Promise<string> {
    const bytes = await this.#files.getObject(latestPath(libraryId))
    if (!bytes) throw new Error(`Library not found: ${libraryId}`)
    return decodeLatest(bytes).latestRevisionId
  }
}
