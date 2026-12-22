import type { ComponentLibraryManifest, ComponentLibraryRevision } from './model'
import { describeSnapshotAssets, libraryRevisionId } from './revision'

/** Limits on a revision read from a shared catalog, which anyone may have written to. */
export const MAX_LIBRARY_REVISION_BYTES = 50 * 2 ** 20
export const MAX_LIBRARY_IMAGE_BYTES = MAX_LIBRARY_REVISION_BYTES
export const MAX_LIBRARY_NODES = 50_000
export const MAX_LIBRARY_IMAGES = 500

/** A revision that is not what its manifest says, or too large to be opened. */
export class LibraryRevisionIntegrityError extends Error {
  override readonly name = 'LibraryRevisionIntegrityError'
}

export const isLibraryRevisionIntegrityError = (
  error: unknown
): error is LibraryRevisionIntegrityError => error instanceof LibraryRevisionIntegrityError

function check(holds: boolean, problem: string): asserts holds {
  if (!holds) throw new LibraryRevisionIntegrityError(problem)
}

const digits = (value: number): number => {
  let count = 1
  for (let rest = value; rest >= 10; rest /= 10) count++
  return count
}

const encoder = new TextEncoder()
const jsonBytes = (value: unknown): number => encoder.encode(JSON.stringify(value)).byteLength

/** The size of `JSON.stringify(bytes)`, an object with a `"index":value` for each byte. */
function imageJSONBytes(bytes: Uint8Array): number {
  let size = 2 + Math.max(bytes.length - 1, 0)
  for (let index = 0; index < bytes.length; index++)
    size += digits(index) + digits(bytes[index]) + 3
  return size
}

/**
 * Whether a revision written as JSON stays within the limit. Its size is added up entry by
 * entry, so a revision over the limit is refused without ever being written out in full.
 */
function fitsInFile({ manifest, graph }: ComponentLibraryRevision): boolean {
  const { rootId, documentColorSpace } = graph
  const activeMode = [...graph.activeMode]
  const tables = { nodes: [], images: [], variables: [], variableCollections: [] }
  let size = jsonBytes({ manifest, graph: { rootId, activeMode, documentColorSpace, ...tables } })

  const add = <T>(entries: Iterable<[string, T]>, sizeOf: (value: T) => number): boolean => {
    // Entries are `["id",value]`, with a comma between them.
    let separator = 0
    for (const [id, value] of entries) {
      size += jsonBytes(id) + sizeOf(value) + 3 + separator
      separator = 1
      if (size > MAX_LIBRARY_REVISION_BYTES) return false
    }
    return size <= MAX_LIBRARY_REVISION_BYTES
  }
  return (
    add(graph.images, imageJSONBytes) &&
    add(graph.variables, jsonBytes) &&
    add(graph.variableCollections, jsonBytes) &&
    add(graph.nodeEntries(), jsonBytes)
  )
}

/** Checks that each asset is listed once and that its layers are there, with the hash it says. */
async function checkAssets({ manifest, graph }: ComponentLibraryRevision): Promise<void> {
  const keys = new Set<string>()
  for (const { key, type, sourceNodeId } of manifest.assets) {
    check(!keys.has(key), `Duplicate component library asset key: ${key}`)
    keys.add(key)
    const root = graph.getNode(sourceNodeId)
    check(!root || root.type === type, `Component library asset type mismatch: ${key}`)
  }
  const assetRoots = manifest.assets.flatMap((asset) => graph.getNode(asset.sourceNodeId) ?? [])
  check(assetRoots.length === manifest.assets.length, 'Component library asset source is missing')

  const described = await describeSnapshotAssets({ graph, assetRoots })
  const hashes = new Map(described.map((asset) => [asset.key, asset.contentHash]))
  for (const { key, contentHash } of manifest.assets)
    check(hashes.get(key) === contentHash, `Component library content hash mismatch: ${key}`)
}

async function checkRevisionId(manifest: ComponentLibraryManifest): Promise<void> {
  check(
    (await libraryRevisionId(manifest)) === manifest.revisionId,
    'Component library revision hash mismatch'
  )
}

/**
 * Rejects with a `LibraryRevisionIntegrityError` when a revision is too large, or when its
 * layers or its manifest are not the ones that were published.
 */
export async function validateLibraryRevision(revision: ComponentLibraryRevision): Promise<void> {
  const { graph, manifest } = revision
  check(graph.nodeCount <= MAX_LIBRARY_NODES, 'Component library exceeds node limit')
  check(graph.images.size <= MAX_LIBRARY_IMAGES, 'Component library exceeds image limit')
  let imageBytes = 0
  for (const image of graph.images.values()) imageBytes += image.byteLength
  check(imageBytes <= MAX_LIBRARY_IMAGE_BYTES, 'Component library exceeds image byte limit')
  check(fitsInFile(revision), 'Component library exceeds serialized revision byte limit')
  await checkAssets(revision)
  await checkRevisionId(manifest)
}
