import { isEqual } from 'es-toolkit/predicate'

import type { LibraryAssetIdentity, SceneGraph, SceneNode } from '@kalka/scene-graph'

const addressOf = (identity: LibraryAssetIdentity): string =>
  [identity.libraryId, identity.revisionId, identity.assetKey].join('\u0000')

/**
 * The library components a document holds, by library, revision and asset. One search of the
 * document answers every lookup; components added afterwards are not in it.
 */
export class LibraryDefinitions {
  readonly #byAddress = new Map<string, SceneNode>()

  constructor(graph: SceneGraph) {
    for (const node of graph.nodesSetting('librarySource')) {
      if (!node.librarySource) continue
      const address = addressOf(node.librarySource.identity)
      if (!this.#byAddress.has(address)) this.#byAddress.set(address, node)
    }
  }

  find(identity: LibraryAssetIdentity): SceneNode | undefined {
    return this.#byAddress.get(addressOf(identity))
  }
}

/** The document's copy of a library asset at a revision, if it has one. */
export function findLibraryDefinition(
  graph: SceneGraph,
  libraryId: string,
  assetKey: string,
  revisionId: string
): SceneNode | undefined {
  return new LibraryDefinitions(graph).find({ libraryId, assetKey, revisionId })
}

/** The components an instance of an asset can show: a set's variants, or the component alone. */
export function variantsOf(graph: SceneGraph, root: SceneNode): SceneNode[] {
  if (root.type === 'COMPONENT') return [root]
  return graph.getChildren(root.id).filter((child) => child.type === 'COMPONENT')
}

/** The variant a set shows first: the one nearest its top, then its left. */
export function firstVariant(
  variants: readonly SceneNode[],
  tie: (a: SceneNode, b: SceneNode) => number = () => 0
): SceneNode | undefined {
  return variants.toSorted((a, b) => a.y - b.y || a.x - b.x || tie(a, b)).at(0)
}

/** The variant with the same property values as `component`, whatever order they come in. */
export function sameVariant(
  component: SceneNode,
  variants: readonly SceneNode[]
): SceneNode | undefined {
  return variants.find((variant) =>
    isEqual(variant.componentPropertyValues, component.componentPropertyValues)
  )
}
