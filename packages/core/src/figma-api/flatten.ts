import { pick } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import { copyFills } from '@kalka/scene-graph/copy'

import type { SkiaRenderer } from '#core/canvas'
import { canMakeBooleanSourceNode } from '#core/canvas/boolean'
import { flattenNodesToVectorProps } from '#core/canvas/flatten'

/** The vector `figma.flatten` makes of `nodes` in `parentId`, before the nodes are removed. */
export function flattenedVector(
  graph: SceneGraph,
  renderer: SkiaRenderer | null,
  nodes: SceneNode[],
  parentId: string
): SceneNode {
  const merged = renderer ? mergedOutline(graph, renderer, nodes) : placeholder(nodes)
  return graph.createNode('VECTOR', parentId, merged)
}

function mergedOutline(graph: SceneGraph, renderer: SkiaRenderer, nodes: SceneNode[]) {
  const drawable = nodes.every((node) => canMakeBooleanSourceNode(node, graph))
  if (!drawable) throw new Error('Cannot flatten unsupported node type')
  const outline = flattenNodesToVectorProps({ r: renderer, graph }, nodes)
  if (outline) return outline
  throw new Error('Cannot flatten empty node path')
}

/** Without a renderer there are no outlines to merge: the vector takes the first node's box. */
function placeholder([first]: SceneNode[]): Partial<SceneNode> {
  const box = pick(first, ['x', 'y', 'width', 'height'])
  return { name: 'Flatten', ...box, fills: copyFills(first.fills) }
}
