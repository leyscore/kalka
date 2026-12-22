import type { SceneGraph } from '@kalka/scene-graph'

import { addSVGLayers } from '#core/io/formats/svg/import/layers'
import { svgToVectorPaths } from '#core/vector/vectorize/svg/to-vectors'

/** Adds the layers of what an `<svg>` of a page draws to its own, each with its element. */
export function addDrawing(graph: SceneGraph, layerId: string, markup: string): void {
  const layer = graph.getNode(layerId)
  const drawn = layer && svgToVectorPaths(markup, layer, { preserveAspectRatio: true })
  if (drawn) addSVGLayers(graph, layerId, drawn)
}
