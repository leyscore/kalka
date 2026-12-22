import { contentPluginData, SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { contentHash, LayerWriter, stableAssetKey, textHash } from './canonical'
import { diffLibraryManifests } from './diff'
import {
  copyLibraryTree,
  copyUsedImages,
  libraryDependencyRoots,
  relinkCopies,
  visitWithComponents,
  type CopiedIds
} from './graph-copy'
import { assertLibraryId, isAssetRoot, isHiddenFromPublishing, isVariant } from './keys'
import {
  COMPONENT_LIBRARY_SCHEMA_VERSION,
  type ComponentLibraryManifest,
  type ComponentLibraryRevision,
  type LibraryAssetChange,
  type LibraryAssetDescriptor,
  type PortableLibrarySnapshot,
  type PublishLibraryInput
} from './model'

/**
 * Copies components out of a document with everything they use, under new ids. All of the
 * document's are taken unless `assetNodeIds` names some; hidden ones only come along when a
 * published component uses them.
 */
export function extractLibrarySnapshot(
  source: SceneGraph,
  assetNodeIds?: string[]
): PortableLibrarySnapshot {
  const candidates = assetNodeIds
    ? assetNodeIds.map((id) => source.getNode(id))
    : source.nodesOfType('COMPONENT', 'COMPONENT_SET')
  const roots: SceneNode[] = []
  for (const node of candidates) {
    if (!isAssetRoot(node) || !node.parentId) continue
    if (!isVariant(source, node) && !isHiddenFromPublishing(node)) roots.push(node)
  }

  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  graph.setNodeFieldsRaw(page.id, { name: 'Library definitions', internalOnly: true })

  const copied: CopiedIds = new Map()
  const used = visitWithComponents(
    source,
    roots.map((root) => root.id)
  )
  for (const id of used) {
    const parentId = source.getNode(id)?.parentId
    // The layers under another one are copied with it.
    if (parentId && used.has(parentId)) continue
    copyLibraryTree({ graph: source, id }, { graph, id: page.id }, copied, (node) => ({
      // A behaviour or other plugin content belongs to the asset; where it came from does not.
      pluginData: contentPluginData(node.pluginData)
    }))
  }
  relinkCopies(source, graph, copied)
  copyUsedImages(source, graph, used)

  const assetRoots = roots.flatMap((root) => graph.getNode(copied.get(root.id) ?? '') ?? [])
  return { graph, assetRoots }
}

/** Describes a snapshot's assets, each with the hash of all that it looks like. */
export async function describeSnapshotAssets({
  graph,
  assetRoots
}: PortableLibrarySnapshot): Promise<LibraryAssetDescriptor[]> {
  const writer = new LayerWriter(graph)
  const assets: LibraryAssetDescriptor[] = []
  // One at a time: an asset's text can take megabytes, and is dropped once hashed.
  for (const root of assetRoots) {
    assets.push({
      key: stableAssetKey(root),
      type: root.type === 'COMPONENT_SET' ? root.type : 'COMPONENT',
      name: root.name,
      description: root.symbolDescription,
      sourceNodeId: root.id,
      contentHash: await textHash(writer.asset(root))
    })
  }
  return assets
}

/** A revision's id: the hash of what it holds and the revision it follows. */
export function libraryRevisionId(
  manifest: Pick<
    ComponentLibraryManifest,
    'schemaVersion' | 'libraryId' | 'previousRevisionId' | 'assets'
  >
): Promise<string> {
  const { schemaVersion, libraryId, previousRevisionId } = manifest
  // Ids of layers and pictures of them change from one copy to the next.
  const assets = manifest.assets.map((asset) => ({
    ...asset,
    sourceNodeId: undefined,
    thumbnail: undefined
  }))
  return contentHash({ schemaVersion, libraryId, previousRevisionId, assets })
}

/** Makes a revision of a library from a document's components. */
export async function createLibraryRevision(
  input: PublishLibraryInput
): Promise<ComponentLibraryRevision> {
  const { libraryId, previousRevisionId = null } = input
  assertLibraryId(libraryId)
  const snapshot = extractLibrarySnapshot(input.graph, input.assetNodeIds)
  const content = {
    schemaVersion: COMPONENT_LIBRARY_SCHEMA_VERSION,
    libraryId,
    previousRevisionId,
    assets: await describeSnapshotAssets(snapshot)
  } as const
  return {
    graph: snapshot.graph,
    manifest: {
      ...content,
      revisionId: await libraryRevisionId(content),
      name: input.name.trim(),
      description: (input.description ?? '').trim(),
      publishedAt: input.publishedAt ?? new Date().toISOString()
    }
  }
}

/** Compares a document with the revision last published from it. */
export async function discoverPublishableLibraryChanges(
  previous: ComponentLibraryRevision,
  sourceGraph: SceneGraph
): Promise<{ current: ComponentLibraryRevision; changes: LibraryAssetChange[] }> {
  const { libraryId, name, publishedAt, revisionId } = previous.manifest
  const current = await createLibraryRevision({
    graph: sourceGraph,
    libraryId,
    name,
    publishedAt,
    previousRevisionId: revisionId
  })
  return { current, changes: diffLibraryManifests(previous.manifest, current.manifest) }
}

export type SelectiveLibraryRevisionInput = Pick<
  PublishLibraryInput,
  'name' | 'description' | 'publishedAt'
> & {
  previous: ComponentLibraryRevision
  sourceGraph: SceneGraph
  /** Assets to take from the document; the others stay as they were published. */
  selectedAssetKeys: ReadonlySet<string>
}

/** Copies some of a revision's assets with their images, and returns the copies' ids. */
function copyAssets(
  revision: ComponentLibraryRevision,
  target: SceneGraph,
  picks: (key: string) => boolean
): string[] {
  const assets = revision.manifest.assets.filter((asset) => picks(asset.key))
  const copied: CopiedIds = new Map()
  const page = { graph: target, id: target.getPages()[0].id }
  for (const asset of assets)
    for (const { id } of libraryDependencyRoots(revision, asset))
      copyLibraryTree({ graph: revision.graph, id }, page, copied)
  relinkCopies(revision.graph, target, copied)
  copyUsedImages(revision.graph, target, copied.keys())
  return assets.flatMap((asset) => copied.get(asset.sourceNodeId) ?? [])
}

/** Makes a revision with only some of a document's changes, the rest as last published. */
export async function createSelectiveLibraryRevision({
  previous,
  sourceGraph,
  selectedAssetKeys,
  ...details
}: SelectiveLibraryRevisionInput): Promise<ComponentLibraryRevision> {
  const { current, changes } = await discoverPublishableLibraryChanges(previous, sourceGraph)
  const changing = new Set(
    changes.map((change) => change.asset.key).filter((key) => selectedAssetKeys.has(key))
  )
  if (changing.size === 0) throw new Error('No library changes selected')

  const graph = new SceneGraph()
  const assetNodeIds = [
    ...copyAssets(current, graph, (key) => changing.has(key)),
    ...copyAssets(previous, graph, (key) => !changing.has(key))
  ]
  return createLibraryRevision({
    ...details,
    graph,
    assetNodeIds,
    libraryId: previous.manifest.libraryId,
    previousRevisionId: previous.manifest.revisionId
  })
}
