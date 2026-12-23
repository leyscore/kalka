import { mapValues, pick } from 'es-toolkit/object'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { LayerCodec, type SerializedNode } from '#core/kiwi/fig/parse/layers'

/** What a document holds beside its layers, by id or name. */
const MAPS = [
  'images',
  'fonts',
  'variables',
  'variableCollections',
  'activeMode',
  'enabledLibraries'
] as const
/** What is said once for the whole document. */
const SETTINGS = [
  'rootId',
  'documentColorSpace',
  'interVersion',
  'thumbnailNodeId',
  'figKiwiVersion',
  'figSchemaDeflated'
] as const

type DocumentMaps = Pick<SceneGraph, (typeof MAPS)[number]>
type DocumentSettings = Pick<SceneGraph, (typeof SETTINGS)[number]>

/** A document on its way from the thread that read it. */
export type SerializedSceneGraph = DocumentMaps &
  DocumentSettings &
  Pick<SceneGraph, 'instanceIndex'> & { nodes: SerializedNode[] }

/** The maps of a document, which share what is in them. */
const copyMaps = (from: DocumentMaps) =>
  mapValues(pick(from, [...MAPS]), (entries: ReadonlyMap<string, unknown>) => new Map(entries))

const copyIndex = (index: SceneGraph['instanceIndex']) =>
  new Map([...index].map(([componentId, instanceIds]) => [componentId, new Set(instanceIds)]))

/** Gives a graph what `from` holds beside its layers. */
const takeRest = (
  graph: SceneGraph,
  from: DocumentMaps & DocumentSettings & Pick<SceneGraph, 'instanceIndex'>
): SceneGraph =>
  Object.assign(graph, pick(from, [...SETTINGS]), copyMaps(from), {
    instanceIndex: copyIndex(from.instanceIndex)
  })

/** A graph of these layers in place of a new one's, with the rest as in `from`. */
function graphOf(
  nodes: Map<string, SceneNode>,
  from: DocumentMaps & DocumentSettings & Pick<SceneGraph, 'instanceIndex'>
): SceneGraph {
  const graph = new SceneGraph()
  graph.replaceNodes(nodes)
  return takeRest(graph, from)
}

/** The document to post, which still shares what it holds with `graph`: posting it copies that. */
export function serializeSceneGraph(graph: SceneGraph): SerializedSceneGraph {
  const codec = new LayerCodec()
  return {
    ...pick(graph, [...SETTINGS, ...MAPS, 'instanceIndex']),
    nodes: Array.from(graph.getAllNodes(), (node) => codec.write(node))
  }
}

/** How many layers go in one message, which takes the thread that gets it a few milliseconds. */
export const SERIALIZED_NODE_CHUNK = 1500

/**
 * Puts layers together as they come, in parts and in order. All of a large document at once would
 * hold up the app for most of a second.
 */
export function createNodeReader() {
  const codec = new LayerCodec()
  const nodes = new Map<string, SceneNode>()
  return {
    nodes,
    read(layers: readonly SerializedNode[]): void {
      for (const layer of layers) nodes.set(layer[0], codec.read(layer))
    }
  }
}

/** The document that was posted, with the layers that `earlier` got ahead of it. */
export function deserializeSceneGraph(
  sent: SerializedSceneGraph,
  earlier = createNodeReader()
): SceneGraph {
  earlier.read(sent.nodes)
  return graphOf(earlier.nodes, sent)
}

/**
 * A copy of a document to load pages into, or change, for saving it. It has layers of its own,
 * with their own lists of the layers inside; everything else in them is shared, and only ever
 * replaced.
 */
export function cloneSceneGraphForFigExport(graph: SceneGraph): SceneGraph {
  const nodes = new Map<string, SceneNode>()
  graph.forEachNode((node, id) => nodes.set(id, { ...node, childIds: [...node.childIds] }))
  return graphOf(nodes, graph)
}

/**
 * Runs `use` with such a copy that lasts no longer than it does. On a large document this takes a
 * small part of the time, as only the layers `use` reads are made for it.
 */
export function withSceneGraphCopy<T>(
  graph: SceneGraph,
  use: (copy: SceneGraph) => Promise<T>
): Promise<T> {
  const copy = new SceneGraph()
  return graph.lendNodes(copy, () => use(takeRest(copy, graph)))
}
