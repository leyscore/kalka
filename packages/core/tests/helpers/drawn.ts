import type { TreeNode } from '@kalka/design-jsx'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { renderJSX, renderTree } from '#core/design-jsx'

export interface Drawn {
  graph: SceneGraph
  layer: SceneNode
  children: SceneNode[]
  warnings?: string[]
}

/** Draws design JSX, as code or as elements, and gives back its first layer. */
export async function drawn(
  design: string | TreeNode,
  {
    graph = new SceneGraph(),
    ...options
  }: { graph?: SceneGraph; parentId?: string; x?: number; y?: number } = {}
): Promise<Drawn> {
  const result =
    typeof design === 'string'
      ? (await renderJSX(graph, design, options))[0]
      : await renderTree(graph, design, options)
  const layer = graph.getNode(result.id)
  if (!layer) throw new Error(`Nothing was drawn for ${JSON.stringify(design)}`)
  return { graph, layer, children: graph.getChildren(layer.id), warnings: result.warnings }
}
