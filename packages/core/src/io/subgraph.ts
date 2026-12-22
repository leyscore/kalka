import { pick } from 'es-toolkit'

import { SceneGraph, type SceneNode, variableValueReferences } from '@kalka/scene-graph'

import type { LayersOfPage } from '#core/document-refs'

import type { ExportTarget } from './types'

export interface ExtractOptions {
  /** Every variant of an instance's set, not only its main component, so it can switch variant. */
  componentSets?: boolean
  /**
   * Use the source's variables, collections, and images instead of copies, for a read-only view
   * rebuilt often, such as preview's. A copy may change its tables without touching the source.
   */
  shareTables?: boolean
}

export interface ExtractedGraph {
  graph: SceneGraph
  pageId: string | null
  nodeIds: string[]
}

/** The layers above one, nearest first, up to the document. */
function* above(source: SceneGraph, id: string): Generator<SceneNode> {
  let layer = source.getNode(id)
  while (layer?.parentId) {
    layer = source.getNode(layer.parentId)
    if (layer) yield layer
  }
}

/** The page a layer is on; a page itself is on none. */
export function findPageId(source: SceneGraph, nodeId: string): string | null {
  for (const { id, type } of above(source, nodeId)) if (type === 'CANVAS') return id
  return null
}

/** The page child containing `nodeId`, or the node itself when it is a page child. */
export function findPageChildId(source: SceneGraph, nodeId: string): string | null {
  let child = nodeId
  for (const { id, type } of above(source, nodeId)) {
    if (type === 'CANVAS') return child
    child = id
  }
  return null
}

/** The ids of the layers a copy takes, in the order they were found. */
class Taken extends Set<string> {
  constructor(readonly source: SceneGraph) {
    super([source.rootId])
  }

  /** Takes a layer with all that is in it, on the way down from the document. */
  addTree(id: string): void {
    for (const layer of [...above(this.source, id)].reverse()) this.add(layer.id)
    this.#addBelow(id)
  }

  #addBelow(id: string): void {
    if (this.has(id)) return
    this.add(id)
    for (const childId of this.source.getNode(id)?.childIds ?? []) this.#addBelow(childId)
  }

  /** Takes the components that instances show, and those of the instances in them, and so on. */
  addComponents(wholeSets: boolean): void {
    // A set also gives what is added to it during the loop.
    for (const id of this) {
      const layer = this.source.getNode(id)
      if (layer?.type !== 'INSTANCE' || !layer.componentId) continue
      const componentId = this.#mainComponent(layer.componentId)
      const set = above(this.source, componentId).next().value
      const shown = wholeSets && set?.type === 'COMPONENT_SET' ? set.id : componentId
      if (!this.has(shown)) this.addTree(shown)
    }
  }

  /** The component at the end of a chain of nested instances, or its start when it goes round. */
  #mainComponent(id: string): string {
    const passed = new Set<string>()
    for (let current = id; !passed.has(current);) {
      passed.add(current)
      const layer = this.source.getNode(current)
      if (layer?.type !== 'INSTANCE' || !layer.componentId) return current
      current = layer.componentId
    }
    return id
  }

  /** Takes the layers that keep the shared styles used, wherever they are. */
  addStyles(): void {
    const used = new Set<string | null>()
    for (const id of this) {
      const layer = this.source.getNode(id)
      if (!layer) continue
      used.add(layer.fillStyleId).add(layer.strokeStyleId).add(layer.effectStyleId)
      used.add(layer.textStyleId).add(layer.gridStyleId)
    }
    for (const { id, source } of this.source.nodesSetting('sharedStyleType'))
      if (source.id && used.has(source.id)) this.add(id)
  }
}

/** What a document says of itself, which its copies say too. */
const DOCUMENT_FACTS = [
  'rootId',
  'documentColorSpace',
  'interVersion',
  'figKiwiVersion',
  'figSchemaDeflated'
] as const

