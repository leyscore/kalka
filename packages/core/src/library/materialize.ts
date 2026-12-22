import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import { findLibraryDefinition, firstVariant, variantsOf } from './definitions'
import {
  copyLibraryTree,
  copyUsedImages,
  libraryDependencyRoots,
  type CopiedIds
} from './graph-copy'
import {
  assertLibraryAssetKey,
  assertLibraryId,
  isAssetRoot,
  libraryAssetIdentityKey
} from './keys'
import type { ComponentLibraryRevision } from './model'

const DEFINITIONS_PAGE = 'Kalka library definitions'

export interface MaterializedLibraryAsset {
  /** The component to make instances of: a set's first variant. */
  componentId: string
  componentSetId: string | null
  pageId: string
  /** False when the document had this revision of the asset already. */
  created: boolean
}

/** The hidden page that holds the document's copies of library components. */
function definitionsPageId(graph: SceneGraph): string {
  for (const { id, internalOnly, name } of graph.getPages(true))
    if (internalOnly && name === DEFINITIONS_PAGE) return id
  const { id } = graph.addPage(DEFINITIONS_PAGE)
  graph.updateNode(id, { internalOnly: true, visible: false, locked: true })
  return id
}

/** Locks copied layers, links them to each other, and notes on components where they are from. */
function markAsLibraryCopies(
  graph: SceneGraph,
  { graph: source, manifest }: ComponentLibraryRevision,
  copied: CopiedIds
): void {
  const { libraryId, revisionId } = manifest
  const publishedKeys = new Map(manifest.assets.map((asset) => [asset.sourceNodeId, asset.key]))
  const keyOf = (id: string) => {
    const node = source.getNode(id)
    const own = isAssetRoot(node)
      ? (node.componentKey ?? node.sourceLibraryKey ?? node.publishId)
      : null
    return publishedKeys.get(id) ?? own
  }

  for (const [sourceNodeId, copyId] of copied) {
    const changes: Partial<SceneNode> = { locked: true }
    const componentId = copied.get(source.getNode(sourceNodeId)?.componentId ?? '')
    if (componentId) changes.componentId = componentId
    const assetKey = keyOf(sourceNodeId)
    if (assetKey) {
      const identity = { libraryId, assetKey, revisionId }
      changes.librarySource = { identity, sourceNodeId, readOnly: true }
    }
    graph.updateNode(copyId, changes)
  }
}

/** Copies an asset and all it uses into the document, and returns the copy of its root. */
function copyIntoDocument(
  consumer: SceneGraph,
  revision: ComponentLibraryRevision,
  assetKey: string
): SceneNode {
  const { assets, libraryId } = revision.manifest
  const asset = assets.find(({ key }) => key === assetKey)
  if (!asset)
    throw new Error(`Library asset not found: ${libraryAssetIdentityKey(libraryId, assetKey)}`)
  const page = { graph: consumer, id: definitionsPageId(consumer) }
  const copied: CopiedIds = new Map()
  for (const { id } of libraryDependencyRoots(revision, asset))
    copyLibraryTree({ graph: revision.graph, id }, page, copied)
  markAsLibraryCopies(consumer, revision, copied)
  copyUsedImages(revision.graph, consumer, copied.keys())

  const root = consumer.getNode(copied.get(asset.sourceNodeId) ?? '')
  if (!root) throw new Error(`Failed to materialize library asset: ${assetKey}`)
  return root
}

/**
 * Makes sure the document has an asset of a library revision and enables the library in it.
 * Copies are kept apart by revision, so instances stay on theirs until they are updated.
 */
export function materializeLibraryAsset(
  consumer: SceneGraph,
  revision: ComponentLibraryRevision,
  assetKey: string
): MaterializedLibraryAsset {
  const { libraryId, revisionId } = revision.manifest
  assertLibraryId(libraryId)
  assertLibraryAssetKey(assetKey)
  consumer.enabledLibraries.set(libraryId, { libraryId, revisionId, enabled: true })

  const present = findLibraryDefinition(consumer, { libraryId, assetKey, revisionId })
  const root = present ?? copyIntoDocument(consumer, revision, assetKey)
  const component = firstVariant(variantsOf(consumer, root))
  if (!component) {
    const subject = present ? 'Materialized asset' : 'Library asset'
    throw new Error(`${subject} has no component: ${assetKey}`)
  }
  return {
    componentId: component.id,
    componentSetId: root.type === 'COMPONENT_SET' ? root.id : null,
    pageId: root.parentId ?? consumer.rootId,
    created: !present
  }
}
