import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Rect, Size } from '@kalka/scene-graph/primitives'

import type { LayerSummary } from '#core/tools/layers'

export type SizedLayer = LayerSummary & Size
export type PlacedLayer = LayerSummary & Rect

/** A layer's size in whole pixels. */
export const sizeOf = ({ width, height }: SceneNode): Size => ({
  width: Math.round(width),
  height: Math.round(height)
})

/** Where a layer is in its parent and its size, in whole pixels. */
export const boxOf = (layer: SceneNode): Rect => ({
  x: Math.round(layer.x),
  y: Math.round(layer.y),
  ...sizeOf(layer)
})

/** Everything inside a layer, in document order: a parent, then its children. */
export function* layersInside(graph: SceneGraph, id: string): Generator<SceneNode> {
  for (const child of graph.getChildren(id)) {
    yield child
    yield* layersInside(graph, child.id)
  }
}

/** Every layer of the document, the internal ones included, without the pages. */
export function* documentLayers(graph: SceneGraph): Generator<SceneNode> {
  for (const node of graph.getAllNodes()) if (node.type !== 'CANVAS') yield node
}
