import type { ComponentLibraryManifest, LibraryAssetChange, LibraryAssetDescriptor } from './model'

/** What happened to an asset between two revisions, or undefined when nothing did. */
function editKind(
  before: LibraryAssetDescriptor,
  after: LibraryAssetDescriptor
): 'modified' | 'renamed' | undefined {
  if (before.contentHash !== after.contentHash) return 'modified'
  const relabelled = before.name !== after.name || before.description !== after.description
  return relabelled ? 'renamed' : undefined
}

/** The changes from one revision to another: new and edited assets, then the ones taken out. */
export function diffLibraryManifests(
  before: ComponentLibraryManifest,
  after: ComponentLibraryManifest
): LibraryAssetChange[] {
  if (before.libraryId !== after.libraryId) {
    throw new Error('Cannot diff manifests from different libraries')
  }
  const known = new Map(before.assets.map((asset) => [asset.key, asset]))
  const kept = new Set(after.assets.map((asset) => asset.key))
  const changes: LibraryAssetChange[] = []
  for (const asset of after.assets) {
    const previous = known.get(asset.key)
    const kind = previous && editKind(previous, asset)
    if (!previous) changes.push({ kind: 'added', asset })
    else if (kind) changes.push({ kind, previous, asset })
  }
  for (const asset of before.assets)
    if (!kept.has(asset.key)) changes.push({ kind: 'removed', asset })
  return changes
}
