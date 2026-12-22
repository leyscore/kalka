import type { SceneGraph } from '../index'
import type { NodeType, SceneNode, Variable, VariableCollection } from '../types'
import { prepareNodeTransfer } from './layers'
import {
  definedPropertyTypes,
  definedStyleId,
  modeIds,
  transferredId,
  type NodeTransferReferences
} from './references'
import { prepareVariableTransfer } from './variables'

export interface GraphTransferInput {
  source: SceneGraph
  /** The layers to put in `parentId` of the target, with all that they hold. */
  rootIds: readonly string[]
  /** Hidden pages with what these layers need, such as components. */
  dependencyPageIds: readonly string[]
  target: SceneGraph
  parentId: string
}

/** A layer to create, listed after its parent. */
interface TransferredLayer {
  id: string
  type: NodeType
  parentId: string
  props: Partial<SceneNode>
}

/** All that a transfer adds to a document, with the ids that it will have there. */
export interface GraphTransferPlan {
  /** The new id of each layer of the source. */
  nodeIds: Map<string, string>
  rootIds: string[]
  dependencyPageIds: string[]
  nodes: TransferredLayer[]
  variables: Variable[]
  collections: VariableCollection[]
  activeModes: Map<string, string>
  images: Map<string, Uint8Array>
}

/** The ids of a document that nothing new in it can have. */
export function usedIds(graph: SceneGraph): Set<string> {
  return new Set([
    ...graph.nodeIds(),
    ...graph.variables.keys(),
    ...graph.variableCollections.keys()
  ])
}

/** Makes ids that a document doesn't use yet. */
function idMaker(graph: SceneGraph): () => string {
  const used = new Set([...usedIds(graph), ...modeIds(graph.variableCollections.values())])
  const prefix = crypto.randomUUID()
  let count = 0
  return () => {
    let id: string
    do id = `${prefix}:${count++}`
    while (used.has(id))
    return id
  }
}

/** Layers with all that they hold, each before its own. */
function layersFrom(graph: SceneGraph, ids: readonly string[]): SceneNode[] {
  const layers = new Map<string, SceneNode>()
  const pending = ids.toReversed()
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (layers.has(id)) throw new Error(`Repeated transfer node ${id}`)
    const layer = graph.getNode(id)
    if (!layer) throw new Error(`Missing transfer source ${id}`)
    layers.set(id, layer)
    for (const childId of layer.childIds.toReversed()) pending.push(childId)
  }
  return [...layers.values()]
}

/**
 * New ids for all that is transferred. A shared style keeps its own, which only a style of the
 * target can force to change: ids read from Figma are unique in their file, not between files.
 */
function newReferences(
  source: SceneGraph,
  target: SceneGraph,
  layers: readonly SceneNode[]
): NodeTransferReferences {
  const newId = idMaker(target)
  const withNewIds = (ids: Iterable<string>) => new Map(Array.from(ids, (id) => [id, newId()]))
  const propertyTypes = definedPropertyTypes(layers)

  const references = {
    nodes: withNewIds(layers.map(({ id }) => id)),
    variables: withNewIds(source.variables.keys()),
    collections: withNewIds(source.variableCollections.keys()),
    modes: withNewIds(modeIds(source.variableCollections.values())),
    properties: withNewIds(propertyTypes.keys()),
    propertyTypes
  }

  const targetStyles = new Set<string | null>()
  for (const layer of target.nodesSetting('sharedStyleType'))
    targetStyles.add(definedStyleId(layer))
  const styles = new Map<string, string>()
  for (const layer of layers) {
    const id = definedStyleId(layer)
    if (id) styles.set(id, targetStyles.has(id) ? newId() : id)
  }
  return { ...references, styles }
}

/**
 * Works out how to put layers of one document in another, with the variables and images of their
 * document. Nothing is added to the target yet.
 */
export function prepareGraphTransfer({
  source,
  rootIds,
  dependencyPageIds,
  target,
  parentId
}: GraphTransferInput): GraphTransferPlan {
  if (!target.getNode(parentId)) throw new Error(`Missing transfer parent ${parentId}`)
  const layers = layersFrom(source, [...dependencyPageIds, ...rootIds])
  const references = newReferences(source, target, layers)
  const nodeId = (id: string) => transferredId(references.nodes, id, 'node')

  const newParents = new Map<string, string>()
  for (const id of dependencyPageIds) newParents.set(id, target.rootId)
  for (const id of rootIds) newParents.set(id, parentId)

  const transferLayer = (layer: SceneNode): TransferredLayer => {
    const props = prepareNodeTransfer(layer, references)
    const styleId = definedStyleId(layer)
    const newStyleId = styleId && references.styles.get(styleId)
    if (newStyleId && newStyleId !== styleId)
      props.source = { ...(props.source ?? layer.source), id: newStyleId }
    return {
      id: nodeId(layer.id),
      type: layer.type,
      parentId: newParents.get(layer.id) ?? nodeId(layer.parentId ?? ''),
      props
    }
  }

  const activeModes = new Map<string, string>()
  for (const [collection, mode] of source.activeMode) {
    activeModes.set(
      transferredId(references.collections, collection, 'collection'),
      transferredId(references.modes, mode, 'mode')
    )
  }
  return {
    nodeIds: new Map(references.nodes),
    rootIds: rootIds.map(nodeId),
    dependencyPageIds: dependencyPageIds.map(nodeId),
    nodes: layers.map(transferLayer),
    ...prepareVariableTransfer(
      [...source.variables.values()],
      [...source.variableCollections.values()],
      references
    ),
    activeModes,
    images: new Map(Array.from(source.images, ([hash, bytes]) => [hash, bytes.slice()]))
  }
}
