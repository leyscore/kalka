import type { SceneGraph } from '@kalka/scene-graph'

import { extractExportGraph } from '#core/io/subgraph'

import type { PPTXExportOptions, PPTXRasterize } from './types'

/** Strips the layers around `nodeIds` of their paint, up to the page. */
function clearSurroundings(graph: SceneGraph, nodeIds: readonly string[]): void {
  const parentOf = (id: string) => graph.getNode(id)?.parentId
  for (const nodeId of nodeIds) {
    for (let id = parentOf(nodeId); id && !nodeIds.includes(id); id = parentOf(id)) {
      if (graph.hasNode(id)) graph.setNodeFieldsRaw(id, { fills: [], strokes: [], effects: [] })
    }
  }
}

/** Draws fallback pictures from a copy of the layers, so nothing around them shows in one. */
export function makeIsolatedRasterize(
  graph: SceneGraph,
  { canvasKit, renderer }: NonNullable<PPTXExportOptions['context']> = {}
): PPTXRasterize {
  return async (selection, scale, { paintOnly = false } = {}) => {
    const copy = extractExportGraph(graph, { scope: 'selection', nodeIds: selection })
    const { pageId, nodeIds } = copy
    if (!pageId || nodeIds.length === 0) return null
    if (paintOnly) {
      for (const id of nodeIds) copy.graph.setNodeFieldsRaw(id, { childIds: [] })
    }
    clearSurroundings(copy.graph, nodeIds)

    const { headlessRenderNodes, renderNodesToImage } = await import('#core/io/formats/raster')
    const png = { scale, format: 'PNG' } as const
    return canvasKit && renderer
      ? renderNodesToImage(canvasKit, renderer, copy.graph, pageId, nodeIds, png)
      : headlessRenderNodes(copy.graph, pageId, nodeIds, png)
  }
}
