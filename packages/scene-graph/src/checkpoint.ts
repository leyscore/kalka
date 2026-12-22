import { isEqual, pick } from 'es-toolkit'

import type { SceneGraph } from './index'
import { relockNode, writingNodes } from './node-lock'
import type { SceneNode, Variable, VariableCollection } from './types'

/** What a graph says of the document apart from its layers and variables. */
const DOCUMENT_FIELDS = [
  'rootId',
  'figKiwiVersion',
  'figSchemaDeflated',
  'documentColorSpace',
  'thumbnailNodeId',
  'interVersion',
  'activeMode',
  'instanceIndex',
  'enabledLibraries'
] as const satisfies readonly (keyof SceneGraph)[]

type DocumentField = (typeof DOCUMENT_FIELDS)[number]

const NODE_IDENTITY: readonly (keyof SceneNode)[] = [
  'id',
  'type',
  'parentId',
  'componentId',
  'childIds'
]
const VARIABLE_IDENTITY: readonly (keyof Variable)[] = ['id', 'collectionId', 'type']

function documentOf(graph: SceneGraph): Pick<SceneGraph, DocumentField> {
  return pick(graph, [...DOCUMENT_FIELDS])
}

function refill<K, V>(map: Map<K, V>, entries: Iterable<[K, V]>): void {
  map.clear()
  for (const [key, value] of entries) map.set(key, value)
}

/** Objects by id with a copy of each, to give the same objects back what they held. */
class SavedObjects<T extends object> {
  readonly copies: Map<string, T>
  private readonly objects: Map<string, T>

  constructor(objects: ReadonlyMap<string, T>) {
    this.objects = new Map(objects)
    this.copies = structuredClone(this.objects)
  }

  get size(): number {
    return this.objects.size
  }

  /** Whether `find` still gives each object, and none of `fields` has changed in them. */
  isKept(find: (id: string) => T | undefined, fields: readonly (keyof T)[]): boolean {
    for (const [id, copy] of this.copies) {
      const object = find(id)
      if (!object || object !== this.objects.get(id)) return false
      if (fields.some((field) => !isEqual(object[field], copy[field]))) return false
    }
    return true
  }

  putBack(): Map<string, T> {
    for (const [id, object] of this.objects) {
      const held = { ...structuredClone(this.copies.get(id)) }
      writingNodes(() => {
        for (const field of Object.keys(object))
          if (!(field in held)) Reflect.deleteProperty(object, field)
        Object.assign(object, held)
      })
      relockNode(object)
    }
    return new Map(this.objects)
  }
}

/** All that a document holds at one time, to go back to when a tool fails halfway. */
class GraphCheckpoint {
  private readonly savedNodes: SavedObjects<SceneNode>
  private readonly savedVariables: SavedObjects<Variable>
  private readonly savedCollections: SavedObjects<VariableCollection>
  private readonly document: Pick<SceneGraph, DocumentField>
  /** The images themselves: nothing writes in one, and copies of them all would be heavy. */
  private readonly images: Map<string, Uint8Array>

  constructor(private readonly graph: SceneGraph) {
    this.savedNodes = new SavedObjects(graph.copyNodeMap())
    this.savedVariables = new SavedObjects(graph.variables)
    this.savedCollections = new SavedObjects(graph.variableCollections)
    this.document = structuredClone(documentOf(graph))
    this.images = new Map(graph.images)
  }

  /** Copies of the layers as they were. */
  get nodes(): ReadonlyMap<string, SceneNode> {
    return this.savedNodes.copies
  }

  /** Copies of the variables as they were. */
  get variables(): ReadonlyMap<string, Variable> {
    return this.savedVariables.copies
  }

  /** Throws if more has changed than what layers and variables are like. */
  assertPropertiesOnly(): void {
    const { graph, savedNodes, savedVariables } = this
    if (graph.nodeCount !== savedNodes.size || graph.variables.size !== savedVariables.size)
      throw new Error('Atomic tools must not create or remove nodes or variables')
    if (!savedNodes.isKept((id) => graph.getNode(id), NODE_IDENTITY))
      throw new Error('Atomic tools must not change node hierarchy or identity')
    if (!savedVariables.isKept((id) => graph.variables.get(id), VARIABLE_IDENTITY))
      throw new Error('Atomic tools must not change variable identity')

    const hasSameImages =
      graph.images.size === this.images.size &&
      [...this.images].every(([hash, bytes]) => graph.images.get(hash) === bytes)
    const isSameDocument =
      isEqual(this.savedCollections.copies, graph.variableCollections) &&
      isEqual(this.document, documentOf(graph))
    if (!hasSameImages || !isSameDocument)
      throw new Error('Atomic tools must not change collections, assets or document metadata')
  }

  restore(): void {
    const { graph } = this
    const failed = graph.copyNodeMap()
    graph.replaceNodes(this.savedNodes.putBack())
    refill(graph.variables, this.savedVariables.putBack())
    refill(graph.variableCollections, this.savedCollections.putBack())
    refill(graph.images, this.images)
    const { activeMode, instanceIndex, enabledLibraries, ...fields } = structuredClone(
      this.document
    )
    refill(graph.activeMode, activeMode)
    refill(graph.instanceIndex, instanceIndex)
    refill(graph.enabledLibraries, enabledLibraries)
    Object.assign(graph, fields)
    graph.clearAbsPosCache()

    // Only now that all is in place, since listeners read other layers than the one they hear of.
    for (const [id, { parentId }] of failed)
      if (!graph.hasNode(id)) graph.emitter.emit('node:deleted', id, parentId)
    for (const [id, node] of graph.nodeEntries()) {
      if (failed.has(id)) graph.emitter.emit('node:updated', id, node, {})
      else graph.emitter.emit('node:created', node)
    }
  }
}

export function captureGraphCheckpoint(graph: SceneGraph): GraphCheckpoint {
  return new GraphCheckpoint(graph)
}
