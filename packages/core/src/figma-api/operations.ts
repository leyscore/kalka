import type { GroupFitOptions, SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { SkiaRenderer } from '#core/canvas'
import { booleanOperationPaints, createBooleanOperation } from '#core/editor/structure/boolean'

import { flattenedVector } from './flatten'
import { LAYER, type LayerHandle } from './layer'
import type { FigmaNodeProxy } from './proxy'

/** A node as scripts hand it back: typed as Figma's, or as Kalka's proxy. */
export type FigmaLayer = BaseNode | FigmaNodeProxy

/** A node that can hold others. */
export type FigmaParent = (BaseNode & ChildrenMixin) | FigmaNodeProxy

/** The ID of the layer behind a node. */
export function nodeIdOf(node: FigmaLayer): string {
  return (node as BaseNode & { [LAYER]: LayerHandle })[LAYER].id
}

export function rawNodeOf(graph: SceneGraph, node: FigmaLayer): SceneNode {
  const id = nodeIdOf(node)
  const raw = graph.getNode(id)
  if (!raw) throw new Error(`Node ${id} not found`)
  return raw
}

export type BooleanOperationType = 'UNION' | 'SUBTRACT' | 'INTERSECT' | 'EXCLUDE'

/** `figma.union` and its siblings: the id of the boolean layer made of `nodes` in `parentId`. */
export function booleanOperationOf(
  graph: SceneGraph,
  operation: BooleanOperationType,
  nodes: readonly FigmaLayer[],
  parentId: string,
  index: number | undefined,
  fit: GroupFitOptions
): string {
  if (nodes.length < 2) throw new Error('Need at least 2 nodes for boolean operation')
  const members = nodes.map((node) => rawNodeOf(graph, node))
  const { node } = createBooleanOperation(
    graph,
    members,
    parentId,
    operation,
    index,
    booleanOperationPaints(operation, members, 'script'),
    fit
  )
  return node.id
}

/** `figma.flatten`: the id of the vector that replaces `nodes` in `parentId`. */
export function flattenOf(
  graph: SceneGraph,
  renderer: SkiaRenderer | null,
  nodes: readonly FigmaLayer[],
  parentId: string,
  index: number | undefined
): string {
  if (nodes.length === 0) throw new Error('Need at least 1 node to flatten')
  const sources: SceneNode[] = []
  for (const node of nodes) {
    const raw = graph.getNode(nodeIdOf(node))
    if (!raw) throw new Error('Node not found')
    sources.push(raw)
  }
  const vector = flattenedVector(graph, renderer, sources, parentId)
  if (index != null) graph.reorderChild(vector.id, parentId, index)
  for (const node of nodes) graph.deleteNode(nodeIdOf(node))
  return vector.id
}
