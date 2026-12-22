import { resolvedPaintBindings, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** Gives paints the colors that variables have for them, once the modes around them are known. */
export function applyDocumentPaintBindings(graph: SceneGraph, layers: readonly SceneNode[]): void {
  for (const layer of layers) {
    const paints = resolvedPaintBindings(graph, layer)
    if (paints.fills ?? paints.strokes) graph.updateNode(layer.id, paints)
  }
}
