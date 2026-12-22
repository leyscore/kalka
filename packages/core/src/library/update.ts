import type { LibraryAssetIdentity, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { firstVariant, LibraryDefinitions, sameVariant, variantsOf } from './definitions'
import { diffLibraryManifests } from './diff'
import type { ComponentLibraryRevision, LibraryAssetChange } from './model'

/** The way from the revision a document uses to the latest one. */
export type LibraryUpdateSummary = {
  libraryId: string
  currentRevisionId: string
  latestRevisionId: string
  changes: LibraryAssetChange[]
}

/** The way from one revision's component to another's. */
interface ComponentMove {
  from: string
  to: string
  /** The new revision has no such variant, so instances get the set's first one. */
  fallback: boolean
}

/** An instance to move from one revision's component to another's. */
export type LibraryInstanceUpdate = ComponentMove & { instanceId: string }

/** What to plan the move of; everything there is when left out. */
export interface OutdatedInstancesFilter {
  assetKeys?: ReadonlySet<string>
  instanceIds?: ReadonlySet<string>
}

export function summarizeLibraryUpdate(
  { manifest: current }: ComponentLibraryRevision,
  { manifest: latest }: ComponentLibraryRevision
): LibraryUpdateSummary | null {
  const { libraryId } = current
  if (libraryId !== latest.libraryId)
    throw new Error('Cannot compare revisions from different libraries')
  if (current.revisionId === latest.revisionId) return null
  return {
    libraryId,
    currentRevisionId: current.revisionId,
    latestRevisionId: latest.revisionId,
    changes: diffLibraryManifests(current, latest)
  }
}

/**
 * The library asset a component is, or is a variant of. A variant may name itself as well, but
 * libraries publish its set.
 */
export function libraryAssetForComponent(
  graph: SceneGraph,
  componentId: string
): LibraryAssetIdentity | null {
  const isFromLibrary = (node: SceneNode) => Boolean(node.librarySource)
  const owner = graph.closest(componentId, isFromLibrary)
  const parent = owner?.parentId ? graph.getNode(owner.parentId) : undefined
  const set = parent?.type === 'COMPONENT_SET' ? parent.librarySource : null
  return (set ?? owner?.librarySource)?.identity ?? null
}

/** The key of the library asset a component is, or is a variant of. */
export function libraryAssetKeyForComponent(graph: SceneGraph, componentId: string): string | null {
  return libraryAssetForComponent(graph, componentId)?.assetKey ?? null
}

/**
 * Plans the move to `revision` of the instances that show another revision of its library. Only
 * assets the document already holds at `revision` are planned; `assetKeys` and `instanceIds`
 * narrow the plan further.
 */
export function planOutdatedLibraryInstances(
  graph: SceneGraph,
  revision: ComponentLibraryRevision,
  { assetKeys, instanceIds }: OutdatedInstancesFilter = {}
): LibraryInstanceUpdate[] {
  const { libraryId, revisionId, assets } = revision.manifest
  const published = new Set(assets.map((asset) => asset.key))
  const definitions = new LibraryDefinitions(graph)

  /** Where instances of a component go, worked out once for all of them. */
  const moves = new Map<string, ComponentMove | null>()
  const planMove = (component: SceneNode): ComponentMove | null => {
    const identity = libraryAssetForComponent(graph, component.id)
    if (identity?.libraryId !== libraryId || identity.revisionId === revisionId) return null
    const { assetKey } = identity
    if (!published.has(assetKey) || (assetKeys && !assetKeys.has(assetKey))) return null
    const root = definitions.find({ libraryId, assetKey, revisionId })
    const variants = root ? variantsOf(graph, root) : []
    const match = sameVariant(component, variants)
    const target = match ?? firstVariant(variants)
    if (!target) return null
    return { from: component.id, to: target.id, fallback: !match }
  }

  const updates: LibraryInstanceUpdate[] = []
  for (const { id, componentId } of graph.nodesOfType('INSTANCE')) {
    if (!componentId || (instanceIds && !instanceIds.has(id))) continue
    let move = moves.get(componentId)
    if (move === undefined) {
      const component = graph.getNode(componentId)
      move = component ? planMove(component) : null
      moves.set(componentId, move)
    }
    if (move) updates.push({ instanceId: id, ...move })
  }
  return updates
}
