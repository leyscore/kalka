import { cloneNodeProps, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

import type { LayerRef } from '#core/document-refs'

import type { ComponentLibraryRevision, LibraryAssetDescriptor } from './model'

/** Copied layers' ids, by the ids of the layers they were copied from. */
export type CopiedIds = Map<string, string>

/** The layer that defines a component: its set for a variant, or the component itself. */
function definitionOf(graph: SceneGraph, component: SceneNode): SceneNode {
  const parent = component.parentId ? graph.getNode(component.parentId) : undefined
  return parent?.type === 'COMPONENT_SET' ? parent : component
}

/**
 * Walks some layers, what is inside them, and the components their instances use, each once.
 * `follow` picks the layer to go on to for a component an instance uses.
 */
export function visitWithComponents(
  graph: SceneGraph,
  rootIds: Iterable<string>,
  follow: (component: SceneNode) => SceneNode = (component) => component
): Set<string> {
  const seen = new Set<string>()
  const ahead = [...rootIds]
  for (let id = ahead.pop(); id !== undefined; id = ahead.pop()) {
    const node = seen.has(id) ? undefined : graph.getNode(id)
    if (!node) continue
    seen.add(id)
    for (const childId of node.childIds) ahead.push(childId)
    const component = node.componentId ? graph.getNode(node.componentId) : undefined
    if (component) ahead.push(follow(component).id)
  }
  return seen
}

/** A component or set, then the definitions of every component used inside it, however deep. */
export function definitionsUsedBy(graph: SceneGraph, root: SceneNode): SceneNode[] {
  const definitions = new Map([[root.id, root]])
  visitWithComponents(graph, [root.id], (component) => {
    const definition = definitionOf(graph, component)
    definitions.set(definition.id, definition)
    return definition
  })
  return [...definitions.values()]
}

/** What an asset needs to be copied elsewhere: its root and the definitions used inside it. */
export function libraryDependencyRoots(
  revision: ComponentLibraryRevision,
  asset: LibraryAssetDescriptor
): SceneNode[] {
  const root = revision.graph.getNode(asset.sourceNodeId)
  if (!root) throw new Error(`Library asset source is missing: ${asset.key}`)
  return definitionsUsedBy(revision.graph, root)
}

/**
 * Copies a layer and what is inside it under a layer of another graph, adding to `copied`. A
 * layer copied before is left alone. Instances still name the source's components until
 * `relinkCopies`, as those may be copied later.
 */
export function copyLibraryTree(
  layer: LayerRef,
  parent: LayerRef,
  copied: CopiedIds,
  change?: (node: SceneNode) => Partial<SceneNode>
): void {
  const copy = (id: string, under: string) => {
    const node = copied.has(id) ? undefined : layer.graph.getNode(id)
    if (!node) return
    const props = cloneNodeProps(node, node.componentId)
    if (change) Object.assign(props, change(node))
    const made = parent.graph.createNode(node.type, under, props)
    copied.set(id, made.id)
    for (const childId of node.childIds) copy(childId, made.id)
  }
  copy(layer.id, parent.id)
}

/** Points copied instances at the copies of their components. */
export function relinkCopies(source: SceneGraph, target: SceneGraph, copied: CopiedIds): void {
  for (const [id, copyId] of copied) {
    const componentId = source.getNode(id)?.componentId
    const component = componentId ? copied.get(componentId) : undefined
    if (component) target.updateNode(copyId, { componentId: component })
  }
}

/** Copies the images that copied layers are filled with. */
export function copyUsedImages(source: SceneGraph, target: SceneGraph, ids: Iterable<string>) {
  const used = new Set<string>()
  for (const id of ids) {
    const node = source.getNode(id)
    if (!node) continue
    const paints = [node.fills, ...node.fillGeometry.map((path) => path.fills ?? [])].flat()
    for (const paint of paints)
      if (paint.type === 'IMAGE' && paint.imageHash) used.add(paint.imageHash)
  }
  for (const hash of used) {
    const image = source.images.get(hash)
    if (image) target.images.set(hash, new Uint8Array(image))
  }
}
