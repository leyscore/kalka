import { BoundValues, type SceneGraph, type SceneNode } from '@kalka/scene-graph'

/** Gives paints the colors that variables have for them, once the modes around them are known. */
export function applyDocumentPaintBindings(graph: SceneGraph, layers: readonly SceneNode[]): void {
  for (const layer of layers) {
    const paints = new BoundValues(graph, layer).paints()
    if (paints.fills ?? paints.strokes) graph.updateNode(layer.id, paints)
  }
}
