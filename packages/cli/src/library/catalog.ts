import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'

import * as v from 'valibot'

import {
  createLibraryRevision,
  deserializeLibraryRevision,
  LibrarySummarySchema,
  MAX_LIBRARY_REVISION_BYTES,
  SerializedLibraryRevisionSchema,
  serializeLibraryRevision,
  StoredLibraryLatestManifestSchema,
  validateLibraryRevision,
  type ComponentLibraryRevision,
  type LibraryCatalog,
  type LibrarySummary,
  type PublishLibraryInput,
  type StoredLibraryLatestManifest
} from '@kalka/core/library'

/** The last publication under way in each catalog folder. */
const publications = new Map<string, Promise<void>>()

/** Publishes in a folder once what was already being published there is done. */
function afterOthers<T>(folder: string, publish: () => Promise<T>): Promise<T> {
  const publication = (publications.get(folder) ?? Promise.resolve()).then(publish)
  const settled = publication.then(
    () => undefined,
    () => undefined
  )
  publications.set(folder, settled)
  return publication.finally(() => {
    if (publications.get(folder) === settled) publications.delete(folder)
  })
}

/** The files of a catalog, by their path under its folder. */
const FILES = {
  index: 'libraries.json',
  latest: (libraryId: string) => `${libraryId}/manifest.json`,
  revision: (libraryId: string, revisionId: string) => `${libraryId}/revisions/${revisionId}.json`
}

/**
 * Component libraries in a folder: an index of them all, and for each a manifest that names its
 * latest revision, beside every revision it had.
 */
export class FileSystemLibraryCatalog implements LibraryCatalog {
  readonly #folder: string

  constructor(root: string) {
    this.#folder = resolve(root)
  }

  async listLibraries(): Promise<LibrarySummary[]> {
    try {
      return await this.#read(FILES.index, v.array(LibrarySummarySchema))
    } catch (error) {
      const isNew = error instanceof Error && 'code' in error && error.code === 'ENOENT'
      if (isNew) return []
      throw error
    }
  }

  /** A revision of a library, the latest unless one is named, checked against its hashes. */
  async getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    const id = revisionId ?? (await this.#latestRevisionId(libraryId))
    const stored = await this.#read(
      FILES.revision(libraryId, id),
      SerializedLibraryRevisionSchema,
      MAX_LIBRARY_REVISION_BYTES
    )
    const revision = deserializeLibraryRevision(stored)
    const { manifest } = revision
    if (manifest.libraryId !== libraryId || manifest.revisionId !== id) {
      throw new Error('Library revision identity mismatch')
    }
    await validateLibraryRevision(revision)
    return revision
  }

  publishRevision(input: PublishLibraryInput): Promise<ComponentLibraryRevision> {
    return afterOthers(this.#folder, () => this.#publish(input))
  }

  async #publish(input: PublishLibraryInput): Promise<ComponentLibraryRevision> {
    const isSame = (library: LibrarySummary) => library.libraryId === input.libraryId
    const current = (await this.listLibraries()).find(isSame)
    if ((current?.latestRevisionId ?? null) !== (input.previousRevisionId ?? null)) {
      throw new Error('Library revision conflict: latest revision has changed')
    }

    const revision = await createLibraryRevision(input)
    const { libraryId, revisionId, name, publishedAt, assets } = revision.manifest
    const summary: LibrarySummary = {
      libraryId,
      name,
      latestRevisionId: revisionId,
      publishedAt,
      assetCount: assets.length
    }
    const latest: StoredLibraryLatestManifest = { schemaVersion: 1, summary }
    // The revision first: until the files that name it are written, nobody looks for it.
    await this.#write(FILES.revision(libraryId, revisionId), serializeLibraryRevision(revision))
    await this.#write(FILES.latest(libraryId), latest)
    // Read again, for what another process published in the meantime.
    const others = (await this.listLibraries()).filter((library) => !isSame(library))
    const index = [...others, summary].sort((a, b) => a.name.localeCompare(b.name))
    await this.#write(FILES.index, index)
    return revision
  }

  async #latestRevisionId(libraryId: string): Promise<string> {
    const { summary } = await this.#read(FILES.latest(libraryId), StoredLibraryLatestManifestSchema)
    return summary.latestRevisionId
  }

  /** Where a file of the catalog is. A library's id may come from anywhere, so it cannot leave. */
  #locate(file: string): string {
    const path = resolve(this.#folder, file)
    const inside = relative(this.#folder, path)
    const leaves = isAbsolute(inside) || inside.startsWith('..')
    if (leaves || file.split(/[\\/]/).includes('..')) throw new Error('Invalid catalog path')
    return path
  }

  async #read<Schema extends v.GenericSchema>(
    file: string,
    schema: Schema,
    maxBytes = Infinity
  ): Promise<v.InferOutput<Schema>> {
    const content = await readFile(this.#locate(file))
    if (content.byteLength > maxBytes) {
      throw new Error(`Library catalog file exceeds size limit: ${file}`)
    }
    const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), schema), content.toString('utf8'))
    if (parsed.success) return parsed.output
    throw new Error(`Invalid library catalog file ${file}: ${v.summarize(parsed.issues)}`)
  }

  /** Writes beside the file and renames into place, so nobody reads one half written. */
  async #write(file: string, value: unknown): Promise<void> {
    const path = this.#locate(file)
    const draft = `${path}.${crypto.randomUUID()}.tmp`
    await mkdir(dirname(path), { recursive: true })
    await writeFile(draft, JSON.stringify(value, null, 2))
    await rename(draft, path)
  }
}