/** Copies the layers taken; one whose parent is not taken goes at the top of the document. */
function copyOf(taken: Taken, { shareTables = false }: ExtractOptions = {}): SceneGraph {
  const { source } = taken
  taken.addStyles()

  const copy = new SceneGraph()
  copy.replaceNodes(new Map())
  Object.assign(copy, pick(source, DOCUMENT_FACTS))
  copy.activeMode = new Map(source.activeMode)
  // Fonts are replaced whole, never changed in place, so a copy shares their files.
  copy.fonts = new Map(source.fonts)

  const depths = new Map([...taken].map((id) => [id, [...above(source, id)].length]))
  for (const [id] of [...depths].sort(([, a], [, b]) => a - b)) {
    const layer = source.getNode(id)
    if (!layer) continue
    const kept = layer.parentId && taken.has(layer.parentId) ? layer.parentId : source.rootId
    copy.setNodeRaw({
      ...structuredClone(layer),
      parentId: id === source.rootId ? null : kept,
      childIds: layer.childIds.filter((childId) => taken.has(childId))
    })
    // Syncing and swapping find an instance through its component's index.
    if (layer.type === 'INSTANCE' && layer.componentId) {
      const instances = copy.instanceIndex.get(layer.componentId) ?? new Set<string>()
      copy.instanceIndex.set(layer.componentId, instances.add(id))
    }
  }

  if (shareTables) Object.assign(copy, pick(source, ['images', 'variables', 'variableCollections']))
  else copyTables(source, copy)
  copy.clearAbsPosCache()
  return copy
}

/** Copies the images and variables that the copied layers use, with their collections. */
function copyTables(source: SceneGraph, copy: SceneGraph): void {
  copy.images = new Map()
  copy.variables = new Map()
  copy.variableCollections = new Map()

  const copyVariable = (id: string): void => {
    const variable = source.variables.get(id)
    if (!variable || copy.variables.has(id)) return
    copy.variables.set(id, structuredClone(variable))
    const collection = source.variableCollections.get(variable.collectionId)
    if (collection) {
      const copied = copy.variableCollections.get(collection.id)
      if (copied) copied.variableIds.push(id)
      else
        copy.variableCollections.set(collection.id, {
          ...structuredClone(collection),
          variableIds: [id]
        })
    }
    for (const value of Object.values(variable.valuesByMode))
      for (const reference of variableValueReferences(value)) copyVariable(reference)
  }

  for (const { fills, boundVariables } of copy.getAllNodes()) {
    for (const { type, imageHash } of fills) {
      const image = type === 'IMAGE' && imageHash ? source.images.get(imageHash) : undefined
      if (image && imageHash) copy.images.set(imageHash, image)
    }
    for (const id of Object.values(boundVariables)) copyVariable(id)
  }
}

/** A document with the page and nothing on it but the layers named and what those use. */
export function extractPageContext(
  { graph: source, pageId, nodeIds }: LayersOfPage,
  options: ExtractOptions = {}
): SceneGraph {
  const taken = new Taken(source)
  for (const id of nodeIds) if (source.getNode(id)) taken.addTree(id)
  taken.addComponents(options.componentSets ?? false)
  return copyOf(taken.add(pageId), options)
}

/** A document with only what an export writes, and what those layers need to look the same. */
export function extractExportGraph(source: SceneGraph, target: ExportTarget): ExtractedGraph {
  const taken = new Taken(source)
  if (target.scope === 'document') {
    for (const id of source.nodeIds()) taken.add(id)
    const graph = copyOf(taken)
    const page = graph.getPages().at(0)
    return { graph, pageId: page?.id ?? null, nodeIds: page?.childIds ?? [] }
  }
  if (target.scope === 'page') {
    taken.addTree(target.pageId)
    taken.addComponents(false)
    const graph = copyOf(taken)
    const page = graph.getNode(target.pageId)
    return { graph, pageId: page?.id ?? null, nodeIds: page?.childIds ?? [] }
  }
  const asked = target.scope === 'node' ? [target.nodeId] : target.nodeIds
  const nodeIds = asked.filter((id) => source.getNode(id))
  for (const id of nodeIds) taken.addTree(id)
  taken.addComponents(false)
  return { graph: copyOf(taken), pageId: asked[0] ? findPageId(source, asked[0]) : null, nodeIds }
}
